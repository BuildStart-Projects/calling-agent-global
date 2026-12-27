// An agent's skills: create an agent with them, add, switch on or off, change the main one, their settings, which items
// they cover, and the discount limit. Owners and admins only. The rules are in _shared/agent-skills.ts.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess, requireUser, serviceClient, userClient } from "../_shared/supabase.ts";
import { applyNow } from "../_shared/apply-now.ts";
import { applyChanges, recordChanges } from "../_shared/agent-changes.ts";
import { skillByKey } from "../_shared/skills/registry.ts";
import { loadSkillRows, refreshReadiness } from "../_shared/setup.ts";
import { suggestSkills } from "../_shared/skill-suggestion.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";
import { addHelpers, checkCombination, saveDiscount, saveSettings, setMain, skillChanges, skillStatus, turnOff, turnOn } from "../_shared/agent-skills.ts";

const agent_id = z.string().uuid(), skill = z.string().regex(/^[a-z_]{2,40}$/);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), main: skill, helpers: z.array(skill).max(5).default([]), name: z.string().trim().max(80).optional() }),
  z.object({ action: z.literal("suggest"), text: z.string().trim().min(3).max(1000) }),
  z.object({ action: z.literal("status"), agent_id }),
  z.object({ action: z.literal("add"), agent_id, skill, items: z.array(z.string().uuid()).max(500).optional() }),
  z.object({ action: z.literal("turn_on"), agent_id, skill }),
  z.object({ action: z.literal("turn_off"), agent_id, skill }),
  z.object({ action: z.literal("set_main"), agent_id, skill, preview: z.boolean().optional() }),
  z.object({ action: z.literal("save_settings"), agent_id, skill, settings: z.record(z.unknown()) }),
  z.object({ action: z.literal("set_items"), agent_id, items: z.array(z.object({ id: z.string().uuid(), bookable: z.boolean(), orderable: z.boolean() })).min(1).max(500) }),
  z.object({ action: z.literal("save_discount"), agent_id, discount: z.record(z.unknown()).nullable() }),
]);

/** What new_agent (database) can refuse, in plain words. */
const CREATE_ERRORS: Record<string, [number, string]> = {
  agent_limit_reached: [403, "Your package doesn't include more agents. Upgrade to add another one."],
  workspace_suspended: [403, "This workspace isn't active."],
  "no workspace": [403, "Only the owner or an admin can create agents."],
};

serveHandler("agent-skills", async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "method", "POST only");
  const body = Body.parse(await readJson(req));

  if (body.action === "create") {
    const user = await requireUser(req);
    await enforceRateLimit(serviceClient(), `agent-skills:${user.id}`, 60, 3600, "Too many changes. Please try again in a while.");
    checkCombination(body.main, body.helpers);
    const { data: id, error } = await userClient(req).rpc("new_agent", { p_main: body.main, p_name: body.name ?? null });
    if (error || !id) {
      const [status, message] = CREATE_ERRORS[error?.message ?? ""] ?? [500, "Couldn't create the agent. Please try again."];
      throw new HttpError(status, (error?.message ?? "create_failed").replace(/\s+/g, "_"), message);
    }
    const { db, agent, workspace } = await requireAgentAccess(req, id as string, ["owner", "admin"]);
    try {
      await skillByKey(body.main)!.onAdd?.(db, agent.id, workspace.timezone);
      if (body.helpers.length) await addHelpers(db, agent, workspace.timezone, body.helpers);
    } catch (e) { await db.from("agents").delete().eq("id", agent.id); throw e; } // the agent made a moment ago: no half-made agents
    return json(req, { agent_id: agent.id, skills: await skillStatus(db, agent.id) });
  }

  // "Describe your business": before there is an agent, so nothing is saved.
  if (body.action === "suggest") {
    const user = await requireUser(req);
    await enforceRateLimit(serviceClient(), `skill-suggest:${user.id}`, 10, 3600, "Please choose the skills yourself this time.");
    return json(req, await suggestSkills(serviceClient(), body.text));
  }

  if (body.action === "status") {
    const { db, agent } = await requireAgentAccess(req, body.agent_id);
    const [skills, setup] = await Promise.all([skillStatus(db, agent.id), refreshReadiness(db, agent as { id: string; status: string })]);
    return json(req, { skills, setup });
  }

  const { db, agent, workspace, user } = await requireAgentAccess(req, body.agent_id, ["owner", "admin"]);
  if (body.action === "set_main" && body.preview) return json(req, { changes: await setMain(db, agent, workspace.timezone, body.skill, true) });
  await enforceRateLimit(db, `agent-skills:${user.id}`, 60, 3600, "Too many changes. Please try again in a while.");
  let changes: unknown, change_id: string | null = null;
  const before = await loadSkillRows(db, agent.id);
  switch (body.action) {
    case "add": await addHelpers(db, agent, workspace.timezone, [body.skill], body.items); break;
    case "turn_on": await turnOn(db, agent, workspace.timezone, body.skill); break;
    case "turn_off": await turnOff(db, agent, body.skill); break;
    case "set_main": changes = await setMain(db, agent, workspace.timezone, body.skill); break;
    case "save_settings": await saveSettings(db, agent, body.skill, body.settings); break;
    case "set_items": {
      const r = await applyChanges(db, agent.id, body.items.map((i) => ({ target: "item" as const, key: i.id, value: { bookable: i.bookable, orderable: i.orderable } })), "user");
      change_id = await recordChanges(db, agent.id, "user", r.changes, { summary: "Changed which items can be booked or ordered" });
      break;
    }
    case "save_discount": change_id = await saveDiscount(db, agent, body.discount); break;
  }
  const done = skillChanges(before, await loadSkillRows(db, agent.id));
  // The main change first: "Bookings is the main skill now", then what it switched on or off.
  done.sort((a, b) => Number((b as any).key === (body as any).skill) - Number((a as any).key === (body as any).skill));
  if (done.length) change_id = await recordChanges(db, agent.id, "user", done, { summary: done[0]!.text, skill: "skill" in body ? body.skill : null });
  const live = await applyNow(db, agent as { id: string; status: string }, "agent-skills");
  const [skills, setup] = await Promise.all([skillStatus(db, agent.id), refreshReadiness(db, agent as { id: string; status: string })]);
  return json(req, { ok: true, live, change_id, ...(changes ? { changes } : {}), skills, setup });
});
