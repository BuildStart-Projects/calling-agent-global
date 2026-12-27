// Changing an agent's skills: which combinations are allowed, what must be set up first, and what happens when a skill
// is switched on or off. Everything a skill needs is described by the skill itself (skills/registry.ts).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";
import { setConfirmStatus } from "./confirmations.ts";
import { DiscountSchema, type Discount } from "./discounts.ts";
import { discountText, saveField, type Change } from "./agent-changes.ts";
import { loadSetupFacts, loadSkillRows as rowsOf, stateOf, type SkillState } from "./setup.ts";
import { skillByKey, type SkillRow } from "./skills/registry.ts";
import type { SetupFacts, Skill } from "./skills/types.ts";

type Agent = Record<string, any>;
export type SkillStatus = { key: string; name: string; role: "main" | "helper"; state: SkillState; settings: Record<string, any>; missing: string[]; recommended: string[] };

/** Before the first go-live an agent is a draft or ready; it never goes back to those. */
const neverLive = (agent: Agent) => agent.status === "draft" || agent.status === "ready";

function known(key: string): Skill {
  const s = skillByKey(key);
  if (!s) throw new HttpError(400, "unknown_skill", "That skill doesn't exist.");
  return s;
}

/** One main skill, and only helpers it can have. */
export function checkCombination(main: string, helpers: string[]) {
  const m = known(main);
  if (!m.roles.includes("main")) throw new HttpError(400, "not_main", `${m.name} can't be the main skill.`);
  if (new Set(helpers).size !== helpers.length || helpers.includes(main)) throw new HttpError(400, "duplicate_skill", "Each skill can be added once.");
  for (const h of helpers.map(known)) if (!canHelp(m, h)) throw new HttpError(400, "not_allowed", `${h.name} can't be added to an agent whose main skill is ${m.name}.`);
}
const canHelp = (main: Skill, helper: Skill) => helper.roles.includes("helper") && main.helpersAllowed.includes(helper.key);

const open = (s: Skill, k: SetupFacts, required: boolean, settings: Record<string, any> = {}) => s.requirements.filter((r) => r.required === required && !r.done(k, settings)).map((r) => r.label);

function requireSetup(s: Skill, k: SetupFacts) {
  const missing = open(s, k, true);
  if (missing.length) throw new HttpError(409, "setup_missing", `${s.name} still needs ${missing.join(" and ")}.`);
}

/** What the dashboard shows: every skill of the agent, its state and what is missing. */
export async function skillStatus(db: SupabaseClient, agentId: string): Promise<SkillStatus[]> {
  const [rows, facts] = await Promise.all([rowsOf(db, agentId), loadSetupFacts(db, agentId)]);
  return rows.flatMap((r) => {
    const s = skillByKey(r.skill_key);
    return s ? [{ key: s.key, name: s.name, role: r.role, state: stateOf(r), settings: r.settings ?? {}, missing: open(s, facts, true, r.settings ?? {}), recommended: open(s, facts, false, r.settings ?? {}) }] : [];
  }).sort((a, b) => Number(b.role === "main") - Number(a.role === "main"));
}

/** Saves the rows given (all or nothing); the others stay as they are. */
async function save(db: SupabaseClient, agentId: string, rows: SkillRow[]) {
  const p_skills = rows.map((r) => ({ skill_key: r.skill_key, role: r.role, enabled: r.enabled, settings: r.settings ?? {}, skill_version: skillByKey(r.skill_key)?.version ?? 1 }));
  const { error } = await db.rpc("set_agent_skills", { p_agent: agentId, p_skills });
  if (error) { console.error(JSON.stringify({ fn: "agent-skills", agent: agentId, save_error: error.message })); throw new HttpError(500, "save_failed", "Couldn't save the skills. Please try again."); }
}

/** Marks the catalogue items a newly added skill covers: the owner's choice, or its own suggestion ("all": it's the only skill). */
async function markItems(db: SupabaseClient, agentId: string, s: Skill, chosen?: string[] | "all") {
  if (!s.covers) return;
  const { data, error } = await db.from("catalog_items").select("id,duration_minutes").eq("agent_id", agentId);
  if (error) throw new Error(error.message);
  const ids = (data ?? []).filter((i) => (chosen === "all" || (chosen ? chosen.includes(i.id) : s.covers!.preselect(i)))).map((i) => i.id);
  if (!ids.length) return;
  const r = await db.from("catalog_items").update({ [s.covers.column]: true }).eq("agent_id", agentId).in("id", ids);
  if (r.error) throw new Error(r.error.message);
}

/** After a skill is switched off: its queued confirmation calls are cancelled and campaigns that need it are paused. */
async function wrapUp(db: SupabaseClient, agentId: string, s: Skill) {
  if (s.confirmationKind) {
    const { data } = await db.from("confirmation_calls").select("*").eq("agent_id", agentId).eq("kind", s.confirmationKind).eq("status", "queued").limit(1000);
    for (const r of data ?? []) await setConfirmStatus(db, r, { status: "skipped", last_error: `${s.name} was switched off.` });
  }
  if (s.campaignGoals?.length) {
    await db.from("campaigns").update({ status: "paused", pause_reason: "skill_off" }).eq("agent_id", agentId).in("goal_type", s.campaignGoals).in("status", ["running", "scheduled"]);
  }
}

/** Adds helpers. They start as "setting up"; turnOnReadyHelpers or the owner switches them on. */
export async function addHelpers(db: SupabaseClient, agent: Agent, timezone: string, keys: string[], items?: string[]) {
  const rows = await rowsOf(db, agent.id);
  const main = rows.find((r) => r.role === "main" && r.enabled)!;
  for (const k of keys) if (rows.some((r) => r.skill_key === k)) throw new HttpError(409, "already_added", `${known(k).name} is already added.`);
  // Combinations are checked with every helper that is on or being set up, not with switched-off ones.
  checkCombination(main.skill_key, [...rows.filter((r) => r.role === "helper" && stateOf(r) !== "off").map((r) => r.skill_key), ...keys]);
  for (const k of keys) await known(k).onAdd?.(db, agent.id, timezone);
  await save(db, agent.id, keys.map((k) => ({ skill_key: k, role: "helper", enabled: false })));
  for (const k of keys) await markItems(db, agent.id, known(k), items);
}

/** Before the first go-live, a helper switches on by itself once its required setup is complete. Safe to call often. */
export async function turnOnReadyHelpers(db: SupabaseClient, agent: Agent): Promise<boolean> {
  if (!neverLive(agent)) return false;
  const rows = await rowsOf(db, agent.id);
  const main = skillByKey(rows.find((r) => r.role === "main" && r.enabled)?.skill_key ?? "");
  const waiting = rows.filter((r) => { const s = skillByKey(r.skill_key); return r.role === "helper" && stateOf(r) === "setting_up" && main && s && canHelp(main, s); });
  if (!waiting.length) return false;
  const facts = await loadSetupFacts(db, agent.id);
  const ready = waiting.filter((r) => !open(known(r.skill_key), facts, true).length);
  if (ready.length) await save(db, agent.id, ready.map((r) => ({ ...r, enabled: true })));
  return ready.length > 0;
}

export async function turnOn(db: SupabaseClient, agent: Agent, timezone: string, key: string) {
  const s = known(key), rows = await rowsOf(db, agent.id);
  const row = rows.find((r) => r.skill_key === key);
  if (!row) throw new HttpError(404, "not_added", `${s.name} isn't added to this agent.`);
  if (row.enabled) return;
  checkCombination(rows.find((r) => r.role === "main" && r.enabled)!.skill_key, [...rows.filter((r) => r.role === "helper" && r.enabled).map((r) => r.skill_key), key]);
  requireSetup(s, await loadSetupFacts(db, agent.id));
  await s.onAdd?.(db, agent.id, timezone);
  await save(db, agent.id, [{ ...row, role: "helper", enabled: true }]);
}

export async function turnOff(db: SupabaseClient, agent: Agent, key: string) {
  const s = known(key), row = (await rowsOf(db, agent.id)).find((r) => r.skill_key === key);
  if (!row) throw new HttpError(404, "not_added", `${s.name} isn't added to this agent.`);
  if (row.role === "main" && row.enabled) throw new HttpError(409, "main_skill", "The main skill can't be switched off. Choose another main skill first.");
  if (stateOf(row) === "setting_up") return removeUnused(db, agent.id, key);
  if (!row.enabled) return;
  await save(db, agent.id, [{ ...row, enabled: false }]);
  await wrapUp(db, agent.id, s);
}

/** A skill that was added but never on has nothing to keep. */
async function removeUnused(db: SupabaseClient, agentId: string, key: string) {
  const { error } = await db.from("agent_skills").delete().eq("agent_id", agentId).eq("skill_key", key).eq("enabled", false).is("enabled_at", null);
  if (error) throw new HttpError(500, "save_failed", "Couldn't save the skills. Please try again.");
}

export type MainPlan = { becomes_helper: string[]; switched_off: string[] };

/** Makes another skill the main one. The old main becomes a helper when that combination is allowed, otherwise it is
 *  switched off; so is any helper the new main can't have. Nothing is deleted. With `preview`, only says what would change. */
export async function setMain(db: SupabaseClient, agent: Agent, timezone: string, key: string, preview = false): Promise<MainPlan> {
  const next = known(key), rows = await rowsOf(db, agent.id);
  if (!next.roles.includes("main")) throw new HttpError(400, "not_main", `${next.name} can't be the main skill.`);
  const old = rows.find((r) => r.role === "main" && r.enabled)!;
  if (old.skill_key === key) return { becomes_helper: [], switched_off: [] };
  const others = rows.filter((r) => r.skill_key !== key && (r.enabled || stateOf(r) === "setting_up"));
  const stays = (r: SkillRow) => { const s = skillByKey(r.skill_key); return Boolean(s && canHelp(next, s)); };
  const off = others.filter((r) => !stays(r));
  const plan = { becomes_helper: stays(old) ? [old.skill_key] : [], switched_off: off.filter((r) => r.enabled).map((r) => r.skill_key) };
  if (preview) return plan;
  // On an agent that is or was live, the new main must be ready to work right away.
  if (!neverLive(agent)) requireSetup(next, await loadSetupFacts(db, agent.id));
  await next.onAdd?.(db, agent.id, timezone);
  const row = rows.find((r) => r.skill_key === key);
  // A skill that isn't allowed any more counts as switched off, also when it was still being set up.
  const drop = off.filter((r) => r.enabled || r.role === "main");
  await save(db, agent.id, [...drop.map((r) => ({ ...r, role: "helper" as const, enabled: false })), ...(stays(old) ? [{ ...old, role: "helper" as const }] : []), { skill_key: key, settings: row?.settings ?? {}, role: "main", enabled: true }]);
  if (!row) await markItems(db, agent.id, next, others.every((r) => off.includes(r)) ? "all" : undefined);
  for (const r of drop) await wrapUp(db, agent.id, known(r.skill_key));
  return plan;
}

export async function saveSettings(db: SupabaseClient, agent: Agent, key: string, settings: unknown) {
  const s = known(key), row = (await rowsOf(db, agent.id)).find((r) => r.skill_key === key);
  if (!row) throw new HttpError(404, "not_added", `${s.name} isn't added to this agent.`);
  const parsed = s.settings.safeParse(settings);
  if (!parsed.success) throw new HttpError(400, "bad_settings", "Some of these settings aren't valid.");
  await save(db, agent.id, [{ ...row, settings: parsed.data }]);
}

/** Sets or removes (null) the discount limit. Returns its history entry. */
export async function saveDiscount(db: SupabaseClient, agent: Agent, discount: unknown): Promise<string | null> {
  const parsed = discount === null ? null : DiscountSchema.safeParse(discount);
  if (parsed && !parsed.success) throw new HttpError(400, "bad_discount", parsed.error.issues[0]?.message ?? "That discount isn't valid.");
  const d = parsed?.data as Discount | undefined;
  return saveField(db, agent.id, "pricing.discount", d ?? null, { summary: d ? `Discount: ${discountText(d)}` : "Removed the discount limit" });
}

// ───────────────────────────── History of skills ─────────────────────────────
type Was = { role: "main" | "helper"; state: SkillState; settings: Record<string, any> } | null;
const STATE_TEXT: Record<SkillState, string> = { on: "on", off: "off", setting_up: "being set up" };

/** What changed between two moments, for the history. */
export function skillChanges(before: SkillRow[], after: SkillRow[]): Change[] {
  const view = (l: SkillRow[], k: string): Was => { const r = l.find((x) => x.skill_key === k); return r ? { role: r.role, state: stateOf(r), settings: r.settings ?? {} } : null; };
  return [...new Set([...before, ...after].map((r) => r.skill_key))].flatMap((key) => {
    const b = view(before, key), a = view(after, key), name = skillByKey(key)?.name ?? key;
    if (JSON.stringify(b) === JSON.stringify(a)) return [];
    const text = !b ? `Added ${name}` : !a ? `Removed ${name}` : a.role === "main" && b.role !== "main" ? `${name} is the main skill now` : b.role === "main" && a.role !== "main" && a.state === "on" ? `${name} helps now` : b.state !== a.state ? `${name} is ${STATE_TEXT[a.state]} now` : `${name}: settings changed`;
    return [{ target: "skill", key, label: name, text, before: b, after: a }];
  });
}

/** Puts an agent's skills back to how they were before these changes. The same rules apply as for any change. */
export async function restoreSkills(db: SupabaseClient, agent: Agent, changes: Change[]): Promise<Change[]> {
  const list = changes.filter((c) => c.target === "skill");
  if (!list.length) return [];
  const rows = await rowsOf(db, agent.id), next = new Map(rows.map((r) => [r.skill_key, { ...r }]));
  for (const c of list) {
    const was = c.before as Was, r = next.get(c.key);
    if (was) next.set(c.key, { ...(r ?? { skill_key: c.key, enabled_at: null }), role: was.role, enabled: was.state === "on", settings: was.settings });
    else if (r) next.set(c.key, { ...r, role: "helper", enabled: false });
  }
  const on = [...next.values()].filter((r) => r.enabled), main = on.filter((r) => r.role === "main");
  if (main.length !== 1) throw new HttpError(409, "changed_since", "The skills were changed again since then. Change them on the Skills page instead.");
  checkCombination(main[0]!.skill_key, on.filter((r) => r.role === "helper").map((r) => r.skill_key));
  const newlyOn = on.filter((r) => !rows.some((x) => x.skill_key === r.skill_key && x.enabled));
  if (newlyOn.length && !neverLive(agent)) { const facts = await loadSetupFacts(db, agent.id); for (const r of newlyOn) requireSetup(known(r.skill_key), facts); }
  await save(db, agent.id, list.flatMap((c) => next.get(c.key) ?? []));
  for (const c of list) {
    const was = rows.find((r) => r.skill_key === c.key), now = next.get(c.key);
    if (was?.enabled && !now?.enabled) await wrapUp(db, agent.id, known(c.key));
    if (!c.before && now && !now.enabled) await removeUnused(db, agent.id, c.key);
  }
  return skillChanges(rows, await rowsOf(db, agent.id));
}
