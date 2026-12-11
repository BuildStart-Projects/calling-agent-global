// Sales playbook (Sales agents only): the owner saves edits / approves, or asks AI to draft it again.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { loadCompileContext } from "../_shared/compiler.ts";
import { compileAgent } from "../_shared/compile-agent.ts";
import { generateSalesPlaybook, savePlaybook } from "../_shared/sales-playbook-writer.ts";
import { cleanPlaybook } from "../_shared/sales-playbook.ts";
import { chargeUsage } from "../_shared/credits.ts";
import { requireGate } from "../_shared/entitlements.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";

const Body = z.object({
  agent_id: z.string().uuid(),
  action: z.enum(["save", "regenerate"]),
  playbook: z.record(z.unknown()).optional(),
  approve: z.boolean().optional(),
});

serveHandler("sales-playbook", async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "method", "POST only");
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "invalid", "Invalid request.");
  const body = parsed.data;
  const { db, agent, workspace, user } = await requireAgentAccess(req, body.agent_id, ["owner", "admin", "member"]);
  if (agent.type !== "sales") throw new HttpError(400, "not_sales", "Only Sales agents have a sales playbook.");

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
