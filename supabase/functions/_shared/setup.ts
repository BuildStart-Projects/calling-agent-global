// What an agent still needs, grouped the way the dashboard shows it. The core part (business details, handoff) is here;
// each skill brings its own list. Only the business part and the main skill can stop an agent from going live.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { keepAutoName, type NamedAgent } from "./agent-names.ts";
import { skillByKey, type SkillRow } from "./skills/registry.ts";
import type { Requirement, SetupFacts, SkillRole } from "./skills/types.ts";

export type SkillState = "on" | "off" | "setting_up";
/** On, off, or added but not switched on yet (its required setup may still be missing). */
export const stateOf = (r: Pick<SkillRow, "enabled" | "enabled_at">): SkillState => (r.enabled ? "on" : r.enabled_at ? "off" : "setting_up");

export type SetupItem = { key: string; label: string; card: string; required: boolean; done: boolean };
export type SetupGroup = { key: string; name: string; role: SkillRole | null; state: SkillState | null; items: SetupItem[] };
export type Missing = { group: string; group_name: string; key: string; label: string; card: string };
export type Setup = {
  groups: SetupGroup[];
  /** 0–100; a required item counts twice. */
  score: number;
  /** Everything required for the skills in use, in the order to ask about it. */
  missing: Missing[];
  /** The part of `missing` that stops going live. */
  blocking: Missing[];
};

const has = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const BUSINESS: Requirement[] = [
  { key: "business", label: "business name and what it does", card: "business", required: true, done: (k) => has(k.blueprint.business?.name) && (has(k.blueprint.business?.description) || has(k.blueprint.business?.industry)) },
  { key: "area", label: "location or service area", card: "business", required: false, done: (k) => has(k.blueprint.business?.address) || has(k.blueprint.business?.service_area) },
];
const HANDOFF: Requirement[] = [
  { key: "handoff", label: "phone number for alerts when a customer wants a person", card: "handoff", required: false, done: (k) => has(k.handoffPhone) },
];

export async function loadSetupFacts(db: SupabaseClient, agentId: string): Promise<SetupFacts> {
  const [bp, items, rules, agent] = await Promise.all([
    db.from("agent_blueprints").select("data").eq("agent_id", agentId).single(),
    db.from("catalog_items").select("price_minor,duration_minutes,bookable,orderable").eq("agent_id", agentId).eq("active", true),
    db.from("availability_rules").select("weekday").eq("agent_id", agentId),
    db.from("agents").select("handoff_phone_e164").eq("id", agentId).maybeSingle(),
  ]);
  const failed = bp.error ?? items.error ?? rules.error ?? agent.error;
  if (failed) throw new Error(`Couldn't load the agent's setup: ${failed.message}`);
  return {
    blueprint: (bp.data?.data ?? {}) as Record<string, any>, catalog: (items.data ?? []) as SetupFacts["catalog"],
    bookingDays: new Set((rules.data ?? []).map((r) => r.weekday)).size, handoffPhone: agent.data?.handoff_phone_e164 ?? null,
  };
}

export function setupOf(rows: SkillRow[], k: SetupFacts): Setup {
  const check = (reqs: Requirement[], settings: Record<string, any> = {}): SetupItem[] =>
    reqs.map((r) => ({ key: r.key, label: r.label, card: r.card, required: r.required, done: r.done(k, settings) }));
  const used = rows.filter((r) => stateOf(r) !== "off").sort((a, b) => Number(b.role === "main") - Number(a.role === "main"));
  const groups: SetupGroup[] = [
    { key: "business", name: "Business", role: null, state: null, items: check(BUSINESS) },
    ...used.flatMap((r) => { const s = skillByKey(r.skill_key); return s ? [{ key: s.key, name: s.name, role: r.role, state: stateOf(r), items: check(s.requirements, r.settings ?? {}) }] : []; }),
    { key: "handoff", name: "When she hands over", role: null, state: null, items: check(HANDOFF) },
  ];
  const missingIn = (g: SetupGroup): Missing[] => g.items.filter((i) => i.required && !i.done).map((i) => ({ group: g.key, group_name: g.name, key: i.key, label: i.label, card: i.card }));
  const all = groups.flatMap((g) => g.items), weight = (i: SetupItem) => (i.required ? 2 : 1);
  const sum = (l: SetupItem[]) => l.reduce((n, i) => n + weight(i), 0);
  return {
    groups, score: Math.round(100 * sum(all.filter((i) => i.done)) / sum(all)),
    missing: groups.flatMap(missingIn), blocking: groups.filter((g) => g.role !== "helper").flatMap(missingIn),
  };
}

export async function loadSkillRows(db: SupabaseClient, agentId: string): Promise<SkillRow[]> {
  const { data, error } = await db.from("agent_skills").select("skill_key,role,enabled,enabled_at,settings").eq("agent_id", agentId);
  if (error) throw new Error(`Couldn't load the agent's skills: ${error.message}`);
  return (data ?? []) as SkillRow[];
}

export async function loadSetup(db: SupabaseClient, agentId: string): Promise<Setup> {
  const [rows, facts] = await Promise.all([loadSkillRows(db, agentId), loadSetupFacts(db, agentId)]);
  return setupOf(rows, facts);
}

/** "business name and what it does, and weekly booking hours" */
export const missingText = (m: Missing[]) => m.map((x) => x.label).join(m.length > 2 ? "; " : " and ");

/** Saves the score, keeps the automatic name right, and moves a draft on to "ready" once the setup chat is done and nothing required is missing. */
export async function refreshReadiness(db: SupabaseClient, agent: NamedAgent & { status: string }): Promise<Setup> {
  const [rows, facts] = await Promise.all([loadSkillRows(db, agent.id), loadSetupFacts(db, agent.id)]);
  const setup = setupOf(rows, facts);
  await keepAutoName(db, agent, facts.blueprint.business?.name, rows);
  await db.from("agent_blueprints").update({ readiness: setup.score }).eq("agent_id", agent.id);
  if (agent.status === "draft" && !setup.blocking.length) {
    const { data } = await db.from("orchestrator_sessions").select("status").eq("agent_id", agent.id).eq("mode", "onboarding").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (data?.status === "completed") {
      await db.from("agents").update({ status: "ready" }).eq("id", agent.id).eq("status", "draft");
      agent.status = "ready";
    }
  }
  return setup;
}
