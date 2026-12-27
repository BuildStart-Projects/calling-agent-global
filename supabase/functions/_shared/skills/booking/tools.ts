// Booking tools. Free times always come from the database (never from the model).
import { fromCtx, linkResult } from "../../links.ts";
import type { RuntimeCtx } from "../../runtime-tools.ts";
import type { SkillTool } from "../types.ts";
import { notify } from "../../notify.ts";
import { obj, sourceOf } from "../tool-utils.ts";

async function agentTz(ctx: RuntimeCtx): Promise<string> {
  const { data } = await ctx.db.from("booking_settings").select("timezone").eq("agent_id", ctx.agent.id).maybeSingle();
  if (data?.timezone) return data.timezone;
  const { data: ws } = await ctx.db.from("workspaces").select("timezone").eq("id", ctx.workspaceId).single();
  return ws?.timezone ?? "UTC";
}
const label = (iso: string, tz: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(iso));
const hourIn = (iso: string, tz: string) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(iso)));
/** Accepts exact ISO with offset, or a local wall time ("2026-11-29T12:00") interpreted in the agent's timezone. */
function toUtcIso(input: string, tz: string): string | null {
  if (!input) return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(input)) { const t = Date.parse(input); return Number.isFinite(t) ? new Date(t).toISOString() : null; }
  const m = input.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(asUtc)).map((x) => [x.type, x.value]));
  const tzAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(asUtc - (tzAsUtc - asUtc)).toISOString();
}

async function serviceByRef(ctx: RuntimeCtx, ref?: string) {
  if (!ref) return null;
  const { data } = await ctx.db.from("catalog_items").select("id,name,ref,duration_minutes,bookable").eq("agent_id", ctx.agent.id).eq("ref", ref).eq("active", true).maybeSingle();
  return data;
}

const notBookable = (name: string) => ({ ok: false, error: `${name} can't be booked. Offer something that can be, or that the team will contact them.` });

async function slots(ctx: RuntimeCtx, serviceId: string | null, from: string, to: string) {
  const { data, error } = await ctx.db.rpc("get_available_slots", { p_agent: ctx.agent.id, p_service: serviceId, p_from: from, p_to: to });
  if (error) throw error;
  return (data ?? []) as Array<{ start_at: string; end_at: string }>;
}

/** Spread picks across the list so options aren't all back-to-back. */
function spread<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const step = arr.length / n;
  return Array.from({ length: n }, (_, i) => arr[Math.floor(i * step)]!);
}

async function checkAvailability(a: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  const tz = await agentTz(ctx);
  const svc = await serviceByRef(ctx, a.service_ref);
  if (a.service_ref && !svc) return { ok: false, error: "unknown service_ref" };
  if (svc && !svc.bookable) return notBookable(svc.name);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(a.date_from ?? "") ? a.date_from : new Date().toISOString().slice(0, 10);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(a.date_to ?? "") ? a.date_to : from;
  let list = await slots(ctx, svc?.id ?? null, from, to);
  const part = a.part_of_day ?? "any";
  if (part !== "any") list = list.filter((s) => { const h = hourIn(s.start_at, tz); return part === "morning" ? h < 12 : part === "afternoon" ? h >= 12 && h < 17 : h >= 17; });
  if (!list.length) {
    const next = await slots(ctx, svc?.id ?? null, to, new Date(Date.parse(to) + 14 * 86_400_000).toISOString().slice(0, 10));
    return { ok: true, slots: [], next_available: next[0] ? { start_iso: next[0].start_at, label: label(next[0].start_at, tz) } : null, timezone: tz };
  }
  return { ok: true, service: svc?.name ?? null, slots: spread(list, 6).map((s) => ({ start_iso: s.start_at, label: label(s.start_at, tz) })), timezone: tz };
}

async function createBooking(a: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  const tz = await agentTz(ctx);
  const svc = await serviceByRef(ctx, a.service_ref);
  if (svc && !svc.bookable) return notBookable(svc.name);
  const start = toUtcIso(String(a.start_iso ?? ""), tz);
  if (!start) return { ok: false, error: "start_iso must be one of the start_iso values from check_availability" };
  const { data, error } = await ctx.db.rpc("book_slot", {
    p_agent: ctx.agent.id, p_service: svc?.id ?? null, p_start: start, p_contact: ctx.contact?.id ?? null,
    p_name: a.customer_name ?? ctx.contact?.name ?? null, p_phone: ctx.contact?.phone_e164 ?? null, p_notes: a.notes ?? null,
    p_address: a.address ?? null, p_source: sourceOf(ctx), p_is_test: Boolean(ctx.sandbox),
  });
  if (error) return { ok: false, error: "could not book" };
  if (!data.ok) {
    const day = start.slice(0, 10);
    const alt = (await slots(ctx, svc?.id ?? null, day, new Date(Date.parse(day) + 3 * 86_400_000).toISOString().slice(0, 10))).slice(0, 3);
    return { ok: false, reason: "slot_taken", alternatives: alt.map((s) => ({ start_iso: s.start_at, label: label(s.start_at, tz) })) };
  }
  await linkResult(fromCtx(ctx), "bookings", data.booking_id);
  if (!ctx.sandbox) await notify(ctx.db, ctx.workspaceId, "booking", `New booking ${data.ref}`, `${a.customer_name ?? "A customer"} · ${svc?.name ?? "Appointment"} · ${label(data.starts_at, tz)}`, "/app/bookings");
  return { ok: true, booking_ref: data.ref, status: data.status, label: label(data.starts_at, tz), service: svc?.name ?? null };
}

async function findMyBookings(_a: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  const tz = await agentTz(ctx);
  if (!ctx.contact) return { ok: true, bookings: [] };
  const { data } = await ctx.db.from("bookings").select("ref,service_name,starts_at,status").eq("agent_id", ctx.agent.id).eq("contact_id", ctx.contact.id).gte("starts_at", new Date().toISOString()).in("status", ["pending", "confirmed"]).order("starts_at");
  return { ok: true, bookings: (data ?? []).map((b) => ({ booking_ref: b.ref, service: b.service_name, label: label(b.starts_at, tz), status: b.status })) };
}

/** Cancel or move one of this customer's own bookings. */
async function changeBooking(name: "cancel_booking" | "reschedule_booking", a: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  const tz = await agentTz(ctx);
  if (!ctx.contact) return { ok: false, error: "unknown customer" };
  const { data: b } = await ctx.db.from("bookings").select("id,ref").eq("agent_id", ctx.agent.id).eq("contact_id", ctx.contact.id).eq("ref", String(a.booking_ref ?? "").toUpperCase()).in("status", ["pending", "confirmed"]).maybeSingle();
  if (!b) return { ok: false, error: "booking not found for this customer" };
  if (name === "cancel_booking") {
    await ctx.db.from("bookings").update({ status: "cancelled" }).eq("id", b.id);
    if (!ctx.sandbox) await notify(ctx.db, ctx.workspaceId, "booking", `Booking ${b.ref} cancelled`, `Cancelled by the customer via ${ctx.channel}.`, "/app/bookings");
    return { ok: true, booking_ref: b.ref, status: "cancelled" };
  }
  const newStart = toUtcIso(String(a.new_start_iso ?? ""), tz);
  if (!newStart) return { ok: false, error: "new_start_iso must come from check_availability" };
  const { data } = await ctx.db.rpc("reschedule_booking", { p_booking: b.id, p_start: newStart });
  if (!data?.ok) return { ok: false, reason: "slot_taken" };
  return { ok: true, booking_ref: b.ref, label: label(newStart, tz) };
}

export const BOOKING_TOOLS: SkillTool[] = [
  {
    decl: { name: "check_availability", description: "Find available appointment times. Only offer times returned by this tool.",
      parameters: obj({ service_ref: { type: "string", description: "Service ref like s1" }, date_from: { type: "string", description: "YYYY-MM-DD" }, date_to: { type: "string", description: "YYYY-MM-DD (optional)" }, part_of_day: { type: "string", enum: ["morning", "afternoon", "evening", "any"] } }, ["date_from"]) },
    run: checkAvailability,
  },
  {
    decl: { name: "create_booking", description: "Book a time returned by check_availability after the customer confirmed.",
      parameters: obj({ service_ref: { type: "string" }, start_iso: { type: "string", description: "Exact start_iso from check_availability" }, customer_name: { type: "string" }, notes: { type: "string" }, address: { type: "string" } }, ["start_iso", "customer_name"]) },
    run: createBooking,
  },
  {
    decl: { name: "find_my_bookings", description: "List this customer's upcoming bookings.", parameters: obj({}) },
    run: findMyBookings,
  },
  {
    decl: { name: "cancel_booking", description: "Cancel one of this customer's bookings.", parameters: obj({ booking_ref: { type: "string", description: "Like B-1042" } }, ["booking_ref"]) },
    run: (a, ctx) => changeBooking("cancel_booking", a, ctx),
  },
  {
    decl: { name: "reschedule_booking", description: "Move one of this customer's bookings to a time returned by check_availability.",
      parameters: obj({ booking_ref: { type: "string" }, new_start_iso: { type: "string" } }, ["booking_ref", "new_start_iso"]) },
    run: (a, ctx) => changeBooking("reschedule_booking", a, ctx),
  },
];
