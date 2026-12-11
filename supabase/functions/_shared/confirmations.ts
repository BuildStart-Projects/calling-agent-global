// Confirmation calls (migration 20261210000026). The agent calls customers to confirm bookings (automatically the day
// before, in the daytime) and orders (before they're sent), or on demand from the Bookings / Orders pages.
// confirmation-dispatcher places the calls; the agent records the outcome with record_confirmation; engine-webhook
// applies the call result (no answer → retry). A booking/order is only changed when the customer says so.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { RuntimeCtx } from "./runtime-tools.ts";
import { alertOwner, notify } from "./runtime-tools.ts";
import { partsIn, resolveCallbackTime, speakable, validTz, zonedTime } from "./callbacks.ts";
import { agentProfile, platformSetting } from "./campaigns.ts";
import { aiGenerate, MODELS } from "./llm.ts";
import { spokenStyleNotes } from "./spoken-style.ts";

export type ConfirmSettings = {
  auto_start: string; auto_end: string;   // day-before window for automatic booking confirmations (business time)
  gap_seconds: number;                    // minimum gap between automated outbound dials on one agent
  daily_cap: number;                      // confirmation calls per agent per 24h
  max_attempts: number;                   // unanswered tries before "No answer"
  retry_minutes: number;
  min_age_minutes: number;                // don't call about a booking made minutes ago
  max_call_seconds: number;
};
export const CONFIRM_DEFAULTS: ConfirmSettings = {
  auto_start: "09:00", auto_end: "18:00", gap_seconds: 45, daily_cap: 120, max_attempts: 3, retry_minutes: 30, min_age_minutes: 60, max_call_seconds: 300,
};
export const confirmSettings = (db: SupabaseClient) => platformSetting(db, "confirmation_calls", CONFIRM_DEFAULTS);

export const OPEN = ["queued", "calling"] as const;
export type ConfirmRow = Record<string, any>;

// ───────────────────────────── Time windows ─────────────────────────────
const hhmm = (p: { h: number; mi: number }) => `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
const atLocal = (p: { y: number; m: number; d: number }, time: string, tz: string) => {
  const [h, mi] = time.split(":").map(Number);
  return zonedTime(p.y, p.m, p.d, h!, mi!, tz);
};

/** Calling hours: the day-before window for automatic calls; otherwise outside the platform quiet hours. */
export function callingWindow(trigger: string, s: ConfirmSettings, quiet: { quiet_start: string; quiet_end: string }): [string, string] {
  return trigger === "auto" ? [s.auto_start, s.auto_end] : [quiet.quiet_end, quiet.quiet_start];
}

export function inWindow(now: Date, tz: string, [start, end]: [string, string]): boolean {
  const t = hhmm(partsIn(now, tz));
  return start <= end ? t >= start && t < end : t >= start || t < end;
}

/** The next time the window opens (today if it hasn't opened yet, else tomorrow). */
export function nextWindowStart(now: Date, tz: string, [start]: [string, string]): Date {
  const p = partsIn(now, tz);
  const today = atLocal(p, start, tz);
  if (today > now) return today;
  return atLocal(partsIn(new Date(+today + 26 * 3600_000), tz), start, tz);
}

/** Automatic booking confirmation: the day before the booking, inside the day window, at least an hour after it was made.
 *  Returns the dial window when "now" is inside it, else null. */
export function autoConfirmWindow(b: { starts_at: string; created_at: string }, now: Date, tz: string, s: ConfirmSettings): { notBefore: Date; notAfter: Date } | null {
  const start = new Date(b.starts_at);
  const day = partsIn(start, tz);
  const dayBefore = partsIn(new Date(+atLocal(day, "12:00", tz) - 24 * 3600_000), tz);
  const open = atLocal(dayBefore, s.auto_start, tz);
  const close = atLocal(dayBefore, s.auto_end, tz);
  const earliest = new Date(Math.max(+open, +new Date(b.created_at) + s.min_age_minutes * 60_000, +now));
  if (now < open || now >= close || earliest >= close || +start - +now < 2 * 3600_000) return null;
  return { notBefore: earliest, notAfter: close };
}

// ───────────────────────────── Queue ─────────────────────────────
/** Updates the confirmation row and the booking/order's display status together. */
export async function setConfirmStatus(db: SupabaseClient, row: ConfirmRow, patch: Record<string, unknown>) {
  const now = new Date().toISOString();
  await db.from("confirmation_calls").update({ ...patch, updated_at: now }).eq("id", row.id);
  if (typeof patch.status === "string") {
    const table = row.kind === "booking" ? "bookings" : "orders";
    await db.from(table).update({ confirm_call_status: patch.status }).eq("id", row.booking_id ?? row.order_id);
  }
}

type EnqueueResult = { ok: true; id: string; existing?: boolean } | { ok: false; reason: string };

/** Queues a confirmation call for a booking. */
export async function enqueueBooking(db: SupabaseClient, b: Record<string, any>, trigger: "auto" | "manual" | "bulk", opts: { userId?: string | null; notBefore?: Date; notAfter?: Date } = {}): Promise<EnqueueResult> {
  if (b.is_test) return { ok: false, reason: "test_booking" };
  if (!["pending", "confirmed"].includes(b.status)) return { ok: false, reason: "not_active" };
  if (b.customer_confirmed_at) return { ok: false, reason: "already_confirmed" };
  if (+new Date(b.starts_at) - Date.now() < 90 * 60_000) return { ok: false, reason: "too_soon" };
  const phone = await phoneFor(db, b);
  if (!phone) return { ok: false, reason: "no_phone" };
  return insertRow(db, {
    workspace_id: b.workspace_id, agent_id: b.agent_id, kind: "booking", booking_id: b.id, contact_id: b.contact_id ?? null, phone_e164: phone,
    trigger, priority_at: b.starts_at, not_before: (opts.notBefore ?? new Date()).toISOString(),
    not_after: (opts.notAfter ?? new Date(+new Date(b.starts_at) - 60 * 60_000)).toISOString(), created_by: opts.userId ?? null,
  }, "booking_id", b.id);
}

/** Queues a confirmation call for a new order. */
export async function enqueueOrder(db: SupabaseClient, o: Record<string, any>, trigger: "manual" | "bulk", opts: { userId?: string | null } = {}): Promise<EnqueueResult> {
  if (o.is_test) return { ok: false, reason: "test_order" };
  if (o.status !== "new") return { ok: false, reason: "not_new" };
  const phone = await phoneFor(db, o);
  if (!phone) return { ok: false, reason: "no_phone" };
  return insertRow(db, {
    workspace_id: o.workspace_id, agent_id: o.agent_id, kind: "order", order_id: o.id, contact_id: o.contact_id ?? null, phone_e164: phone,
    trigger, priority_at: o.created_at, not_before: new Date().toISOString(), not_after: new Date(Date.now() + 2 * 86_400_000).toISOString(), created_by: opts.userId ?? null,
  }, "order_id", o.id);
}

async function insertRow(db: SupabaseClient, row: Record<string, unknown>, key: "booking_id" | "order_id", id: string): Promise<EnqueueResult> {
  const { data: open } = await db.from("confirmation_calls").select("id").eq(key, id).in("status", OPEN as unknown as string[]).maybeSingle();
  if (open) return { ok: true, id: open.id, existing: true };
  const { data, error } = await db.from("confirmation_calls").insert({ ...row, status: "queued" }).select("id").single();
  if (error || !data) {
    // Lost a race with another enqueue: the unique index keeps one open row.
    const { data: again } = await db.from("confirmation_calls").select("id").eq(key, id).in("status", OPEN as unknown as string[]).maybeSingle();
    return again ? { ok: true, id: again.id, existing: true } : { ok: false, reason: "insert_failed" };
  }
  await db.from(key === "booking_id" ? "bookings" : "orders").update({ confirm_call_status: "queued" }).eq("id", id);
  return { ok: true, id: data.id };
}

async function phoneFor(db: SupabaseClient, item: Record<string, any>): Promise<string | null> {
  const norm = (p: unknown) => {
    const d = String(p ?? "").replace(/\D/g, "");
    return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
  };
  const direct = norm(item.customer_phone);
  if (direct) return direct;
  if (!item.contact_id) return null;
  const { data } = await db.from("contacts").select("phone_e164").eq("id", item.contact_id).maybeSingle();
  return norm(data?.phone_e164);
}

/** The booking/order as it is now; null when it no longer needs confirming. */
export async function loadItem(db: SupabaseClient, row: ConfirmRow): Promise<Record<string, any> | null> {
  if (row.kind === "booking") {
    const { data: b } = await db.from("bookings").select("*").eq("id", row.booking_id).maybeSingle();
    if (!b || !["pending", "confirmed"].includes(b.status) || b.customer_confirmed_at || +new Date(b.starts_at) - Date.now() < 60 * 60_000) return null;
    return b;
  }
  const { data: o } = await db.from("orders").select("*").eq("id", row.order_id).maybeSingle();
  return o && o.status === "new" ? o : null;
}

// ───────────────────────────── What the agent says ─────────────────────────────
const money = (minor: number, cur: string) => `${(Number(minor) / 100).toFixed(Number(minor) % 100 ? 2 : 0)} ${cur}`;

/** Everything the agent needs on the call, plus how to finish it. */
export function confirmationContext(row: ConfirmRow, item: Record<string, any>, p: { business: string; tz: string; price?: string | null }): string {
  const name = item.customer_name || "the customer";
  const lines: string[] = [];
  if (row.kind === "booking") {
    const mins = Math.round((+new Date(item.ends_at) - +new Date(item.starts_at)) / 60_000);
    lines.push(
      `CONFIRMATION CALL: you are calling ${name} from ${p.business} to confirm their booking. You already said the opening line.`,
      `Booking ${item.ref}: ${item.service_name ?? "appointment"}${mins > 0 ? ` (${mins} min)` : ""}${p.price ? `, price ${p.price}` : ""}.`,
      `When: ${speakable(new Date(item.starts_at), p.tz)} (${p.tz}). Exact start: ${new Date(item.starts_at).toISOString()}.`,
      `Customer: ${name}${item.customer_phone ? `, ${item.customer_phone}` : ""}.${item.address ? ` Address: ${item.address}.` : ""}${item.notes ? ` Notes: ${item.notes}.` : ""}`,
      "Steps:",
      "1. Read the service, day and time back in one sentence and ask if they can still make it.",
      "2. They confirm: call record_confirmation with result \"confirmed\", thank them, say goodbye and end the call.",
      "3. They want to cancel: check they're sure, then record_confirmation result \"cancelled\" with a short reason. Tell them it's cancelled and end the call.",
      "4. They want another time: use check_availability, agree one of those times, then record_confirmation result \"rescheduled\" with new_start_iso. Confirm the new time and end the call.",
    );
  } else {
    const items = (item.items ?? []) as Array<{ name: string; qty: number; options?: Record<string, string> }>;
    lines.push(
      `CONFIRMATION CALL: you are calling ${name} from ${p.business} to confirm their order before it's sent. You already said the opening line.`,
      `Order ${item.ref}: ${items.map((i) => `${i.qty} x ${i.name}${i.options && Object.keys(i.options).length ? ` (${Object.values(i.options).join(", ")})` : ""}`).join("; ")}.`,
      `Total ${money(item.total_minor, item.currency)}${item.delivery_fee_minor ? ` including delivery ${money(item.delivery_fee_minor, item.currency)}` : ""}. ` +
        `${item.fulfillment === "delivery" ? `Delivery to: ${item.address ?? "address not given"}.` : "Pickup."}${item.payment_method ? ` Payment: ${item.payment_method}.` : ""}${item.notes ? ` Notes: ${item.notes}.` : ""}`,
      `Customer: ${name}${item.customer_phone ? `, ${item.customer_phone}` : ""}.`,
      "Steps:",
      "1. Read the items, total and delivery/pickup back briefly and ask them to confirm the order.",
      "2. They confirm: call record_confirmation with result \"confirmed\", thank them, say goodbye and end the call.",
      "3. They want to cancel: check they're sure, then record_confirmation result \"cancelled\" with a short reason. Tell them it's cancelled and end the call.",
      "4. They want to change something: record_confirmation result \"changes_requested\" with the changes in the note. Tell them the team will update the order and contact them. Don't place a new order.",
    );
  }
  lines.push(
    "5. Wrong person or number: apologise, record_confirmation result \"wrong_number\", end the call.",
    "6. Busy now: ask when to call back, then record_confirmation result \"call_later\" with call_back_iso (or without it if they give no time). Tell them the time from the result and end the call.",
    "Call record_confirmation exactly once. Never confirm or cancel without the customer clearly saying so. Keep the call short and friendly.",
  );
  return lines.join("\n");
}

/** The opening line, spoken word for word by the engine, in the agent's language. */
export async function confirmationGreeting(row: ConfirmRow, item: Record<string, any>, p: { business: string; tz: string; language: string }): Promise<string> {
  const first = String(item.customer_name ?? "").trim().split(/\s+/)[0] ?? "";
  const hello = first ? `Hello ${first}` : "Hello";
  const english = row.kind === "booking"
    ? `${hello}, this is ${p.business}. I'm calling to confirm your ${item.service_name ? `${item.service_name} ` : ""}appointment ${speakable(new Date(item.starts_at), p.tz)}. Do you have a moment?`
    : `${hello}, this is ${p.business}. I'm calling to confirm your order before we send it. Do you have a moment?`;
  if (!p.language || /^en\b/i.test(p.language)) return english;
  try {
    const res = await aiGenerate({
      model: MODELS.light, maxTokens: 200, temperature: 0.2, timeoutMs: 8000,
      messages: [
        { role: "system", content: `Translate the phone call opening line into the language with code ${p.language}. Natural, polite, spoken style. Keep names, the business name, dates and times correct. Reply with the translation only.\n${spokenStyleNotes(p.language, p.language, 2)}` },
        { role: "user", content: english },
      ],
    });
    const t = res.text.trim().replace(/^["'“]+|["'”]+$/g, "");
    return t && t.length < 400 ? t : english;
  } catch {
    return english;
  }
}

/** Profile values the dispatcher needs once per agent. */
export async function confirmProfile(db: SupabaseClient, agent: Record<string, any>) {
  const p = await agentProfile(db, agent);
  return { business: p.name, tz: validTz(p.tz), language: p.language };
}

// ───────────────────────────── The agent's tool ─────────────────────────────
const RESULTS = ["confirmed", "cancelled", "rescheduled", "changes_requested", "wrong_number", "call_later"] as const;

/** record_confirmation: applies the customer's answer to the booking/order of this confirmation call. */
export async function recordConfirmation(args: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  if (ctx.sandbox || ctx.channel !== "call" || !ctx.callId) return { ok: false, error: "Only on confirmation calls." };
  const { data: row } = await ctx.db.from("confirmation_calls").select("*").eq("last_engine_call_id", ctx.callId).eq("agent_id", ctx.agent.id).maybeSingle();
  if (!row) return { ok: false, error: "This isn't a confirmation call." };
  const result = RESULTS.includes(args.result) ? args.result as typeof RESULTS[number] : null;
  if (!result) return { ok: false, error: `result must be one of ${RESULTS.join(", ")}` };
  const note = typeof args.note === "string" ? args.note.replace(/\s+/g, " ").trim().slice(0, 500) : null;
  const now = new Date().toISOString();
  const table = row.kind === "booking" ? "bookings" : "orders";
  const itemId = row.booking_id ?? row.order_id;
  const { data: item } = await ctx.db.from(table).select("*").eq("id", itemId).maybeSingle();
  if (!item) return { ok: false, error: "The booking or order no longer exists." };
  const who = item.customer_name ?? row.phone_e164;

  switch (result) {
    case "confirmed": {
      await ctx.db.from(table).update({ customer_confirmed_at: now, ...(row.kind === "booking" ? (item.status === "pending" ? { status: "confirmed" } : {}) : { status: "confirmed" }) }).eq("id", itemId);
      await setConfirmStatus(ctx.db, row, { status: "confirmed", result_note: note });
      return { ok: true, say: "Thank them and say goodbye." };
    }
    case "cancelled": {
      const cancellable = row.kind === "booking" ? ["pending", "confirmed"].includes(item.status) : ["new", "confirmed"].includes(item.status);
      if (cancellable) await ctx.db.from(table).update({ status: "cancelled" }).eq("id", itemId);
      await setConfirmStatus(ctx.db, row, { status: "cancelled", result_note: note });
      await notify(ctx.db, row.workspace_id, row.kind, `${row.kind === "booking" ? "Booking" : "Order"} ${item.ref} cancelled`, `${who} cancelled on the confirmation call.${note ? ` ${note}` : ""}`, row.kind === "booking" ? "/app/bookings" : "/app/orders");
      return { ok: true, say: "Tell them it's cancelled and say goodbye." };
    }
    case "rescheduled": {
      if (row.kind !== "booking") return { ok: false, error: "Only bookings can be rescheduled. For orders use changes_requested." };
      const iso = typeof args.new_start_iso === "string" ? new Date(args.new_start_iso) : null;
      if (!iso || isNaN(+iso)) return { ok: false, error: "new_start_iso must be a time returned by check_availability." };
      const { data: r } = await ctx.db.rpc("reschedule_booking", { p_booking: itemId, p_start: iso.toISOString() });
      if (!r?.ok) return { ok: false, reason: "slot_taken", error: "That time is no longer free. Use check_availability and offer another time." };
      await ctx.db.from("bookings").update({ customer_confirmed_at: now, ...(item.status === "pending" ? { status: "confirmed" } : {}) }).eq("id", itemId);
      await setConfirmStatus(ctx.db, row, { status: "rescheduled", result_note: note ?? `Moved to ${iso.toISOString()}` });
      await notify(ctx.db, row.workspace_id, "booking", `Booking ${item.ref} moved`, `${who} moved it on the confirmation call.`, "/app/bookings");
      return { ok: true, new_time: speakable(iso, await tzFor(ctx)), say: "Confirm the new time and say goodbye." };
    }
    case "changes_requested": {
      await setConfirmStatus(ctx.db, row, { status: "changes_requested", result_note: note });
      const text = `*Customer asked for changes*\n${row.kind === "booking" ? "Booking" : "Order"} ${item.ref} · ${who} (${row.phone_e164})\nChanges: ${note ?? "see the call"}\nPlease update it and contact them.\n— BuildStart`;
      await alertOwner(ctx.db, row.workspace_id, ctx.agent, text);
      await notify(ctx.db, row.workspace_id, row.kind, `${item.ref}: changes requested`, `${who}: ${note ?? "see the call"}`, row.kind === "booking" ? "/app/bookings" : "/app/orders");
      return { ok: true, say: "Tell them the team will update it and contact them, then say goodbye." };
    }
    case "wrong_number": {
      await setConfirmStatus(ctx.db, row, { status: "wrong_number", result_note: note });
      await notify(ctx.db, row.workspace_id, row.kind, `${item.ref}: wrong number`, `The confirmation call reached the wrong person (${row.phone_e164}).`, row.kind === "booking" ? "/app/bookings" : "/app/orders");
      return { ok: true, say: "Apologise and end the call." };
    }
    case "call_later": {
      const tz = await tzFor(ctx);
      let { due } = resolveCallbackTime(args.call_back_iso, new Date(), tz);
      const latest = row.kind === "booking" ? new Date(+new Date(item.starts_at) - 90 * 60_000) : null;
      if (latest && due > latest) due = latest;
      if (latest && due <= new Date()) {
        await setConfirmStatus(ctx.db, row, { status: "unclear", result_note: "Asked to be called later, but there's no time left before the booking." });
        return { ok: true, say: "Thank them; say we'll see them at the booked time unless they tell us otherwise. Say goodbye." };
      }
      await setConfirmStatus(ctx.db, row, { status: "queued", locked_at: null, not_before: due.toISOString(), next_attempt_at: null, not_after: row.not_after && new Date(row.not_after) < due ? due.toISOString() : row.not_after, result_note: note });
      return { ok: true, call_back: speakable(due, tz), say: `Tell them we'll call back ${speakable(due, tz)} and say goodbye.` };
    }
  }
}

async function tzFor(ctx: RuntimeCtx): Promise<string> {
  const { data } = await ctx.db.from("booking_settings").select("timezone").eq("agent_id", ctx.agent.id).maybeSingle();
  if (data?.timezone && data.timezone !== "UTC") return validTz(data.timezone);
  const { data: ws } = await ctx.db.from("workspaces").select("timezone").eq("id", ctx.workspaceId).maybeSingle();
  return validTz(ws?.timezone);
}

// ───────────────────────────── Call results ─────────────────────────────
/** engine-webhook: the call a confirmation placed has finished. */
export async function applyConfirmationResult(db: SupabaseClient, agent: Record<string, any>, engineCallId: string, connected: boolean, callRowId: string | null, endReason?: string) {
  const { data: row } = await db.from("confirmation_calls").select("*").eq("last_engine_call_id", engineCallId).eq("agent_id", agent.id).maybeSingle();
  if (!row) return;
  if (callRowId) await db.from("calls").update({ confirmation_call_id: row.id }).eq("id", callRowId);
  if (connected) await db.from("confirmation_calls").update({ result_call_id: callRowId }).eq("id", row.id);
  if (row.status !== "calling") return; // the agent already recorded the outcome (or asked us to call later)
  if (connected) {
    await setConfirmStatus(db, row, { status: "unclear", locked_at: null, result_note: "The customer answered, but no answer to the confirmation was recorded. Check the call." });
    return;
  }
  const s = await confirmSettings(db);
  const reason = String(endReason ?? "no answer").replace(/_/g, " ");
  if (/invalid|not.?on.?whatsapp/i.test(reason)) { await setConfirmStatus(db, row, { status: "failed", locked_at: null, last_error: `The number can't be called (${reason}).` }); return; }
  const next = new Date(Date.now() + s.retry_minutes * 60_000);
  if (row.attempts < s.max_attempts && (!row.not_after || next < new Date(row.not_after))) {
    await setConfirmStatus(db, row, { status: "queued", locked_at: null, next_attempt_at: next.toISOString(), last_error: `Try ${row.attempts}: ${reason}` });
    return;
  }
  await setConfirmStatus(db, row, { status: "no_answer", locked_at: null, last_error: `No answer after ${row.attempts} tries (${reason}).` });
}
