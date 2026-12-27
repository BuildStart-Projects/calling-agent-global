// The list of skills: the only place that knows all of them. A new skill is a new folder and one line here.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Skill, SkillRole, SkillTool } from "./types.ts";
import sales from "./sales/skill.ts";
import booking from "./booking/skill.ts";
import order from "./order/skill.ts";

/** The order here is also the order of the tools and helper texts in the prompts. */
export const SKILLS: Skill[] = [sales, booking, order];

export const skillByKey = (key: string): Skill | undefined => SKILLS.find((s) => s.key === key);

/** A skill as one agent uses it. */
export type AgentSkill = { skill: Skill; role: SkillRole; settings: Record<string, any> };
/** An agent's switched-on skills. `on` is main and helpers together, in registry order. */
export type AgentSkills = { main: AgentSkill; helpers: AgentSkill[]; on: AgentSkill[] };
export type SkillRow = { skill_key: string; role: SkillRole; enabled: boolean; enabled_at?: string | null; settings?: Record<string, any> | null };

/** Turns agent_skills rows into the agent's skills. Exactly one main skill is a database rule, so none is an error. */
export function toAgentSkills(rows: SkillRow[]): AgentSkills {
  const on = SKILLS.flatMap((skill) => {
    const r = rows.find((x) => x.skill_key === skill.key && x.enabled);
    return r ? [{ skill, role: r.role, settings: r.settings ?? {} }] : [];
  });
  const main = on.find((s) => s.role === "main");
  if (!main) throw new Error("This agent has no main skill.");
  return { main, helpers: on.filter((s) => s.role === "helper"), on };
}

export async function loadAgentSkills(db: SupabaseClient, agentId: string): Promise<AgentSkills> {
  const { data, error } = await db.from("agent_skills").select("skill_key,role,enabled,settings").eq("agent_id", agentId);
  if (error) throw new Error(`Couldn't load the agent's skills: ${error.message}`);
  return toAgentSkills((data ?? []) as SkillRow[]);
}

/** Which skill a tool belongs to; undefined for core tools and unknown names. */
export function skillTool(name: string): { skill: Skill; tool: SkillTool } | undefined {
  for (const skill of SKILLS) {
    const tool = skill.tools.find((t) => t.decl.name === name);
    if (tool) return { skill, tool };
  }
}

// ───────────────────────────── Results ─────────────────────────────
const CORE_OUTCOMES = ["interested", "not_interested", "callback_requested", "wrong_number", "do_not_call", "unknown"];

/** Campaign results this agent can record. */
export function campaignOutcomes(s: AgentSkills): string[] {
  return [...s.on.flatMap((x) => x.skill.outcomes.map((o) => o.outcome)), ...CORE_OUTCOMES];
}

/** Any result a skill or the core knows (a call that started before a skill was switched off may still report it). */
export function isCampaignOutcome(v: unknown): v is string {
  return typeof v === "string" && (CORE_OUTCOMES.includes(v) || SKILLS.some((s) => s.outcomes.some((o) => o.outcome === v)));
}

/** What really happened on a call: the best result of the tools that succeeded, or null. */
export function outcomeFromTools(tools: Array<{ name: string; result?: any }>): string | null {
  const got = SKILLS.flatMap((s) => s.outcomes).filter((o) => tools.some((t) => t.name === o.tool && t.result?.ok === true));
  return got.sort((a, b) => b.rank - a.rank)[0]?.outcome ?? null;
}

// ───────────────────────────── Calls that belong to a skill ─────────────────────────────
/** The agents (of those given, or all) where the skill of this kind of confirmation call is on. */
export async function agentsConfirming(db: SupabaseClient, kind: "booking" | "order", agentIds?: string[]): Promise<Set<string>> {
  const skill = SKILLS.find((s) => s.confirmationKind === kind);
  if (!skill) return new Set();
  let q = db.from("agent_skills").select("agent_id").eq("skill_key", skill.key).eq("enabled", true);
  if (agentIds) q = q.in("agent_id", [...new Set(agentIds)]);
  const { data, error } = await q;
  if (error) throw new Error(`Couldn't load the agents' skills: ${error.message}`);
  return new Set((data ?? []).map((r) => r.agent_id as string));
}

/** The skill a campaign goal needs, when this agent doesn't have it switched on. */
export function missingCampaignSkill(s: AgentSkills, goal: string): Skill | null {
  const needed = SKILLS.find((x) => x.campaignGoals?.includes(goal));
  return needed && !s.on.some((x) => x.skill.key === needed.key) ? needed : null;
}
