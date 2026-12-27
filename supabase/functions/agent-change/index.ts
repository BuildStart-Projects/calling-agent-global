// The forms, the "Add" buttons under a file, undo and the history. Every member may change what the agent knows; putting
// skills back needs an owner or admin, like changing them. The checks and the history: _shared/agent-changes.ts.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";
import { applyNow } from "../_shared/apply-now.ts";
import { applyChanges, matchExisting, recordChanges, revertChanges, type Change } from "../_shared/agent-changes.ts";
import { restoreSkills } from "../_shared/agent-skills.ts";
import { refreshReadiness } from "../_shared/setup.ts";

const agent_id = z.string().uuid();
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"), agent_id,
    changes: z.array(z.object({
      target: z.enum(["field", "item", "faq", "booking_hours", "day_off", "booking_rules", "handoff_phone", "channel", "skill_setting"]),
      key: z.string().max(120).nullish(), value: z.unknown(),
    }).refine((c) => !["item", "faq"].includes(c.target) || !c.key || z.string().uuid().safeParse(c.key).success)).min(1).max(200),
  }),
  z.object({ action: z.literal("accept_suggestions"), agent_id, message_id: z.string().uuid(), picks: z.array(z.number().int().min(0).max(500)).min(1).max(500) }),
  // Undo puts one change back; restore puts back everything since, and including, that change.
  z.object({ action: z.enum(["undo", "restore"]), agent_id, change_id: z.string().uuid(), force: z.boolean().optional() }),
]);

serveHandler("agent-change", async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "method", "POST only");
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "invalid", "Invalid request.");
  const body = parsed.data;
  const access = await requireAgentAccess(req, body.agent_id, ["owner", "admin", "member"]);
  const { db, user, role } = access, agent = access.agent as { id: string; status: string };
  await enforceRateLimit(db, `agent-change:${user.id}`, 120, 600, "Too many changes. Please try again in a few minutes.");

  let changes: Change[], summary: string | undefined, skipped: string[] = [];
  if (body.action === "save") {
    changes = (await applyChanges(db, agent.id, body.changes.map((c) => ({ ...c, value: c.value ?? null })), "user")).changes;
  } else if (body.action === "accept_suggestions") {
    const { data: m } = await db.from("orchestrator_messages").select("id,events,session_id").eq("id", body.message_id).maybeSingle();
    const { data: s } = m ? await db.from("orchestrator_sessions").select("id").eq("id", m.session_id).eq("agent_id", agent.id).maybeSingle() : { data: null };
    const list = s && (m!.events as any[]).find((e) => e.type === "suggestions");
    if (!list) throw new HttpError(404, "gone", "These suggestions aren't there any more. Upload the file again.");
    const picked = [...new Set(body.picks)].map((i) => list.items[i]).filter((x) => x && !x.added);
    const r = await applyChanges(db, agent.id, await matchExisting(db, agent.id, picked.map((x) => x.input)), "document");
    changes = r.changes; skipped = r.locked.map((l) => l.label);
    if (changes.length > 1) summary = `Added ${changes.length} things from ${list.source || "a file"}`;
    for (const x of picked) if (!r.locked.some((l) => l.label === x.label)) x.added = true;
    await db.from("orchestrator_messages").update({ events: m!.events }).eq("id", m!.id);
  } else {
    const { data: first } = await db.from("agent_blueprint_versions").select("version,change_summary,changes,created_at").eq("agent_id", agent.id).eq("id", body.change_id).maybeSingle();
    if (!first) throw new HttpError(404, "gone", "That change is too old to put back.");
    const all = body.action === "undo" ? [first] : ((await db.from("agent_blueprint_versions").select("version,changes").eq("agent_id", agent.id).gte("version", first.version).order("version", { ascending: true })).data ?? []);
    const list = all.flatMap((v) => (v.changes ?? []) as Change[]);
    if (!list.length) throw new HttpError(409, "too_old", "This change can't be put back.");
    const skills = list.some((c) => c.target === "skill");
    if (skills && !["owner", "admin"].includes(role)) throw new HttpError(403, "not_allowed", "Only an owner or admin can change skills.");
    // Everything since that moment is put back on purpose, so later changes to the same thing aren't a surprise.
    const r = await revertChanges(db, agent.id, list, body.force || body.action === "restore");
    if (r.conflicts.length) return json(req, { ok: false, conflict: r.conflicts });
    changes = [...(skills ? await restoreSkills(db, agent, body.action === "restore" ? [...list].reverse() : list) : []), ...r.changes];
    summary = body.action === "undo" ? `Undid: ${first.change_summary ?? "a change"}` : `Put back how it was before ${first.change_summary ? `“${first.change_summary}”` : "an earlier change"}`;
  }

  const change_id = await recordChanges(db, agent.id, "user", changes, { summary });
  const live = change_id ? await applyNow(db, agent, "agent-change") : null;
  const setup = await refreshReadiness(db, agent);
  return json(req, { ok: true, change_id, live, changes: changes.map((c) => ({ target: c.target, key: c.key, label: c.label, text: c.text })), skipped, setup });
});
