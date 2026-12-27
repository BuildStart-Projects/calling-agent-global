import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { compileAgent } from "./compile-agent.ts";

/** "now": calls and chats use it from this moment. "soon": saved, the five-minute sweep brings it live.
 *  "saved": this agent has never been live, so there is nothing to update yet. */
export type Live = "now" | "soon" | "saved";

/** Rebuilds a live agent's instructions right after a change. The change is saved either way. */
export async function applyNow(db: SupabaseClient, agent: { id: string; status: string }, fn: string): Promise<Live> {
  if (agent.status === "draft" || agent.status === "ready") return "saved";
  try {
    const r = await compileAgent(db, agent.id);
    if (!r.engineError && !r.voiceError) return "now";
    console.error(JSON.stringify({ fn, agent: agent.id, engine: r.engineError, voice: r.voiceError }));
  } catch (e) {
    console.error(JSON.stringify({ fn, agent: agent.id, compile_error: String(e) }));
  }
  await db.from("agent_blueprints").update({ pending_compile: true }).eq("agent_id", agent.id);
  return "soon";
}
