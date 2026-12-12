// Sales playbook (Sales agents only): the owner saves edits / approves, asks AI to draft it again, or uploads their own
// Markdown file, which is used word for word instead of the drafted playbook until it's removed.
import { z } from "npm:zod@3.25.76";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { loadCompileContext } from "../_shared/compiler.ts";
import { compileAgent } from "../_shared/compile-agent.ts";
import { generateSalesPlaybook, savePlaybook } from "../_shared/sales-playbook-writer.ts";
import { cleanPlaybook, playbookFileProblem } from "../_shared/sales-playbook.ts";
import { chargeUsage } from "../_shared/credits.ts";
import { requireGate } from "../_shared/entitlements.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";

const Body = z.object({
  agent_id: z.string().uuid(),
  action: z.enum(["save", "regenerate", "upload", "remove_upload"]),
  playbook: z.record(z.unknown()).optional(),
  approve: z.boolean().optional(),
  filename: z.string().max(300).optional(),
  content: z.string().max(1_000_000).optional(),
});

serveHandler("sales-playbook", async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "method", "POST only");
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "invalid", "Invalid request.");
  const body = parsed.data;
  const { db, agent, workspace, user } = await requireAgentAccess(req, body.agent_id, ["owner", "admin", "member"]);
  if (agent.type !== "sales") throw new HttpError(400, "not_sales", "Only Sales agents have a sales playbook.");

  if (body.action === "upload") {
    await enforceRateLimit(db, `sales-playbook-upload:${user.id}`, 30, 3600, "Too many uploads. Please try again in a while.");
    const filename = (body.filename ?? "").split(/[\\/]/).pop()!.trim().slice(-120);
    const content = body.content ?? "";
    const problem = playbookFileProblem(filename, content);
    if (problem) throw new HttpError(400, "bad_file", problem);
    await saveFile(db, agent.id, { filename, content, uploaded_at: new Date().toISOString() });
    return json(req, { ok: true, applied: await applyNow(db, agent.id, content) });
  }

  if (body.action === "remove_upload") {
    await saveFile(db, agent.id, null);
    return json(req, { ok: true, applied: await applyNow(db, agent.id, null) });
  }

  if (body.action === "regenerate") {
    await enforceRateLimit(db, `sales-playbook:${user.id}`, 5, 3600, "You've redrafted the playbook a few times already. Please try again in a while.");
    await requireGate(db, workspace.id, "orchestrator", 0.05, "You're out of credits. Top up or upgrade to keep going.");
    const ctx = await loadCompileContext(db, agent.id);
    const { playbook, usage } = await generateSalesPlaybook(db, ctx);
    if (usage.input_tokens || usage.output_tokens) {
      await chargeUsage(db, { workspaceId: workspace.id, agentId: agent.id, agentKind: "orchestrator", meter: "orchestrator_tokens", usage, refType: "sales_playbook", refId: agent.id });
    }
    if (!playbook) throw new HttpError(422, "not_enough_info", "There isn't enough information yet. Add your products or services and describe your customers, then try again.");
    await savePlaybook(db, agent.id, playbook);
    await compileAgent(db, agent.id).catch((e) => console.error(JSON.stringify({ fn: "sales-playbook", agent: agent.id, compile_error: String(e) })));
    return json(req, { ok: true, playbook });
  }

  // save: owner edits are the source of truth (no number check), cleaned to the same shape and limits.
  const { playbook } = cleanPlaybook(body.playbook ?? {});
  if (!playbook) throw new HttpError(400, "empty", "Add at least one customer type with something to pitch to them.");
  const { data: bp } = await db.from("agent_blueprints").select("data,field_meta,version").eq("agent_id", agent.id).single();
  const prev = (bp?.data?.sales_playbook?.meta ?? {}) as Record<string, string>;
  const now = new Date().toISOString();
  playbook.meta = {
    ...prev, source: "user", edited_at: now,
    status: body.approve ? "approved" : prev.status === "approved" ? "approved" : "draft",
    ...(body.approve ? { approved_at: now } : {}),
  } as typeof playbook.meta;
  const data = { ...(bp?.data ?? {}), sales_playbook: playbook };
  const meta = { ...(bp?.field_meta ?? {}), sales_playbook: { source: "user", locked: true, updated_at: now } };
  const version = (bp?.version ?? 0) + 1;
  await db.from("agent_blueprints").update({ data, field_meta: meta, version, pending_compile: true }).eq("agent_id", agent.id);
  await db.from("agent_blueprint_versions").insert({ agent_id: agent.id, version, snapshot: { blueprint: data }, change_summary: body.approve ? "Approved the sales playbook" : "Edited the sales playbook", changed_by: "user" });
  await compileAgent(db, agent.id).catch((e) => console.error(JSON.stringify({ fn: "sales-playbook", agent: agent.id, compile_error: String(e) })));
  return json(req, { ok: true, playbook });
});

/** Stores (or removes) the owner's file exactly as uploaded. The drafted playbook is left as it is. */
async function saveFile(db: SupabaseClient, agentId: string, file: { filename: string; content: string; uploaded_at: string } | null) {
  const { data: bp, error } = await db.from("agent_blueprints").select("data,field_meta,version").eq("agent_id", agentId).single();
  if (error || !bp) throw new HttpError(500, "load_failed", "Couldn't load your agent. Please try again.");
  const { sales_playbook_file: _file, ...data } = (bp.data ?? {}) as Record<string, unknown>;
  const { sales_playbook_file: _meta, ...meta } = (bp.field_meta ?? {}) as Record<string, unknown>;
  if (file) {
    data.sales_playbook_file = file;
    meta.sales_playbook_file = { source: "user", locked: true, updated_at: file.uploaded_at }; // the Orchestrator can't change it
  }
  const version = (bp.version ?? 0) + 1;
  const { error: saveError } = await db.from("agent_blueprints").update({ data, field_meta: meta, version, pending_compile: true }).eq("agent_id", agentId);
  if (saveError) throw new HttpError(500, "save_failed", "Couldn't save the playbook. Please try again.");
  await db.from("agent_blueprint_versions").insert({
    agent_id: agentId, version, snapshot: { blueprint: data }, changed_by: "user",
    change_summary: file ? `Uploaded a sales playbook (${file.filename})` : "Removed the uploaded sales playbook",
  });
}

/**
 * Updates both agents now and checks they really have the file (or no longer have one). False = saved, but not live
 * everywhere yet (voice service or engine unreachable): the agent stays queued and the sweep tries again within 5 minutes.
 */
async function applyNow(db: SupabaseClient, agentId: string, content: string | null): Promise<boolean> {
  try {
    const r = await compileAgent(db, agentId);
    const { data } = await db.from("channel_configs").select("channel,compiled_prompt").eq("agent_id", agentId).in("channel", ["calling", "messaging"]);
    const prompts = (data ?? []).map((c) => String(c.compiled_prompt ?? ""));
    const inPrompts = prompts.length === 2 && prompts.every((p) => (content === null ? !p.includes("=== PLAYBOOK START ===") : p.includes(content)));
    if (inPrompts && !r.engineError && !r.voiceError) return true;
    console.error(JSON.stringify({ fn: "sales-playbook", agent: agentId, inPrompts, engine: r.engineError, voice: r.voiceError }));
  } catch (e) {
    console.error(JSON.stringify({ fn: "sales-playbook", agent: agentId, compile_error: String(e) }));
  }
  await db.from("agent_blueprints").update({ pending_compile: true }).eq("agent_id", agentId);
  return false;
}
