// Local packages (reports/LOCAL_INTEGRATION.md §5–6): pausing on the renewal day, resuming after a renewal or added
// allowance, and keeping the engine / campaigns in step with remaining minutes. Never used for global workspaces.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { compileAgent } from "./compile-agent.ts";
import { notify } from "./runtime-tools.ts";
import { localState, type LocalState } from "./entitlements.ts";
import { reloadLandline } from "./landline.ts";

const log = (fields: Record<string, unknown>) => console.log(JSON.stringify({ where: "local-usage", ...fields }));

/** Re-pushes the engine config of every agent with a WhatsApp session (voice on/off and the per-call cap follow the minutes). */
async function pushAgents(db: SupabaseClient, workspaceId: string) {
  const { data: agents } = await db.from("agents").select("id").eq("workspace_id", workspaceId).not("engine_session_id", "is", null);
  const ids = new Set((agents ?? []).map((a) => a.id as string));
  const landlineAgent = await landlineAgentId(db, workspaceId); // may have no WhatsApp session
  if (landlineAgent) ids.add(landlineAgent);
  for (const a of [...ids].map((id) => ({ id }))) await compileAgent(db, a.id, { pushEngine: true }).catch((e) => log({ agent: a.id, push_error: String(e) }));
  await reloadLandline(db, workspaceId); // the landline's accepting flag and per-call cap follow the same minutes
}

async function notifyOncePerCycle(db: SupabaseClient, workspaceId: string, s: LocalState, key: string, title: string, body: string, link = "/app/usage") {
  const since = s.starts_at ?? new Date(Date.now() - 31 * 86_400_000).toISOString();
  const { count } = await db.from("notifications").select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId).eq("type", "usage").eq("title", title).gte("created_at", since);
  if (!count) await notify(db, workspaceId, "usage", title, body, link);
  void key;
}

/** Renewal day reached (D11/D16): pause agents and campaigns until the superadmin renews. */
export async function pauseForCycleEnd(db: SupabaseClient, workspaceId: string) {
  const { data: live } = await db.from("agents").update({ status: "paused", pause_reason: "cycle_ended" })
    .eq("workspace_id", workspaceId).eq("status", "live").select("id");
  for (const a of live ?? []) await compileAgent(db, a.id, { pushEngine: true }).catch((e) => log({ agent: a.id, push_error: String(e) }));
  await db.from("campaigns").update({ status: "paused", pause_reason: "cycle_ended" }).eq("workspace_id", workspaceId).in("status", ["running", "scheduled"]);
  await reloadLandline(db, workspaceId); // D18: the line keeps ringing but stops answering within seconds
  if (live?.length) {
    await notify(db, workspaceId, "usage", "Your package has ended",
      "Your agents are paused until your package is renewed. Contact BuildStart to renew.", "/app/billing");
  }
  log({ workspace: workspaceId, paused_agents: live?.length ?? 0 });
}

/** After a renewal or added minutes/contacts: bring back what the cycle or minutes paused, then re-sync the engine. */
export async function resumeLocal(db: SupabaseClient, workspaceId: string) {
  const s = await localState(db, workspaceId);
  if (!s.active) return;
  const landlineAgent = await landlineAgentId(db, workspaceId);
  const { data: back } = await db.from("agents").update({ status: "live", pause_reason: null })
    .eq("workspace_id", workspaceId).eq("status", "paused").eq("pause_reason", "cycle_ended")
    .or(landlineAgent ? `wa_status.eq.connected,id.eq.${landlineAgent}` : "wa_status.eq.connected").select("id");
  const reasons = s.calling_blocked ? ["cycle_ended"] : ["cycle_ended", "minutes_exhausted"];
  await db.from("campaigns").update({ status: "running", pause_reason: null }).eq("workspace_id", workspaceId).eq("status", "paused").in("pause_reason", reasons);
  await pushAgents(db, workspaceId);
  if (back?.length) await notify(db, workspaceId, "usage", "Your agents are live again", "Your package is active. Your agents are answering calls and messages again.", "/app/agents");
  log({ workspace: workspaceId, resumed_agents: back?.length ?? 0 });
}

/**
 * After a call is counted: when minutes are nearly or fully used, lower the per-call cap or switch calling off,
 * pause campaigns at zero, and warn the owner at 80% and 100% (once per cycle each).
 */
export async function syncLocalCalling(db: SupabaseClient, workspaceId: string, s: LocalState, planMaxSeconds: number) {
  if (!s.active) return;
  const limit = s.call_seconds_limit ?? 0, used = s.call_seconds_used ?? 0, remaining = s.call_seconds_remaining ?? 0;
  if (s.calling_blocked) {
    await db.from("campaigns").update({ status: "paused", pause_reason: "minutes_exhausted" }).eq("workspace_id", workspaceId).in("status", ["running", "scheduled"]);
    await notifyOncePerCycle(db, workspaceId, s, "100", "Call minutes used up",
      "Your agents won't answer calls until more minutes are added or your package renews. Messages still work. Contact BuildStart to add minutes.");
  } else if (limit > 0 && used / limit >= 0.8) {
    await notifyOncePerCycle(db, workspaceId, s, "80", "80% of call minutes used",
      `About ${Math.floor(remaining / 60)} minutes left in your package. Contact BuildStart if you need more.`);
  }
  // Only re-push the engine when the cap actually matters (near the end) or calling is now off.
  if (s.calling_blocked || remaining < planMaxSeconds) await pushAgents(db, workspaceId);
}

async function landlineAgentId(db: SupabaseClient, workspaceId: string): Promise<string | null> {
  const { data } = await db.from("landline_lines").select("agent_id").eq("workspace_id", workspaceId).eq("enabled", true).maybeSingle();
  return (data?.agent_id as string | null) ?? null;
}

/** Days-left reminders before the renewal day (3 days, 1 day), once each per cycle. */
export async function remindRenewal(db: SupabaseClient, workspaceId: string, s: LocalState) {
  if (!s.active || !s.ends_at) return;
  const hours = (new Date(s.ends_at).getTime() - Date.now()) / 3_600_000;
  const day = new Date(s.ends_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Colombo" });
  if (hours <= 24) {
    await notifyOncePerCycle(db, workspaceId, s, "1d", "Your package renews tomorrow",
      `Your agents pause at 00:00 on ${day} unless your package is renewed. Contact BuildStart to renew.`, "/app/billing");
  } else if (hours <= 72) {
    await notifyOncePerCycle(db, workspaceId, s, "3d", "Your package renews in 3 days",
      `Your agents pause at 00:00 on ${day} unless your package is renewed. Contact BuildStart to renew.`, "/app/billing");
  }
}
