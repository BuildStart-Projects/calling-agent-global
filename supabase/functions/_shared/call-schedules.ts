// Scheduled calls (migration 20261231000058): numbers the owner gives, called at the hours they picked, and single "call now"
// calls. A normal outgoing call of the same agent: no script, and no greeting is sent, so the engine uses the agent's own
// "Greeting when answering". call-schedule plans them, schedule-dispatcher places them, engine-webhook brings the result.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { zonedTime } from "./callbacks.ts";
import { localParts, platformSetting } from "./campaigns.ts";
import { hasCredits } from "./credits.ts";
import { speakableCall } from "./elevenlabs.ts";
import { engine } from "./engine.ts";
import { getMarket, localState } from "./entitlements.ts";
import { landlineFor } from "./landline.ts";
import { notify } from "./notify.ts";

export type Channel = "whatsapp" | "landline";
export type Limits = { max_per_hour: number; first_hour: number; last_hour: number; max_people: number };
export const limits = (db: SupabaseClient) => platformSetting<Limits>(db, "call_schedules", { max_per_hour: 20, first_hour: 8, last_hour: 21, max_people: 500 });

const HOUR = 3600_000, LATE = HOUR, STALE = 20 * 60_000;

/** The hours of one day that can be picked, as the moments they start. */
export function dayHours(date: string, tz: string, l: Pick<Limits, "first_hour" | "last_hour">): Date[] {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Array.from({ length: l.last_hour - l.first_hour }, (_, i) => zonedTime(y, m, d, l.first_hour + i, 0, tz));
}

/** A call that waited too long isn't made any more: an hour late, or too late in the evening. */
export function tooLate(due: Date, now: Date, tz: string, l: Pick<Limits, "first_hour" | "last_hour">): boolean {
  const { hhmm } = localParts(now, tz), at = (h: number, m: string) => `${String(h).padStart(2, "0")}:${m}`;
  return +now - +due > LATE || hhmm >= at(l.last_hour, "30") || hhmm < at(l.first_hour, "00");
}

/** Why this agent can't call right now (for the owner), or how long a call may take. */
export async function canCall(db: SupabaseClient, agent: Record<string, any>, channel: Channel): Promise<{ why: string } | { why?: undefined; maxSeconds?: number }> {
  const [{ data: ws }, market] = await Promise.all([db.from("workspaces").select("status").eq("id", agent.workspace_id).maybeSingle(), getMarket(db, agent.workspace_id)]);
  if (ws?.status !== "active") return { why: "This account isn't active." };
  if (agent.status !== "live") return { why: "The agent isn't live." };
  if (channel === "landline") {
    const { line } = await landlineFor(db, agent.workspace_id);
    if (!line || !line.outbound_enabled || line.agent_id !== agent.id) return { why: "The landline isn't available for this agent." };
  } else if (agent.wa_status !== "connected" || !agent.engine_session_id) return { why: "WhatsApp is disconnected." };
  if (market !== "local") return (await hasCredits(db, agent.workspace_id, 1)) ? {} : { why: "You're out of credits." };
  const s = await localState(db, agent.workspace_id);
  if (!s.active) return { why: "Your package has ended." };
  const left = s.call_seconds_remaining ?? 0;
  return left > 0 ? { maxSeconds: Math.min(900, left) } : { why: "You've used all your call minutes." };
}

/** Calls this agent placed in the last hour, planned or "call now". */
export async function callsInLastHour(db: SupabaseClient, agentId: string, now = new Date()): Promise<number> {
  const { count } = await db.from("scheduled_numbers").select("id", { count: "exact", head: true }).eq("agent_id", agentId).gt("dialed_at", new Date(+now - HOUR).toISOString());
  return count ?? 0;
}

/** Is an automatic call of this agent in progress (scheduled, callback, confirmation or campaign)? */
export async function onACall(db: SupabaseClient, agentId: string): Promise<boolean> {
  const busy = async (table: string, status: string) => ((await db.from(table).select("id").eq("agent_id", agentId).eq("status", status).limit(1)).data ?? []).length > 0;
  if ((await Promise.all([busy("scheduled_numbers", "calling"), busy("scheduled_calls", "dialing"), busy("confirmation_calls", "calling")])).some(Boolean)) return true;
  const { data: camps } = await db.from("campaigns").select("id").eq("agent_id", agentId).in("status", ["running", "paused"]);
  if (!camps?.length) return false;
  const { data } = await db.from("campaign_targets").select("id").in("campaign_id", camps.map((c) => c.id)).eq("status", "calling").limit(1);
  return Boolean(data?.length);
}

/** Places the call of a row that is already "calling". "again": not now, it's waiting once more. */
export async function placeCall(db: SupabaseClient, agent: Record<string, any>, row: Record<string, any>, maxSeconds?: number, at = new Date()): Promise<"placed" | "failed" | "again"> {
  const who = row.name ? ` Their name: ${String(row.name).replace(/\s+/g, " ").slice(0, 80)}.` : "";
  try {
    const p = await speakableCall(db, agent, { phone: row.phone_e164, context: `You placed this call to the customer; they did not call you.${who}`, ...(maxSeconds ? { max_call_seconds: maxSeconds } : {}) });
    const r = row.channel === "landline" ? await engine.startLandlineCall({ agent_id: agent.id, ...p }) : await engine.startCall(agent.engine_session_id, p);
    await db.from("scheduled_numbers").update({ engine_call_id: r.call_id, dialed_at: at.toISOString(), note: null }).eq("id", row.id);
    // The call may already be over (a number that can't be called ends at once), before its id was saved here.
    const { data: over } = await db.from("calls").select("id,duration_seconds,outcome").eq("engine_call_id", r.call_id).maybeSingle();
    if (over) await applyScheduledResult(db, agent, r.call_id, Number(over.duration_seconds ?? 0) > 0, over.id);
    return "placed";
  } catch (e) {
    const msg = `${String(e)} ${String((e as { detail?: string }).detail ?? "")}`, busy = /busy|409|429|in.?call|line_not_accepting/i.test(msg);
    if (!busy && /invalid|not.?on.?whatsapp/i.test(msg)) {
      await db.from("scheduled_numbers").update({ status: "failed", locked_at: null, note: "This number can't be called." }).eq("id", row.id);
      return "failed";
    }
    console.error(JSON.stringify({ where: "scheduled call", id: row.id, error: msg.slice(0, 300) }));
    await db.from("scheduled_numbers").update({ status: "waiting", locked_at: null, note: busy ? "The line was busy." : "The call couldn't be placed.", next_attempt_at: new Date(+at + (busy ? 1 : 3) * 60_000).toISOString() }).eq("id", row.id);
    return "again";
  }
}

/** engine-webhook: the call of a scheduled number is over. */
export async function applyScheduledResult(db: SupabaseClient, agent: Record<string, any>, engineCallId: string, connected: boolean, callRowId: string | null, endReason?: string) {
  if (!engineCallId) return;
  const why = String(endReason ?? "");
  const end = connected ? { status: "answered", note: null }
    : /invalid|not.?on.?whatsapp/i.test(why) ? { status: "failed", note: "This number can't be called." }
    : { status: "no_answer", note: /busy|reject|declin/i.test(why) ? "Busy or declined." : null };
  // A call can be reported twice (ended, then completed): an answer always counts.
  const { data: row } = await db.from("scheduled_numbers").update({ ...end, locked_at: null, call_id: callRowId })
    .eq("engine_call_id", engineCallId).eq("agent_id", agent.id).in("status", connected ? ["calling", "no_answer", "failed"] : ["calling"]).select("schedule_id").maybeSingle();
  if (row?.schedule_id) await finish(db, row.schedule_id);
}

/** Closes the schedule after its last call and tells the owner how it went. */
export async function finish(db: SupabaseClient, scheduleId: string) {
  const { data: done } = await db.rpc("finish_call_schedule", { p_id: scheduleId });
  if (!done) return;
  const { data: rows } = await db.from("scheduled_numbers").select("status,agent_id,workspace_id").eq("schedule_id", scheduleId);
  const n = (s: string) => (rows ?? []).filter((r) => r.status === s).length, first = rows?.[0];
  if (!first) return;
  const parts = [`${n("answered")} answered`, n("no_answer") ? `${n("no_answer")} didn't answer` : "", n("failed") ? `${n("failed")} couldn't be called` : ""].filter(Boolean);
  await notify(db, first.workspace_id, "callback", "Scheduled calls finished", `${parts.join(", ")}.`, `/app/agents/${first.agent_id}/schedule`);
}

/** One minute of work: at most one call per agent, the one that has waited longest. */
export async function runDue(db: SupabaseClient, now = new Date()) {
  const stats = { due: 0, placed: 0, waiting: 0, late: 0 }, l = await limits(db), iso = now.toISOString();

  // No result came back for a call.
  const { data: lost } = await db.from("scheduled_numbers").update({ status: "no_answer", locked_at: null, note: "No result from the call." })
    .eq("status", "calling").lt("locked_at", new Date(+now - STALE).toISOString()).select("schedule_id");
  for (const id of new Set((lost ?? []).map((r) => r.schedule_id).filter(Boolean))) await finish(db, id);

  const { data: due } = await db.from("scheduled_numbers").select("*, schedule:call_schedules(id,timezone,told_waiting_at)").eq("status", "waiting").not("schedule_id", "is", null).lte("due_at", iso).order("due_at").limit(1000);
  const byAgent = new Map<string, Record<string, any>[]>();
  for (const r of due ?? []) byAgent.set(r.agent_id, [...(byAgent.get(r.agent_id) ?? []), r]);
  stats.due = due?.length ?? 0;

  await Promise.all([...byAgent].map(async ([agentId, rows]) => {
    try {
      const late = rows.filter((r) => tooLate(new Date(r.due_at), now, r.schedule.timezone, l));
      for (const r of late) await db.from("scheduled_numbers").update({ status: "failed", note: `Not called in time. ${r.note ?? "The calls before it took longer."}` }).eq("id", r.id).eq("status", "waiting");
      for (const id of new Set(late.map((r) => r.schedule_id))) await finish(db, id);
      stats.late += late.length;
      const inTime = rows.filter((r) => !late.includes(r));
      if (!inTime.length) return;

      const { data: agent } = await db.from("agents").select("*").eq("id", agentId).maybeSingle();
      if (!agent) return;
      // WhatsApp and the landline are checked apart: one that is down doesn't hold up the calls of the other.
      let waiting: Record<string, any>[] = [], maxSeconds: number | undefined;
      for (const ch of new Set(inTime.map((r) => r.channel as Channel))) {
        const can = await canCall(db, agent, ch), mine = inTime.filter((r) => r.channel === ch);
        if (can.why === undefined) { if (!waiting.length) { waiting = mine; maxSeconds = can.maxSeconds; } continue; }
        stats.waiting += mine.length;
        await db.from("scheduled_numbers").update({ note: can.why }).in("id", mine.slice(0, 100).map((r) => r.id)).eq("status", "waiting");
        const s = mine[0]!.schedule;
        if (!s.told_waiting_at) {
          await db.from("call_schedules").update({ told_waiting_at: iso }).eq("id", s.id);
          await notify(db, agent.workspace_id, "callback", "Scheduled calls are waiting", `${can.why} ${agent.name} can't make the calls you planned until this is fixed.`, `/app/agents/${agentId}/schedule`);
        }
      }
      if (!waiting.length) return;
      if (await onACall(db, agentId) || (await callsInLastHour(db, agentId, now)) >= l.max_per_hour) { stats.waiting += waiting.length; return; }

      for (const r of waiting) {
        if (r.next_attempt_at && new Date(r.next_attempt_at) > now) continue;
        if (await mustNotCall(db, r.workspace_id, r.phone_e164)) {
          await db.from("scheduled_numbers").update({ status: "cancelled", note: "Asked not to be called." }).eq("id", r.id).eq("status", "waiting");
          await finish(db, r.schedule_id);
          continue;
        }
        // Another run may have it already.
        const { data: mine } = await db.from("scheduled_numbers").update({ status: "calling", locked_at: iso }).eq("id", r.id).eq("status", "waiting").select("id").maybeSingle();
        if (!mine) continue;
        const res = await placeCall(db, agent, r, maxSeconds, now);
        if (res === "placed") stats.placed++;
        if (res === "failed") { await finish(db, r.schedule_id); continue; }
        break;
      }
    } catch (e) {
      console.error(JSON.stringify({ where: "schedule-dispatcher", agent: agentId, error: String(e).slice(0, 300) }));
    }
  }));
  return stats;
}

/** People who asked not to be contacted are never called. */
export async function mustNotCall(db: SupabaseClient, workspaceId: string, phone: string): Promise<boolean> {
  const [{ data: dnc }, { data: contact }] = await Promise.all([
    db.from("dnc_list").select("phone_e164").eq("workspace_id", workspaceId).eq("phone_e164", phone).maybeSingle(),
    db.from("contacts").select("do_not_contact").eq("workspace_id", workspaceId).eq("phone_e164", phone).limit(1).maybeSingle(),
  ]);
  return Boolean(dnc || contact?.do_not_contact);
}
