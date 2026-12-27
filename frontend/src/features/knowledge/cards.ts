// The cards under "What she knows": what each one shows, whether it is filled in, and which one a chat change belongs to.
// The forms are in ./forms, opened by CardSheet.
import { skillMeta } from "@/features/skills/meta";
import type { Setup, SkillStatus } from "@/features/agents/useAgentSetup";
import { NEXT_STEP_LABEL, type PlaybookPart } from "@/features/blueprint/SalesPlaybookSection";
import { DAY_NAMES, DAY_ORDER } from "./forms/shared";
import { PAYMENT_METHODS } from "./forms/core";
import type { Knowledge } from "./useAgentKnowledge";

export type CardId = "business" | "hours" | "faqs" | "policies" | "payments" | "notes" | "handoff" | "whatsapp"
  | "items" | "next_step" | "customers" | "playbook" | "discount" | "collect" | "booking_hours" | "days_off" | "booking_rules" | "delivery";
/** Which form to open. `add`: straight to a new item, question or day. */
export type OpenCard = { card: CardId; skill?: string | null; part?: PlaybookPart; add?: boolean };

export type CardView = { id: string; open: OpenCard; title: string; summary: string | null; /** Products and questions one by one, with their price or answer. */ rows?: CardRows | null; required: boolean; missing: boolean };
export type CardGroup = { key: string; title: string; skill: string | null; cards: CardView[]; missing: number; optional: boolean; settingUp: boolean };

const ITEMS_TITLE: Record<string, string> = { booking: "Services people can book", order: "Products people can order" };
const TITLES: Record<CardId, string> = {
  business: "Business details", hours: "Opening hours", faqs: "Common questions", policies: "Rules", payments: "Payments", notes: "Anything else", handoff: "Your alert number", whatsapp: "WhatsApp chat",
  items: "Products and services", next_step: "Next step", customers: "Your customers", playbook: "Sales playbook", discount: "Price and discounts", collect: "Details to ask for",
  booking_hours: "Booking hours", days_off: "Days off", booking_rules: "Booking rules", delivery: "Delivery and pickup",
};
export const cardTitle = (o: OpenCard) => (o.card === "items" && o.skill && ITEMS_TITLE[o.skill]) || TITLES[o.card];

const names = (l: string[], n = 3) => (l.length ? `${l.slice(0, n).join(" · ")}${l.length > n ? ` · +${l.length - n}` : ""}` : null);
const short = (s: string | null | undefined, n = 90) => (s?.trim() ? (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s) : null);
const count = (n: number, one: string, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : null);

/** "Mon–Fri 09:00–17:00 · Sat 09:00–13:00" */
export function hoursText(of: (day: number) => Array<[string, string]>): string | null {
  const runs: Array<{ from: number; to: number; text: string }> = [];
  for (const d of DAY_ORDER) {
    const text = of(d).map(([a, b]) => `${a}–${b}`).join(", "), last = runs.at(-1);
    if (last && last.text === text && DAY_ORDER.indexOf(last.to) === DAY_ORDER.indexOf(d) - 1) last.to = d; else runs.push({ from: d, to: d, text });
  }
  return names(runs.filter((r) => r.text).map((r) => `${DAY_NAMES[r.from]}${r.from === r.to ? "" : `–${DAY_NAMES[r.to]}`} ${r.text}`), 4);
}
export type CardRows = { list: Array<{ id: string; name: string; value: string | null }>; more: number };
const price = (c: Knowledge["catalog"][number]) => (c.price_minor == null ? null : `${c.price_from ? "from " : ""}${(c.price_minor / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}${c.currency ? ` ${c.currency}` : ""}`);
const itemsOf = (k: Knowledge, skill?: string | null) => (skill === "booking" ? k.catalog.filter((c) => c.bookable) : skill === "order" ? k.catalog.filter((c) => c.orderable) : k.catalog);
/** The last ones added are shown: that is what the owner has just told her. */
export function cardRows(k: Knowledge, o: OpenCard, n = 6): CardRows | null {
  const all = o.card === "items" ? itemsOf(k, o.skill).map((c) => ({ id: c.id, name: c.name, value: price(c) ?? (c.duration_minutes ? time(c.duration_minutes) : null) }))
    : o.card === "faqs" ? k.faqs.map((f) => ({ id: f.id, name: f.question, value: null })) : [];
  return all.length ? { list: all.slice(-n), more: Math.max(0, all.length - n) } : null;
}
const time = (m: number) => (m >= 1440 && m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? "" : "s"}` : m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);

/** What the card shows; null: nothing filled in yet. */
export function cardSummary(k: Knowledge, skills: SkillStatus[], o: OpenCard): string | null {
  const b = k.blueprint, p = b.policies ?? {}, pb = b.sales_playbook, file = b.sales_playbook_file;
  switch (o.card) {
    case "business": return short([b.business?.name, b.business?.industry ?? b.business?.description].filter(Boolean).join(" · "));
    case "hours": return hoursText((d) => b.hours?.[["sun", "mon", "tue", "wed", "thu", "fri", "sat"][d]!] ?? []);
    case "faqs": return names(k.faqs.map((f) => f.question), 2);
    case "policies": return names([p.cancellation && "Cancelling", p.deposit && "Deposit", p.returns && "Returns", p.other && "Other"].filter(Boolean) as string[], 4);
    case "payments": return names(PAYMENT_METHODS.filter(([v]) => p.payment_methods?.includes(v)).map(([, l]) => l)) ?? short(p.payment_instructions);
    case "notes": return short(b.notes ?? b.response_time ?? b.emergency_rule);
    case "handoff": return k.agent.handoff_phone_e164;
    case "whatsapp": return "On · answers messages too";
    case "items": {
      return names(itemsOf(k, o.skill).map((c) => c.name));
    }
    case "next_step": return file ? "In your playbook file" : pb?.next_step?.action ? NEXT_STEP_LABEL[pb.next_step.action] : b.sales?.next_step ? NEXT_STEP_LABEL[b.sales.next_step as keyof typeof NEXT_STEP_LABEL] : null;
    case "customers": return short(b.sales?.who_buys ?? b.sales?.why_they_buy);
    case "playbook": {
      if (file) return file.filename;
      if (!pb) return null;
      switch (o.part) {
        case "customer_types": return names(pb.customer_types.map((t) => t.name));
        case "discovery_questions": return count(pb.discovery_questions.length, "question");
        case "objections": return names(pb.objections.map((x) => `“${x.objection}”`), 2);
        case "proof": return names(pb.proof, 2);
        case "never_say": return names(pb.never_say, 2);
        case "offer": return short(pb.offer);
        default: return `${count(pb.customer_types.length, "customer type")} · ${pb.meta?.status === "approved" ? "Approved" : "Draft, please check it"}`;
      }
    }
    case "discount": { const d = b.pricing?.discount; return d ? `Up to ${d.type === "percent" ? `${d.value}%` : `${d.value.toLocaleString()} per item`}` : null; }
    case "collect": {
      const s = skills.find((x) => x.key === o.skill), list = s?.settings.collect_fields ?? (s?.role === "helper" ? undefined : b.collect_fields);
      return list?.length ? names(list.map((x) => x.replace(/_/g, " ")), 4) : null;
    }
    case "booking_hours": return hoursText((d) => k.rules.filter((r) => r.weekday === d).map((r) => [r.start_time.slice(0, 5), r.end_time.slice(0, 5)]));
    case "days_off": return count(k.daysOff.length, "day");
    case "booking_rules": { const s = k.bookingSettings; return s ? `Every ${s.slot_interval_minutes} min · ${s.buffer_minutes ? `${s.buffer_minutes} min gap · ` : ""}${s.min_notice_minutes ? `${time(s.min_notice_minutes)} notice` : "no notice"}` : null; }
    case "delivery": return names([p.delivery?.enabled && `Delivery${p.delivery.areas ? ` (${p.delivery.areas})` : ""}`, p.pickup?.enabled && "Pickup"].filter(Boolean) as string[]);
  }
}

const PARTS: PlaybookPart[] = ["customer_types", "discovery_questions", "objections", "proof", "never_say"];
const PART_TITLES: Record<string, string> = { customer_types: "Customer types", discovery_questions: "Questions she asks", objections: "Handling doubts", proof: "Proof", never_say: "Never say" };

/** The cards in their groups: the business, every skill, then the optional ones. `detailed`: the playbook as separate cards. */
export function cardGroups(k: Knowledge, skills: SkillStatus[], setup: Setup | undefined, detailed = false): CardGroup[] {
  const used = skills.filter((s) => s.state !== "off");
  const inSkill = new Set(used.flatMap((s) => skillMeta(s.key).cards));
  const group = (key: string, title: string, skill: string | null, cards: CardId[], optional = false, settingUp = false): CardGroup => {
    const items = setup?.groups.find((g) => g.key === key)?.items ?? [];
    const views = cards.flatMap((card): CardView[] => {
      const open: OpenCard = { card, skill }, own = items.filter((i) => i.card === card);
      const view = { id: `${key}.${card}`, open, title: cardTitle(open), summary: cardSummary(k, skills, open), rows: cardRows(k, open), required: own.some((i) => i.required), missing: own.some((i) => i.required && !i.done) };
      if (card !== "playbook" || !detailed || !k.blueprint.sales_playbook || k.blueprint.sales_playbook_file) return [view];
      return [...PARTS.map((part) => ({ ...view, id: `${view.id}.${part}`, open: { ...open, part }, title: PART_TITLES[part]!, summary: cardSummary(k, skills, { ...open, part }) })), { ...view, title: "Whole playbook" }];
    });
    return { key, title, skill, cards: views, missing: items.filter((i) => i.required && !i.done).length, optional, settingUp };
  };
  const business: CardId[] = ["business", "hours", "faqs", ...(inSkill.has("payments") ? [] : ["payments" as const]), "policies", "notes"];
  return [
    group("business", "Business", null, business),
    ...used.map((s) => group(s.key, s.name, s.key, skillMeta(s.key).cards, false, s.state === "setting_up")),
    group("handoff", "When she hands over", null, ["handoff"], true),
    group("whatsapp", "WhatsApp chat", null, ["whatsapp"], true),
  ];
}

/** The card a change from the chat or a file belongs to ("policies.delivery.fee" → delivery). */
export function cardOfPath(path: string): CardId {
  const [root, second] = path.split(".");
  switch (root) {
    case "catalog": case "item": return "items";
    case "faqs": case "faq": return "faqs";
    case "hours": return "hours";
    case "handoff_phone": return "handoff";
    case "collect_fields": case "skill_setting": return "collect";
    case "pricing": return "discount";
    case "sales_playbook": case "sales_playbook_file": return "playbook";
    case "sales": return second?.startsWith("next_step") ? "next_step" : "customers";
    case "availability": return second === "days_off" ? "days_off" : second === "settings" ? "booking_rules" : "booking_hours";
    case "booking_hours": return "booking_hours";
    case "day_off": return "days_off";
    case "booking_rules": return "booking_rules";
    case "calling": return "notes"; // the speaking style
    case "messaging": return second === "persona_style" ? "notes" : "whatsapp";
    case "policies": return second === "delivery" || second === "pickup" ? "delivery" : second?.startsWith("payment") ? "payments" : "policies";
    case "business": return "business";
    default: return "notes";
  }
}
