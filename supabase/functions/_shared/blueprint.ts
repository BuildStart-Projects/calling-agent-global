// What the setup chat is told about the agent as it is now. What is still missing: setup.ts. Changing it: agent-changes.ts.
import { discountOf } from "./discounts.ts";
import { discountText } from "./agent-changes.ts";
import { renderPlaybookBlock } from "./skills/sales/playbook.ts";

export type Blueprint = {
  business?: { name?: string; industry?: string; description?: string; address?: string; service_area?: string; website?: string; timezone?: string; currency?: string };
  hours?: Record<string, [string, string][]>;
  policies?: Record<string, unknown>;
  collect_fields?: string[];
  pricing?: Record<string, unknown>;
  goal?: string;
  tone?: string;
  notes?: string;
  emergency_rule?: string;
  response_time?: string;
  /** Sales agents: the owner's own answers about customers (see sales-playbook.ts SalesNotes). */
  sales?: { who_buys?: string; why_they_buy?: string; hesitations?: string; proof?: string; next_step?: string; next_step_how?: string };
  /** Sales agents: AI-drafted, owner-editable playbook (see sales-playbook.ts SalesPlaybook). */
  sales_playbook?: { customer_types?: unknown[]; meta?: { status?: string } } & Record<string, unknown>;
  /** Sales agents: the owner's own playbook file, used instead of sales_playbook while it is there. */
  sales_playbook_file?: { filename: string; content: string; uploaded_at: string };
  /** Local voice, with a playbook file: may answer with common sense while it plays the caller's staff in a demo (elevenlabs.ts). Set in the database only. */
  demo_answers?: boolean;
  /** Local voice: keeps greeting over a "hello" and goes on by herself after a greeting that asks nothing (Go server, opening.go). Set in the database only. */
  natural_opening?: boolean;
};

export type KnowledgeSnapshot = {
  blueprint: Blueprint;
  catalog: Array<{ ref: string; kind: string; name: string; price_minor: number | null; price_from: boolean; currency: string | null; duration_minutes: number | null; description: string | null; locked: boolean; bookable?: boolean; orderable?: boolean }>;
  faqs: Array<{ question: string; answer: string; locked: boolean }>;
  /** "Mon–Fri 09:00–17:00"; empty when not set. */
  bookingHours: string;
  daysOff?: string[];
  bookingRules?: Record<string, unknown> | null;
  messages?: Record<string, string | null>;
  handoffPhone: string | null;
  lockedFields: string[];
  /** What the Calling Agent says first (channel_configs). */
  callingGreeting?: string | null;
  callbackGreeting?: string | null;
  speakingStyle?: string | null;
  /** What the agent's skills can do with an item, and in which column that is. */
  marks?: Array<{ column: "bookable" | "orderable"; mark: string }>;
  /** Details a skill asks for by itself. */
  collect?: Array<{ skill: string; fields: string[] }>;
};

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
function money(minor: number | null, currency: string | null, from: boolean) {
  if (minor == null) return "";
  return `${from ? "from " : ""}${(minor / 100).toFixed(minor % 100 ? 2 : 0)} ${currency ?? ""}`.trim();
}

const RELEVANT = 1200, BRIEF = 120;
const wordsOf = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{M}\p{N}\u200d]{3,}/gu) ?? []));

/** What the agent knows now, for the setup chat, without spending more words than needed. Long texts are whole when the
 *  owner is talking about them (`about`); of the others only the beginning is given, and `cut` keeps them whole, so they
 *  are never written over unseen. */
export function compactBlueprint(k: KnowledgeSnapshot, o: { about?: string; cut?: Map<string, string>; shown?: Set<string> } = {}): string {
  const lines: string[] = [], said = wordsOf(o.about ?? ""), talk = (title: string) => [...wordsOf(title)].some((w) => said.has(w));
  const long = (id: string, title: string, text: string) => {
    const whole = o.shown?.has(id) || text.length <= (talk(title) ? RELEVANT : BRIEF);
    if (whole) return text;
    o.cut?.set(id, text);
    return short(text, BRIEF);
  };
  const b = k.blueprint;
  lines.push(`business: ${JSON.stringify(b.business ?? {})}`);
  if (b.hours && Object.keys(b.hours).length) lines.push(`hours: ${JSON.stringify(b.hours)}`);
  if (b.policies && Object.keys(b.policies).length) lines.push(`policies: ${JSON.stringify(b.policies)}`);
  if (b.collect_fields?.length) lines.push(`collect_fields: ${b.collect_fields.join(", ")}`);
  for (const c of k.collect ?? []) lines.push(`collect_fields for ${c.skill}: ${c.fields.join(", ")}`);
  const discount = discountOf(b);
  if (discount) lines.push(`discount she may give: ${discountText(discount)}${discount.refuse_line ? `; when they push for more: ${JSON.stringify(discount.refuse_line)}` : ""}`);
  if (k.speakingStyle) lines.push(`speaking style: ${k.speakingStyle}`);
  if (b.notes) lines.push(`notes: ${b.notes}`);
  if (b.response_time) lines.push(`response time: ${b.response_time}`);
  if (b.emergency_rule) lines.push(`emergency rule: ${b.emergency_rule}`);
  if (b.sales && Object.keys(b.sales).length) lines.push(`sales notes: ${JSON.stringify(b.sales)}`);
  if (b.sales_playbook_file) lines.push(`sales playbook: the owner's uploaded file "${b.sales_playbook_file.filename}" (you see its text only when the owner mentions the playbook)`);
  else if (b.sales_playbook) lines.push(`sales playbook, ${b.sales_playbook.meta?.status === "approved" ? "approved by the owner" : "a draft"}:`, ...renderPlaybookBlock(b.sales_playbook, 12_000).split("\n").slice(1).map((l) => `  ${l}`));
  if (k.callingGreeting !== undefined) lines.push(`greeting when answering a call ("the greeting"): ${k.callingGreeting ? JSON.stringify(k.callingGreeting) : "(written automatically)"}`);
  if (k.callbackGreeting) lines.push(`greeting when calling a customer back: ${JSON.stringify(k.callbackGreeting)}`);
  lines.push(`handoff_phone: ${k.handoffPhone ?? "(not set)"}`);
  const texts = Object.entries(k.messages ?? {}).filter(([, v]) => v);
  if (texts.length) lines.push(`fixed messages: ${texts.map(([n, v]) => `${n}: ${JSON.stringify(v)}`).join("; ")}`);
  lines.push(`booking hours: ${k.bookingHours || "(not set)"}${k.daysOff?.length ? ` · days off: ${k.daysOff.join(", ")}` : ""}`);
  if (k.bookingRules && k.bookingHours) lines.push(`booking rules: ${JSON.stringify(k.bookingRules)}`);
  lines.push(`catalog (${k.catalog.length}):`);
  for (const c of k.catalog.slice(0, 80)) {
    const can = (k.marks ?? []).filter((m) => c[m.column]).map((m) => m.mark).join(", ");
    lines.push(`- [${c.ref}] ${c.name} · ${c.kind}${c.duration_minutes ? ` · ${c.duration_minutes} min` : ""}${c.price_minor != null ? ` · ${money(c.price_minor, c.currency, c.price_from)}` : ""}${can ? ` · ${can}` : ""}${c.locked ? " · LOCKED" : ""}${c.description ? ` · ${long(`item:${c.ref}`, c.name, c.description)}` : ""}`);
  }
  if (k.catalog.length > 80) lines.push(`- …and ${k.catalog.length - 80} more: ${short(k.catalog.slice(80).map((c) => `[${c.ref}] ${c.name}`).join(", "), 6000)}`);
  lines.push(`faqs (${k.faqs.length}):`);
  for (const f of k.faqs.slice(0, 30)) lines.push(`- Q: ${f.question}${f.locked ? " (LOCKED)" : ""} A: ${long(`faq:${f.question}`, `${f.question} ${f.answer}`, f.answer)}`);
  if (k.faqs.length > 30) lines.push(`- …and ${k.faqs.length - 30} more: ${short(k.faqs.slice(30).map((f) => f.question).join(" | "), 4000)}`);
  for (const f of k.faqs.slice(30)) if (!o.shown?.has(`faq:${f.question}`)) o.cut?.set(`faq:${f.question}`, f.answer);
  for (const c of k.catalog.slice(80)) if (c.description && !o.shown?.has(`item:${c.ref}`)) o.cut?.set(`item:${c.ref}`, c.description);
  return lines.join("\n");
}
