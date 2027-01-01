// A number was connected: the agent goes live by itself. She stays off only when the owner or BuildStart paused her, when
// credits or the package ran out, or when something she needs is still missing.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { turnOnReadyHelpers } from "./agent-skills.ts";
import { compileAgent } from "./compile-agent.ts";
import { gate, getMarket } from "./entitlements.ts";
import { loadSetup } from "./setup.ts";

/** `why`: what to tell the owner when she isn't live. */
export async function liveOnConnect(db: SupabaseClient, agentId: string): Promise<{ live: boolean; why?: string }> {
  const { data: agent } = await db.from("agents").select("*").eq("id", agentId).maybeSingle();
  if (!agent) return { live: false };
  if (agent.status === "live") return { live: true };
  const { data: ws } = await db.from("workspaces").select("status").eq("id", agent.workspace_id).maybeSingle();
  if (ws?.status !== "active") return { live: false };

  if (agent.status === "paused") {
    if (agent.pause_reason === "admin") return { live: false, why: "BuildStart paused this agent. Contact us to switch her on again." };
    if (!["disconnected", "no_credits", "cycle_ended"].includes(agent.pause_reason)) return { live: false, why: "You paused this agent, so she stays paused. Go live when you want her to answer." };
  } else if ((await loadSetup(db, agentId)).blocking.length) return { live: false, why: "She needs a few more details before she can go live." };

  if (!(await gate(db, agent.workspace_id, "go_live", 0.5))) {
    const local = (await getMarket(db, agent.workspace_id)) === "local";
    // With this reason a top-up or a renewal brings her back.
    if (agent.status === "paused") await db.from("agents").update({ pause_reason: local ? "cycle_ended" : "no_credits" }).eq("id", agentId).eq("status", "paused").eq("pause_reason", agent.pause_reason);
    return { live: false, why: local ? "Your package has ended. She goes live as soon as it's renewed." : "You're out of credits. Top up or upgrade to go live." };
  }

  // The engine's event and the open page both get here: only one of them does the work.
  const before = { status: agent.status, pause_reason: agent.pause_reason ?? null };
  let claim = db.from("agents").update({ status: "live", pause_reason: null }).eq("id", agentId).eq("status", agent.status);
  if (agent.pause_reason) claim = claim.eq("pause_reason", agent.pause_reason);
  const { data: mine, error } = await claim.select("id").maybeSingle();
  if (error) throw error;
  if (!mine) return { live: (await db.from("agents").select("status").eq("id", agentId).maybeSingle()).data?.status === "live" };

  let problem: string | null = null;
  for (let i = 0; i < 2; i++) {
    try {
      if (agent.status !== "paused") {
        await db.from("orchestrator_sessions").update({ status: "completed", completed_at: new Date().toISOString() }).eq("agent_id", agentId).eq("mode", "onboarding").eq("status", "active");
        await turnOnReadyHelpers(db, agent);
      }
      problem = (await compileAgent(db, agentId, { pushEngine: true })).engineError;
    } catch (e) { problem = String(e); }
    if (!problem) return { live: true };
  }
  // The engine doesn't know she's on: never show her as live then. The sweep (agent-compile) tries paused ones again.
  console.error(JSON.stringify({ where: "live-on-connect", agent: agentId, error: problem }));
  await db.from("agents").update(before).eq("id", agentId).eq("status", "live");
  return { live: false, why: "She couldn't be switched on just now. Press Go live to try again." };
}

/** Every few minutes: agents that are connected but couldn't be switched on when their number was connected. */
export async function retryLive(db: SupabaseClient): Promise<number> {
  const { data } = await db.from("agents").select("id").eq("status", "paused").eq("pause_reason", "disconnected").eq("wa_status", "connected").limit(25);
  let n = 0;
  for (const a of data ?? []) if ((await liveOnConnect(db, a.id).catch((e) => { console.error(JSON.stringify({ where: "live-on-connect", agent: a.id, error: String(e) })); return { live: false }; })).live) n++;
  return n;
}
