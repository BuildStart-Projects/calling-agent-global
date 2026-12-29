// Every change to what an agent knows goes through here, whether it comes from a form, the setup chat or a file: the
// same checks, the same history entry, and the same undo. A value the owner set by hand is locked: the chat can only
// change it after the owner confirms, and files and suggestions never change it.
import { z, type ZodTypeAny } from "npm:zod@3.25.76";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";
import { DiscountSchema, discountCondition, type Discount } from "./discounts.ts";
import { skillByKey } from "./skills/registry.ts";

export type Target = "field" | "item" | "faq" | "booking_hours" | "day_off" | "booking_rules" | "handoff_phone" | "channel" | "skill_setting";
/** value null = remove. `key` is empty for a new item or question. */
export type ChangeInput = { target: Target; key?: string | null; value: unknown; /** With sales.next_step: how it works was given too, so what is saved about that stays. */ with_how?: boolean };
export type Change = { target: string; key: string; label: string; text: string; before: unknown; after: unknown; meta?: unknown };
export type LockedChange = { input: ChangeInput; label: string; text: string };
export type Source = "user" | "ai" | "document";

const bad = (message: string) => new HttpError(400, "bad_value", message);
const clean = (max: number) => z.string().transform((s) => s.trim()).pipe(z.string().max(max, `Keep this under ${max} characters.`));
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ───────────────────────────── What can be changed ─────────────────────────────
export const PAYMENT_METHODS = ["cash", "card", "bank_transfer", "online_link", "mobile_wallet", "cash_on_delivery"] as const;
export const NEXT_STEPS = ["pay", "order", "register", "visit", "demo", "callback", "whatsapp_details"] as const;
const amount = z.number({ invalid_type_error: "Enter an amount." }).min(0, "An amount can't be negative.").max(10_000_000);
const range = z.tuple([z.string().regex(HHMM, "Times look like 09:00."), z.string().regex(HHMM, "Times look like 09:00.")]).refine(([a, b]) => a < b, "The closing time must be after the opening time.");
const timezone = z.string().refine((v) => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "That time zone isn't known.");

export const FIELDS: Record<string, [label: string, schema: ZodTypeAny]> = {
  "business.name": ["Business name", clean(120)], "business.industry": ["Type of business", clean(120)], "business.description": ["What you do", clean(2000)],
  "business.address": ["Address", clean(300)], "business.service_area": ["Service area", clean(300)], "business.website": ["Website", clean(300)],
  "business.timezone": ["Time zone", timezone], "business.currency": ["Currency", z.string().regex(/^[A-Za-z]{3}$/, "Choose a currency.").transform((s) => s.toUpperCase())],
  hours: ["Opening hours", z.object(Object.fromEntries(DAYS.map((d) => [d, z.array(range).max(4).optional()]))).strict()],
  "policies.cancellation": ["Cancellation", clean(2000)], "policies.deposit": ["Deposit", clean(2000)], "policies.returns": ["Returns", clean(2000)],
  "policies.other": ["Other rules", clean(2000)], "policies.payment_instructions": ["Payment instructions", clean(2000)],
  "policies.payment_methods": ["Payment methods", z.array(z.enum(PAYMENT_METHODS)).max(6)],
  "policies.delivery.enabled": ["Delivery", z.boolean()], "policies.delivery.areas": ["Delivery areas", clean(500)], "policies.delivery.fee": ["Delivery fee", amount],
  "policies.delivery.free_over": ["Free delivery over", amount], "policies.delivery.eta": ["Delivery time", clean(200)],
  "policies.pickup.enabled": ["Pickup", z.boolean()], "policies.pickup.address": ["Pickup address", clean(300)],
  collect_fields: ["Details to collect", z.array(clean(60)).max(10, "Choose at most 10 details.")],
  goal: ["Goal", z.enum(["appointment", "book_visit", "quote", "callback", "order"])], tone: ["Tone", z.enum(["friendly", "professional", "energetic", "reassuring"])],
  notes: ["Anything else she should know", clean(5000)], response_time: ["How fast the team replies", clean(200)], emergency_rule: ["Emergencies", clean(500)],
  "sales.who_buys": ["Who usually buys", clean(600)], "sales.why_they_buy": ["Why they buy", clean(600)], "sales.hesitations": ["What people doubt", clean(600)],
  "sales.proof": ["Proof", clean(600)], "sales.next_step": ["Next step", z.enum(NEXT_STEPS)], "sales.next_step_how": ["How the next step works", clean(600)],
  "pricing.discount": ["Discount", DiscountSchema],
};
/** Saved by their own function (sales-playbook); here only so undo and restore can put an earlier version back. */
const OWN_FUNCTION: Record<string, string> = { sales_playbook: "Sales playbook", sales_playbook_file: "Your playbook file" };
const fieldLabel = (path: string) => FIELDS[path]?.[0] ?? OWN_FUNCTION[path] ?? path;

const Item = z.object({
  name: clean(200).pipe(z.string().min(1, "Enter a name.")), kind: z.enum(["service", "product"]), description: clean(2000).nullable(),
  price_minor: z.number().int().min(0, "A price can't be negative.").max(1_000_000_000_00).nullable(), price_from: z.boolean(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).transform((s) => s.toUpperCase()).nullable(),
  duration_minutes: z.number().int().min(1).max(1440, "The longest duration is 24 hours.").nullable(), bookable: z.boolean(), orderable: z.boolean(),
}).partial().strict();
const ITEM_KEYS = ["name", "kind", "description", "price_minor", "price_from", "currency", "duration_minutes", "bookable", "orderable"] as const;
const ITEM_KEEP = [...ITEM_KEYS, "id", "ref", "source", "locked", "active", "in_calling", "in_messaging", "sort"];
const Faq = z.object({ question: clean(500).pipe(z.string().min(1, "Enter the question.")), answer: clean(3000).pipe(z.string().min(1, "Enter the answer.")) }).partial().strict();
const FAQ_KEEP = ["question", "answer", "id", "source", "locked", "active", "in_calling", "in_messaging", "sort"];
const Hours = z.array(z.object({ weekday: z.number().int().min(0).max(6), start_time: z.string().regex(HHMM, "Times look like 09:00."), end_time: z.string().regex(HHMM, "Times look like 09:00.") }).strict()
  .refine((r) => r.start_time < r.end_time, "The closing time must be after the opening time.")).max(28);
const DayOff = z.object({ closed: z.boolean(), start_time: z.string().regex(HHMM).nullish(), end_time: z.string().regex(HHMM).nullish(), note: clean(200).nullish() }).strict()
  .refine((d) => d.closed || (d.start_time && d.end_time && d.start_time < d.end_time), "Enter the opening and closing time for that day.");
const RULES: Record<string, [label: string, schema: ZodTypeAny]> = {
  slot_interval_minutes: ["A time every", z.union([z.literal(15), z.literal(30), z.literal(60)])], buffer_minutes: ["Gap between bookings", z.number().int().min(0).max(240)],
  capacity: ["Customers at the same time", z.number().int().min(1).max(100)], min_notice_minutes: ["Shortest notice", z.number().int().min(0).max(10080)],
  max_days_ahead: ["How far ahead", z.number().int().min(1).max(365)], auto_confirm: ["Confirm bookings by themselves", z.boolean()],
  auto_confirm_calls: ["Confirmation calls", z.boolean()], timezone: ["Booking time zone", timezone],
};
const text = (max: number) => clean(max).nullable();
const CHANNEL: Record<string, [label: string, schema: ZodTypeAny]> = {
  "calling.language": ["Language", z.string().max(20)], "calling.adapt_language": ["Follow the caller's language", z.boolean()], "calling.voice_name": ["Voice", z.string().max(80)],
  "calling.office_sound": ["Office background sound", z.boolean()],
  "calling.persona_style": ["Speaking style", z.enum(["friendly", "professional", "energetic", "reassuring"])], "calling.greeting": ["Greeting when answering", text(600)],
  "calling.missed_call_message": ["Missed call message", text(600)], "calling.callback_greeting": ["Greeting when calling back", text(600)], "calling.off_topic_reply": ["Reply to unrelated questions", text(600)],
  "calling.custom_instructions": ["Extra instructions", text(4000)],
  "messaging.welcome_message": ["Welcome message", text(600)], "messaging.emoji_level": ["Emojis", z.enum(["none", "light", "expressive"])], "messaging.synced_from_calling": ["Same language and style as calls", z.boolean()],
  "messaging.persona_style": ["Speaking style on WhatsApp", z.enum(["friendly", "professional", "energetic", "reassuring"])],
};

// ───────────────────────────── Showing a change in words ─────────────────────────────
const cut = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const money = (minor: number | null | undefined, cur?: string | null, from?: boolean) => (minor == null ? "no price" : `${from ? "from " : ""}${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}${cur ? ` ${cur}` : ""}`);
const mins = (m: number | null | undefined) => (m == null ? "no duration" : m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);
const words = (s: unknown) => String(s).replace(/_/g, " ");
/** "Mon–Fri 09:00–17:00; Sat 09:00–12:00": days in a row with the same hours are said once. */
export function weekText(of: (weekday: number) => string[]): string {
  const parts: Array<{ from: number; to: number; at: number; hours: string }> = [];
  [1, 2, 3, 4, 5, 6, 0].forEach((d, i) => {
    const hours = of(d).join(", "), last = parts.at(-1);
    if (!hours) return;
    if (last && last.hours === hours && last.at === i - 1) Object.assign(last, { to: d, at: i }); else parts.push({ from: d, to: d, at: i, hours });
  });
  return parts.map((p) => `${DAY[p.from]}${p.to !== p.from ? `–${DAY[p.to]}` : ""} ${p.hours}`).join("; ");
}
export const discountText = (d: Discount) => `up to ${d.type === "percent" ? `${d.value}%` : `${d.value.toLocaleString("en-US")} per item`}${d.when?.length ? ` when the customer ${discountCondition(d)}` : ""}`;

function show(key: string, v: unknown): string {
  if (v == null || v === "") return "empty";
  if (key === "pricing.discount") return discountText(v as Discount);
  if (key === "hours") return weekText((d) => ((v as any)[DAYS[d]!] ?? []).map((r: string[]) => r.join("–"))) || "closed every day";
  if (typeof v === "boolean") return v ? "on" : "off";
  if (Array.isArray(v)) return v.map(words).join(", ") || "empty";
  if (typeof v === "object") return "updated";
  if (/_minutes$/.test(key)) return mins(v as number);
  return cut(key === "sales.next_step" ? words(v) : String(v));
}
const arrow = (label: string, key: string, before: unknown, after: unknown) =>
  key in OWN_FUNCTION ? `${label} ${after == null ? "removed" : before == null ? "added" : "changed"}` : before == null || before === "" ? `${label}: ${show(key, after)}` : `${label}: ${show(key, before)} → ${show(key, after)}`;
function itemText(before: any, after: any): string {
  if (!after) return `Removed ${before.name}`;
  if (!before) return `Added ${[after.name, after.duration_minutes && mins(after.duration_minutes), after.price_minor != null && money(after.price_minor, after.currency, after.price_from)].filter(Boolean).join(" · ")}`;
  const d: string[] = [];
  if (before.name !== after.name) d.push(`renamed from ${before.name}`);
  if (before.price_minor !== after.price_minor || before.price_from !== after.price_from || before.currency !== after.currency) d.push(`price ${money(before.price_minor, before.currency !== after.currency ? before.currency : null, before.price_from)} → ${money(after.price_minor, after.currency, after.price_from)}`);
  if (before.duration_minutes !== after.duration_minutes) d.push(`${mins(before.duration_minutes)} → ${mins(after.duration_minutes)}`);
  if (before.description !== after.description) d.push("description changed");
  if (before.bookable !== after.bookable) d.push(after.bookable ? "can be booked" : "can't be booked");
  if (before.orderable !== after.orderable) d.push(after.orderable ? "can be ordered" : "can't be ordered");
  return `${after.name}: ${d.join(", ") || "changed"}`;
}
const hoursText = (rows: any[] | null) => weekText((d) => (rows ?? []).filter((x) => x.weekday === d).map((x) => `${x.start_time}–${x.end_time}`)) || "none";

// ───────────────────────────── Reading and writing each kind ─────────────────────────────
const pick = (row: any, keys: readonly string[]) => (row ? Object.fromEntries(keys.map((k) => [k, row[k] ?? null])) : null);
/** Equal in content; who set it and the order don't count. */
function same(a: any, b: any): boolean {
  const strip = (v: any): any => (Array.isArray(v) ? v.map(strip) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).filter(([k, x]) => !["source", "locked", "sort", "ref", "meta"].includes(k) && x != null).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, strip(x)])) : v === "" ? null : v ?? null);
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

type Kind = {
  /** The new value, checked. `before` is what is there now. */
  check: (key: string, value: unknown, before: any) => unknown;
  read: (key: string) => Promise<{ value: any; locked: boolean; meta?: unknown }>;
  /** Writes it (`meta`: put back who set it, on undo) and returns the key and what is there now. */
  write: (key: string, value: any, source: Source, meta?: unknown) => Promise<{ key: string; after: any }>;
  label: (key: string, v: any) => string;
  text: (key: string, before: any, after: any) => string;
};

function kinds(db: SupabaseClient, agentId: string): Record<Target, Kind> {
  const ok = <T extends { error: { message: string } | null }>(r: T): T => {
    if (r.error) { console.error(JSON.stringify({ where: "agent-changes", agent: agentId, error: r.error.message })); throw new HttpError(500, "save_failed", "Couldn't save. Please try again."); }
    return r;
  };
  const parse = (s: ZodTypeAny, v: unknown) => { const r = s.safeParse(v); if (!r.success) throw bad(r.error.issues[0]?.message ?? "That value isn't valid."); return r.data; };
  const named = (list: Record<string, [string, ZodTypeAny]>, key: string) => { const f = list[key]; if (!f) throw bad("That can't be changed here."); return f; };
  const row = (table: string, key: string, keep: readonly string[]) => async () => pick(ok(await db.from(table).select("*").eq("agent_id", agentId).eq("id", key).maybeSingle()).data, keep);

  /** Rows with an id: catalogue items and questions. */
  const rows = (table: string, schema: ZodTypeAny, keep: string[], noun: string, need: string[], txt: Kind["text"], title: (v: any) => string): Kind => ({
    check: (key, value, before) => {
      if (value === null) return null;
      if (key && !before) throw new HttpError(404, "gone", `That ${noun} isn't there any more.`);
      const v = parse(schema, value) as Record<string, unknown>;
      if (!before) for (const n of need) if (v[n] == null) throw bad(`Enter the ${n}.`);
      return v;
    },
    read: async (key) => { const v = key ? await row(table, key, keep)() : null; return { value: v, locked: Boolean(v?.locked) }; },
    write: async (key, value, source, meta) => {
      if (value === null) { ok(await db.from(table).delete().eq("agent_id", agentId).eq("id", key)); return { key, after: null }; }
      const own = meta ? {} : { source, locked: source === "user" };
      const there = key ? (await row(table, key, keep)()) : null;
      if (there) ok(await db.from(table).update({ ...value, ...own }).eq("agent_id", agentId).eq("id", key));
      else {
        const v = { ...value, ...own, agent_id: agentId };
        // Putting a removed item back: its number may have been given to a new one meanwhile.
        if (v.ref && ok(await db.from(table).select("id").eq("agent_id", agentId).eq("ref", v.ref).maybeSingle()).data) delete v.ref;
        key = ok(await db.from(table).insert(v).select("id").single()).data!.id as string;
      }
      return { key, after: await row(table, key, keep)() };
    },
    label: (_k, v) => title(v), text: txt,
  });

  const bookingHours = async () => ((ok(await db.from("availability_rules").select("weekday,start_time,end_time,source").eq("agent_id", agentId)).data ?? []) as any[])
    .map((r) => ({ weekday: r.weekday, start_time: String(r.start_time).slice(0, 5), end_time: String(r.end_time).slice(0, 5), source: r.source })).sort((a, b) => a.weekday - b.weekday || (a.start_time < b.start_time ? -1 : 1));

  return {
    field: {
      check: (key, value) => (value === null || value === "" ? (named(FIELDS, key), null) : parse(named(FIELDS, key)[1], value)),
      read: async (key) => {
        const bp = ok(await db.from("agent_blueprints").select("data,field_meta").eq("agent_id", agentId).single()).data as any;
        const meta = bp.field_meta?.[key] ?? null;
        return { value: key.split(".").reduce((o: any, k) => o?.[k], bp.data) ?? null, locked: Boolean(meta?.locked), meta };
      },
      write: async (key, value, source, meta) => {
        const m = meta === undefined ? { source, locked: source === "user", updated_at: new Date().toISOString() } : meta;
        ok(await db.rpc("set_agent_fields", { p_agent: agentId, p_fields: [{ path: key, value, meta: m }] }));
        return { key, after: value };
      },
      label: fieldLabel, text: (key, b, a) => arrow(fieldLabel(key), key, b, a),
    },
    item: rows("catalog_items", Item, ITEM_KEEP, "item", ["name", "kind"], (_k, b, a) => itemText(b, a), (v) => v?.name ?? "Item"),
    faq: rows("faqs", Faq, FAQ_KEEP, "question", ["question", "answer"], (_k, b, a) => (a ? `${b ? "Changed" : "Added"} the question “${cut(a.question, 60)}”` : `Removed the question “${cut(b.question, 60)}”`), (v) => v?.question ?? "Question"),
    booking_hours: {
      check: (_k, value) => {
        const v = parse(Hours, value ?? []) as any[];
        for (const a of v) for (const b of v) if (a !== b && a.weekday === b.weekday && a.start_time < b.end_time && b.start_time < a.end_time) throw bad(`The hours on ${DAY[a.weekday]} overlap.`);
        return v;
      },
      read: async () => { const v = await bookingHours(); return { value: v.length ? v : null, locked: v.some((r) => r.source === "user") }; },
      write: async (key, value, source, meta) => {
        const old = await bookingHours(), add = ((value ?? []) as any[]).map((r) => ({ agent_id: agentId, weekday: r.weekday, start_time: r.start_time, end_time: r.end_time, source: meta ? r.source ?? source : source }));
        ok(await db.from("availability_rules").delete().eq("agent_id", agentId));
        if (add.length) {
          const r = await db.from("availability_rules").insert(add);
          if (r.error) { await db.from("availability_rules").insert(old.map((x) => ({ ...x, agent_id: agentId }))); ok(r); } // never leave her without hours
        }
        const after = await bookingHours();
        return { key, after: after.length ? after : null };
      },
      label: () => "Booking hours", text: (_k, b, a) => (b ? `Booking hours: ${hoursText(b)} → ${hoursText(a)}` : `Booking hours: ${hoursText(a)}`),
    },
    day_off: {
      check: (_k, value) => (value === null ? null : parse(DayOff, value)),
      read: async (key) => {
        const v = ok(await db.from("availability_exceptions").select("closed,start_time,end_time,note").eq("agent_id", agentId).eq("date", key).maybeSingle()).data as any;
        return { value: v ? { closed: v.closed, start_time: v.start_time?.slice(0, 5) ?? null, end_time: v.end_time?.slice(0, 5) ?? null, note: v.note ?? null } : null, locked: false };
      },
      write: async (key, value) => {
        ok(await db.from("availability_exceptions").delete().eq("agent_id", agentId).eq("date", key));
        const v = value && { closed: value.closed, start_time: value.closed ? null : value.start_time, end_time: value.closed ? null : value.end_time, note: value.note || null };
        if (v) ok(await db.from("availability_exceptions").insert({ agent_id: agentId, date: key, ...v }));
        return { key, after: v };
      },
      label: (key) => key, text: (key, _b, a) => (!a ? `${key} is a normal day again` : a.closed ? `Closed on ${key}${a.note ? ` (${a.note})` : ""}` : `Open ${a.start_time}–${a.end_time} on ${key}`),
    },
    booking_rules: {
      check: (key, value) => parse(named(RULES, key)[1], value),
      read: async (key) => {
        named(RULES, key);
        const r = ok(await db.from("booking_settings").select("*").eq("agent_id", agentId).maybeSingle()).data as any;
        if (!r) throw bad("Add the Bookings skill first.");
        return { value: r[key] ?? null, locked: false };
      },
      write: async (key, value) => { ok(await db.from("booking_settings").update({ [key]: value }).eq("agent_id", agentId)); return { key, after: value }; },
      label: (key) => RULES[key]![0], text: (key, b, a) => arrow(RULES[key]![0], key, b, a),
    },
    handoff_phone: {
      check: (_k, value) => {
        if (value === null || value === "") return null;
        const d = String(value).replace(/\D/g, "");
        if (d.length < 8 || d.length > 15) throw bad("Enter the full number with country code.");
        return `+${d}`;
      },
      read: async () => ({ value: ok(await db.from("agents").select("handoff_phone_e164").eq("id", agentId).single()).data!.handoff_phone_e164 ?? null, locked: false }),
      write: async (key, value) => {
        const a = ok(await db.from("agents").select("wa_phone").eq("id", agentId).single()).data!;
        if (value && a.wa_phone && String(a.wa_phone).replace(/\D/g, "") === value.slice(1)) throw bad("Use a different number than your business WhatsApp.");
        ok(await db.from("agents").update({ handoff_phone_e164: value, handoff_verified_at: null }).eq("id", agentId));
        return { key, after: value };
      },
      label: () => "Alert number", text: (key, b, a) => arrow("Alert number", key, b, a),
    },
    channel: {
      check: (key, value) => parse(named(CHANNEL, key)[1], value === "" ? null : value),
      read: async (key) => {
        named(CHANNEL, key);
        const [channel, column] = key.split(".") as [string, string];
        return { value: (ok(await db.from("channel_configs").select("*").eq("agent_id", agentId).eq("channel", channel).single()).data as any)[column] ?? null, locked: false };
      },
      write: async (key, value) => { const [channel, column] = key.split(".") as [string, string]; ok(await db.from("channel_configs").update({ [column]: value }).eq("agent_id", agentId).eq("channel", channel)); return { key, after: value }; },
      label: (key) => CHANNEL[key]![0], text: (key, b, a) => arrow(CHANNEL[key]![0], key, b, a),
    },
    // Key: "<skill>.<setting>". The skill checks its own settings.
    skill_setting: {
      check: (_k, value) => value,
      read: async (key) => { const [skill, name] = key.split(".") as [string, string]; return { value: (ok(await db.from("agent_skills").select("settings").eq("agent_id", agentId).eq("skill_key", skill).maybeSingle()).data as any)?.settings?.[name] ?? null, locked: false }; },
      write: async (key, value) => {
        const [skill, name] = key.split(".") as [string, string], s = skillByKey(skill);
        const r = ok(await db.from("agent_skills").select("settings").eq("agent_id", agentId).eq("skill_key", skill).maybeSingle()).data as any;
        if (!s || !r) throw bad("That skill isn't added to this agent.");
        const { [name]: _old, ...rest } = r.settings ?? {};
        ok(await db.from("agent_skills").update({ settings: parse(s.settings, value == null ? rest : { ...rest, [name]: value }) }).eq("agent_id", agentId).eq("skill_key", skill));
        return { key, after: value };
      },
      label: (key) => `${skillByKey(key.split(".")[0]!)?.name ?? "Skill"}: ${words(key.split(".")[1])}`, text: (key, b, a) => arrow(`${skillByKey(key.split(".")[0]!)?.name ?? "Skill"}: ${key.endsWith(".collect_fields") ? "details to collect" : words(key.split(".")[1])}`, key, b, a),
    },
  };
}

// ───────────────────────────── Changing, recording, undoing ─────────────────────────────
/** Checks everything first, so a wrong value never leaves half of a form saved. Values that are already so are skipped.
 *  `confirmed`: the owner agreed to replace a value they set by hand; it stays theirs. `onlyCheck`: says what would change. */
export async function applyChanges(db: SupabaseClient, agentId: string, inputs: ChangeInput[], source: Source, confirmed = false, onlyCheck = false): Promise<{ changes: Change[]; locked: LockedChange[] }> {
  const k = kinds(db, agentId), who: Source = confirmed ? "user" : source;
  const todo: Array<{ kind: Kind; input: ChangeInput; key: string; value: any; next: any; was: Awaited<ReturnType<Kind["read"]>> }> = [], locked: LockedChange[] = [];
  for (const input of inputs) {
    const kind = k[input.target], key = input.key ?? "";
    if (!kind) throw bad("That can't be changed here.");
    if (input.target === "day_off" && (!/^\d{4}-\d{2}-\d{2}$/.test(key) || isNaN(Date.parse(key)))) throw bad("Choose a date.");
    const was = await kind.read(key), value = kind.check(key, input.value, was.value) as any;
    const next = value && was.value && (input.target === "item" || input.target === "faq") ? { ...was.value, ...value } : value;
    if (same(was.value, next)) continue;
    if (who !== "user" && was.locked) { locked.push({ input: { ...input, key }, label: kind.label(key, was.value ?? next), text: kind.text(key, was.value, next) }); continue; }
    todo.push({ kind, input, key, value, next, was });
  }
  const changes: Change[] = [];
  for (const t of todo) {
    if (onlyCheck) { changes.push({ target: t.input.target, key: t.key, label: t.kind.label(t.key, t.next ?? t.was.value), text: t.kind.text(t.key, t.was.value, t.next), before: t.was.value, after: t.next }); continue; }
    const r = await t.kind.write(t.key, t.value, who);
    changes.push({ target: t.input.target, key: r.key, label: t.kind.label(r.key, r.after ?? t.was.value), text: t.kind.text(r.key, t.was.value, r.after), before: t.was.value, after: r.after, ...(t.was.meta !== undefined ? { meta: t.was.meta } : {}) });
    if (t.input.target === "field") changes.push(...await follow(db, k, agentId, t.key, t.was.value, r.after, t.input.with_how || inputs.some((i) => i.key === "sales.next_step_how")));
  }
  return { changes, locked };
}

/** Values kept in a second place, which is the one she uses: the currency of every price, and the time zone of bookings. */
async function follow(db: SupabaseClient, k: Record<Target, Kind>, agentId: string, key: string, before: unknown, after: unknown, withHow: boolean): Promise<Change[]> {
  if (key === "sales.next_step" && before && !withHow) { // "Come to the salon" doesn't explain another next step
    const how = "sales.next_step_how", was = await k.field.read(how);
    if (!was.value) return [];
    await k.field.write(how, null, "ai");
    return [{ target: "field", key: how, label: k.field.label(how, null), text: k.field.text(how, was.value, null), before: was.value, after: null, meta: was.meta ?? null }];
  }
  if (!after) return [];
  if (key === "business.timezone") {
    const { data: b } = await db.from("booking_settings").select("timezone").eq("agent_id", agentId).maybeSingle();
    if (!b || b.timezone === after) return [];
    await k.booking_rules.write("timezone", after, "ai");
    return [{ target: "booking_rules", key: "timezone", label: k.booking_rules.label("timezone", after), text: k.booking_rules.text("timezone", b.timezone, after), before: b.timezone, after }];
  }
  if (key !== "business.currency") return [];
  // Like the form: the amounts stay, also of locked prices, and prices in some other currency on purpose are left alone.
  let old = before as string | null;
  if (!old) {
    const { data: a } = await db.from("agents").select("workspace_id").eq("id", agentId).single();
    old = (await db.from("workspaces").select("currency").eq("id", a?.workspace_id).maybeSingle()).data?.currency ?? null;
  }
  const { data: items } = await db.from("catalog_items").select("*").eq("agent_id", agentId), out: Change[] = [];
  for (const i of (items ?? []) as any[]) {
    if (i.currency === after || (i.currency && i.currency !== old)) continue;
    const { error } = await db.from("catalog_items").update({ currency: after }).eq("agent_id", agentId).eq("id", i.id);
    if (error) throw new HttpError(500, "save_failed", "Couldn't save. Please try again.");
    const was = pick(i, ITEM_KEEP), now = { ...was, currency: after };
    if (i.price_minor != null) out.push({ target: "item", key: i.id, label: i.name, text: itemText(was, now), before: was, after: now });
  }
  return out;
}

/** One line for the history: "Colour: price 8,000 → 9,000 LKR" or "3 changes: Colour, Haircut, Address". */
export function summaryOf(changes: Change[]): string {
  if (changes.length === 1) return changes[0]!.text;
  const added = changes.filter((c) => c.target === "item" && !c.before).length;
  if (added === changes.length) return `Added ${added} items`;
  const labels = [...new Set(changes.map((c) => c.label))];
  return `${changes.length} changes: ${labels.slice(0, 4).join(", ")}${labels.length > 4 ? "…" : ""}`;
}

/** Adds the changes to the history (one entry) and queues the agent for an update. Null when nothing changed. */
export async function recordChanges(db: SupabaseClient, agentId: string, by: "user" | "orchestrator" | "system", changes: Change[], o: { summary?: string; skill?: string | null } = {}): Promise<string | null> {
  if (!changes.length) return null;
  const { data, error } = await db.rpc("record_agent_changes", { p_agent: agentId, p_by: by, p_summary: o.summary ?? summaryOf(changes), p_changes: changes, p_skill: o.skill ?? null });
  if (error) { console.error(JSON.stringify({ where: "recordChanges", agent: agentId, error: error.message })); return null; } // the change itself is saved
  return data as string;
}

/** Writes one stored value that is already checked; the caller adds it to the history. `text`: what to call the change. */
export async function writeField(db: SupabaseClient, agentId: string, path: string, value: unknown, source: Source, text?: string): Promise<Change> {
  const k = kinds(db, agentId).field, was = await k.read(path);
  await k.write(path, value, was.locked ? "user" : source);
  return { target: "field", key: path, label: fieldLabel(path), text: text ?? arrow(fieldLabel(path), path, was.value, value), before: was.value, after: value, meta: was.meta ?? null };
}

/** A change to one stored value that its own function has already checked (discount, playbook). */
export async function saveField(db: SupabaseClient, agentId: string, path: string, value: unknown, o: { source?: Source; by?: "user" | "orchestrator"; summary?: string; skill?: string } = {}): Promise<string | null> {
  const k = kinds(db, agentId).field, was = await k.read(path), source = o.source ?? "user";
  await k.write(path, value, source);
  return recordChanges(db, agentId, o.by ?? "user", [{ target: "field", key: path, label: fieldLabel(path), text: arrow(fieldLabel(path), path, was.value, value), before: was.value, after: value, meta: was.meta ?? null }], o);
}

export type Conflict = { label: string; text: string };
/** Puts the values from before back. If one was changed again since, nothing is changed and the owner is asked first. */
export async function revertChanges(db: SupabaseClient, agentId: string, changes: Change[], force = false): Promise<{ changes: Change[]; conflicts: Conflict[] }> {
  const k = kinds(db, agentId), todo: Array<{ c: Change; kind: Kind; now: any; meta: unknown }> = [], conflicts: Conflict[] = [];
  /** The same thing changed twice in one go: the earlier change is compared with what the later one started from. */
  const reached = new Map<string, any>();
  for (const c of [...changes].reverse()) {
    const kind = k[c.target as Target];
    if (!kind) continue;
    const id = `${c.target}:${c.key}`, read = await kind.read(c.key), now = reached.has(id) ? { ...read, value: reached.get(id) } : read;
    reached.set(id, c.before);
    if (same(now.value, c.before)) continue;
    if (!same(now.value, c.after)) conflicts.push({ label: c.label, text: kind.text(c.key, now.value, c.before) });
    todo.push({ c, kind, now: now.value, meta: now.meta });
  }
  if (conflicts.length && !force) return { changes: [], conflicts };
  const done: Change[] = [];
  for (const { c, kind, now, meta } of todo) {
    const r = await kind.write(c.key, c.before, "user", c.target === "field" ? c.meta ?? null : true);
    done.push({ target: c.target, key: r.key, label: c.label, text: kind.text(r.key, now, r.after), before: now, after: r.after, ...(meta !== undefined ? { meta } : {}) });
  }
  return { changes: done, conflicts: [] };
}

/** Suggestions can be days old: a "new" item or question that exists by now is an update, not a second one. */
export async function matchExisting(db: SupabaseClient, agentId: string, inputs: ChangeInput[]): Promise<ChangeInput[]> {
  const out: ChangeInput[] = [];
  for (const i of inputs) {
    const spec = i.target === "item" ? ["catalog_items", "name"] : i.target === "faq" ? ["faqs", "question"] : null, title = (i.value as any)?.[spec?.[1] ?? ""];
    if (!spec || i.key || typeof title !== "string") { out.push(i); continue; }
    const { data } = await db.from(spec[0]!).select(`id,${spec[1]}`).eq("agent_id", agentId);
    const found = (data as any[] ?? []).find((r) => String(r[spec[1]!]).trim().toLowerCase() === title.trim().toLowerCase());
    out.push(found ? { ...i, key: found.id, value: Object.fromEntries(Object.entries(i.value as object).filter(([, v]) => v != null)) } : i);
  }
  return out;
}
