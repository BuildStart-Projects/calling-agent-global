// What the setup chat is told about the agent as it is now. What is still missing: setup.ts. Changing it: agent-changes.ts.
import { discountOf } from "./discounts.ts";
import { discountText } from "./agent-changes.ts";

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
};

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
function money(minor: number | null, currency: string | null, from: boolean) {
  if (minor == null) return "";
  return `${from ? "from " : ""}${(minor / 100).toFixed(minor % 100 ? 2 : 0)} ${currency ?? ""}`.trim();
}

/** Compact text form of the current knowledge for the Orchestrator's context (token-lean). */
export function compactBlueprint(k: KnowledgeSnapshot): string {
  const lines: string[] = [];
  const b = k.blueprint;
  lines.push(`business: ${JSON.stringify(b.business ?? {})}`);
  if (b.hours && Object.keys(b.hours).length) lines.push(`hours: ${JSON.stringify(b.hours)}`);
  if (b.policies && Object.keys(b.policies).length) lines.push(`policies: ${JSON.stringify(b.policies)}`);
  if (b.collect_fields?.length) lines.push(`collect_fields: ${b.collect_fields.join(", ")}`);
  const discount = discountOf(b);
  if (discount) lines.push(`discount she may give: ${discountText(discount)}`);
  if (b.goal) lines.push(`goal: ${b.goal}`);
  if (b.tone) lines.push(`tone: ${b.tone}`);
  if (b.notes) lines.push(`notes: ${b.notes}`);
  if (b.sales && Object.keys(b.sales).length) lines.push(`sales notes: ${JSON.stringify(b.sales)}`);
  if (b.sales_playbook_file) lines.push(`sales playbook: the owner's uploaded file "${b.sales_playbook_file.filename}" (you see its text only when the owner mentions the playbook; the owner replaces or removes it on the Sales playbook card)`);
  else if (b.sales_playbook) lines.push(`sales playbook: ${b.sales_playbook.customer_types?.length ?? 0} customer type(s), ${b.sales_playbook.meta?.status === "approved" ? "approved by the owner" : "draft"}: ${short([...(b.sales_playbook.customer_types ?? []).map((t) => (t as { name?: string }).name), ...((b.sales_playbook.objections as Array<{ objection?: string }> | undefined) ?? []).map((o) => `“${o.objection}”`)].filter(Boolean).join(", "), 400)}`);
  if (k.callingGreeting !== undefined) lines.push(`greeting when answering a call ("the greeting"): ${k.callingGreeting ? JSON.stringify(k.callingGreeting) : "(written automatically)"}`);
  if (k.callbackGreeting) lines.push(`greeting when calling a customer back: ${JSON.stringify(k.callbackGreeting)}`);
  lines.push(`handoff_phone: ${k.handoffPhone ?? "(not set)"}`);
  const texts = Object.entries(k.messages ?? {}).filter(([, v]) => v);
  if (texts.length) lines.push(`fixed messages: ${texts.map(([n, v]) => `${n}: ${JSON.stringify(short(v!, 160))}`).join("; ")}`);
  lines.push(`booking hours: ${k.bookingHours || "(not set)"}${k.daysOff?.length ? ` · days off: ${k.daysOff.join(", ")}` : ""}`);
  if (k.bookingRules && k.bookingHours) lines.push(`booking rules: ${JSON.stringify(k.bookingRules)}`);
  lines.push(`catalog (${k.catalog.length}):`);
  for (const c of k.catalog.slice(0, 80)) {
    lines.push(`- [${c.ref}] ${c.name}${c.duration_minutes ? ` · ${c.duration_minutes} min` : ""}${c.price_minor != null ? ` · ${money(c.price_minor, c.currency, c.price_from)}` : ""}${c.locked ? " · LOCKED" : ""}`);
  }
  if (k.catalog.length > 80) lines.push(`- …and ${k.catalog.length - 80} more`);
  lines.push(`faqs (${k.faqs.length}):`);
  for (const f of k.faqs.slice(0, 30)) lines.push(`- Q: ${f.question}${f.locked ? " (LOCKED)" : ""}`);
  return lines.join("\n");
}
