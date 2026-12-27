// Scheduled callbacks (migration 20261210000025). A caller asks to be called later: the agent agrees a time with
// schedule_callback (or record_campaign_outcome "callback_requested"); with no time given we call that night in the
// owner's time zone. callback-dispatcher places the call; engine-webhook applies the result.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Night window used when the customer gives no time (owner's local time). Ends before the 21:00 quiet hours. */
export const NIGHT = { start: 19 * 60, target: 20 * 60, last: 20 * 60 + 30 };
export const MAX_RING_ATTEMPTS = 3;          // no answer / busy, then the owner is alerted
export const RETRY_MINUTES = 10;             // between unanswered attempts
export const UNAVAILABLE_GIVE_UP_MINUTES = 60; // agent/line offline this long after the due time → alert the owner

export type Parts = { y: number; m: number; d: number; h: number; mi: number };

export function partsIn(date: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
}

/** The UTC instant of a wall-clock time in a time zone. */
export function zonedTime(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  const want = Date.UTC(y, m - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 2; i++) {
    const p = partsIn(new Date(t), tz);
    t += want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  return new Date(t);
}

export function validTz(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return "UTC"; }
}

/** Tonight in the owner's time zone: 8:00 PM; if it's already evening, ~30 min from now; after 8:30 PM, tomorrow 8:00 PM. */
export function defaultNight(now: Date, tz: string): Date {
  const p = partsIn(now, tz);
  const mins = p.h * 60 + p.mi;
  if (mins < NIGHT.start) return zonedTime(p.y, p.m, p.d, 20, 0, tz);
  if (mins < NIGHT.last) {
    const t = new Date(now.getTime() + 30 * 60_000);
    t.setUTCSeconds(0, 0);
    t.setUTCMinutes(Math.ceil(t.getUTCMinutes() / 5) * 5);
    return t;
  }
  const tomorrow = partsIn(new Date(now.getTime() + 24 * 3600_000), tz);
  return zonedTime(tomorrow.y, tomorrow.m, tomorrow.d, 20, 0, tz);
}

/** The callback time: the customer's time if it's sensible, otherwise tonight. */
export function resolveCallbackTime(whenIso: unknown, now: Date, tz: string): { due: Date; source: "customer" | "default_night" } {
  const t = typeof whenIso === "string" && whenIso.trim() ? new Date(whenIso.trim()) : null;
  if (t && !isNaN(+t)) {
    const ahead = +t - +now;
    if (ahead >= 60_000 && ahead <= 60 * 86_400_000) return { due: t, source: "customer" };
    // A time that's just passed ("call me in 2 minutes" rounded down): call shortly.
    if (ahead > -15 * 60_000 && ahead < 60_000) return { due: new Date(+now + 3 * 60_000), source: "customer" };
  }
  return { due: defaultNight(now, tz), source: "default_night" };
}

/** "Tuesday 10 December at 8:00 PM" in the given time zone. */
export function speakable(d: Date, tz: string, now = new Date()): string {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
  const sameDay = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d) === new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  return sameDay ? `today at ${time}` : `${day} at ${time}`;
}

/** The agent's own time zone when the owner gave one (the same one that is in its instructions), else the account's. */
export async function ownerTimezone(db: SupabaseClient, workspaceId: string, agentId?: string): Promise<string> {
  const own = agentId ? (await db.from("agent_blueprints").select("data").eq("agent_id", agentId).maybeSingle()).data?.data?.business?.timezone : null;
  if (own) return validTz(own as string);
  const { data } = await db.from("workspaces").select("timezone").eq("id", workspaceId).maybeSingle();
  return validTz(data?.timezone as string | null);
}

export type ScheduleInput = {
  db: SupabaseClient;
  agent: Record<string, any>;
  workspaceId: string;
  contact: { id: string; phone_e164: string | null } | null;
  channel: "whatsapp" | "landline";
  whenIso?: unknown;
  requestedText?: unknown;
  note?: unknown;
  originCallId?: string | null;
  campaignTargetId?: string | null;
};

/** Creates (or moves) the waiting callback for this agent + number. */
export async function scheduleCallback(p: ScheduleInput): Promise<Record<string, unknown>> {
  const phone = p.contact?.phone_e164;
  if (!phone) return { ok: false, error: "The caller's number is unknown, so a callback can't be scheduled. Ask them to call back instead." };
  const tz = await ownerTimezone(p.db, p.workspaceId, p.agent.id);
  const now = new Date();
  const { due, source } = resolveCallbackTime(p.whenIso, now, tz);
  const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) || null : null);
  const row = {
    workspace_id: p.workspaceId, agent_id: p.agent.id, contact_id: p.contact?.id ?? null, phone_e164: phone, channel: p.channel,
    due_at: due.toISOString(), time_source: source, requested_text: clip(p.requestedText, 200), note: clip(p.note, 500),
    origin_call_id: p.originCallId ?? null, campaign_target_id: p.campaignTargetId ?? null,
    status: "scheduled", attempts: 0, next_attempt_at: null, locked_at: null, last_error: null, updated_at: now.toISOString(),
  };
  const { data: open } = await p.db.from("scheduled_calls").select("id").eq("agent_id", p.agent.id).eq("phone_e164", phone).eq("status", "scheduled").maybeSingle();
  const { data: saved, error } = open
    ? await p.db.from("scheduled_calls").update(row).eq("id", open.id).select("id").single()
    : await p.db.from("scheduled_calls").insert(row).select("id").single();
  if (error || !saved) {
    console.error(JSON.stringify({ where: "scheduleCallback", error: error?.message }));
    return { ok: false, error: "Couldn't save the callback. Apologise and say the team will call them back." };
  }
  const when = speakable(due, tz, now);
  return {
    ok: true, scheduled_call_id: saved.id, scheduled_for: when, timezone: tz, time_source: source,
    say: source === "customer"
      ? `Confirm to the customer that we will call them back ${when}.`
      : `The customer gave no time, so we will call them back ${when}. Tell them this time, then end the call politely.`,
  };
}
