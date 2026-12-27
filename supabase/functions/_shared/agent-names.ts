// The name an agent gets by itself: "Anna's Salon · Bookings". Only the owner sees it, customers never do. A name the
// owner typed is never replaced (agents.name_source; the database keeps names in an account different).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { skillByKey, type SkillRow } from "./skills/registry.ts";

export type NamedAgent = { id: string; name?: string; name_source?: string };

export function autoAgentName(business: string | null | undefined, rows: SkillRow[]): string | null {
  const b = business?.trim(), main = rows.find((r) => r.role === "main");
  if (!b) return null;
  const skill = main && skillByKey(main.skill_key)?.name;
  return `${b.slice(0, 60).trim()}${skill ? ` · ${skill}` : ""}`;
}

/** Called after every change to what she knows or which skills she has. A name is never worth failing that change for. */
export async function keepAutoName(db: SupabaseClient, agent: NamedAgent, business: string | null | undefined, rows: SkillRow[]): Promise<void> {
  if (agent.name_source !== "auto") return;
  const name = autoAgentName(business, rows);
  if (!name || name === agent.name) return;
  const { data, error } = await db.rpc("set_auto_agent_name", { p_agent: agent.id, p_name: name });
  if (error) console.error(JSON.stringify({ where: "keepAutoName", agent: agent.id, error: error.message }));
  else agent.name = data as string;
}
