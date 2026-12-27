// Files the owner gives the setup chat: read once into facts, then saved from those facts without another AI call.
//   text (PDF with text, Word, text files; read in the browser)  → the cheap model, in parts
//   photos and scanned pages (made smaller in the browser)       → a model that can see, a few pages at a time
// The model writes one short line per fact (template extract.file). That is about half the output of JSON, and an answer
// that is cut off loses its last line instead of everything.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { aiGenerate, addUsage, MODELS, type Usage } from "./llm.ts";
import { template } from "./templating.ts";
import { Provenance } from "./provenance.ts";
import type { ChangeInput } from "./agent-changes.ts";

export type FileItem = {
  name: string; price: number | null; from: boolean; currency: string | null; minutes: number | null; description: string | null;
  /** Another price printed next to it, e.g. the normal price beside an offer. */
  other: Array<{ label: string; price: number }>;
  /** Not clearly readable: the owner checks it before it is saved. */
  unsure: boolean;
};
export type Digest = {
  v: 2; items: FileItem[]; business: Record<string, string>; hours: Record<string, [string, string][]>;
  rules: Record<string, string>; faqs: Array<{ question: string; answer: string }>; notes: string[];
  /** A script or playbook (how to talk), not a list of what is sold. */
  guide?: boolean;
};
export const emptyDigest = (): Digest => ({ v: 2, items: [], business: {}, hours: {}, rules: {}, faqs: [], notes: [] });
export const isDigest = (d: unknown): d is Digest => (d as Digest | null)?.v === 2;
export const hasFacts = (d: Digest) => Boolean(d.guide || d.items.length || d.faqs.length || d.notes.length || [d.business, d.hours, d.rules].some((o) => Object.keys(o).length));

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const BUSINESS = ["name", "industry", "description", "address", "service_area", "website"];
const RULES = ["cancellation", "deposit", "returns", "delivery_areas", "delivery_fee", "delivery_free_over", "delivery_time", "pickup_address", "payment_methods", "payment_instructions", "other"];
const MAX_ITEMS = 300;

/** "Rs. 4,999.00" → 4999, "1.250,50" → 1250.5. Null when there is no amount. */
export function amount(s: string): number | null {
  let t = /\d[\d.,\s]*/.exec(s)?.[0].replace(/\s/g, "").replace(/[.,]+$/, "") ?? "";
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t) && (t.includes(",") || t.split(".").length > 2)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/,\d{1,2}$/.test(t) && !t.includes(".") && t.split(",").length === 2) t = t.replace(",", ".");
  else t = t.replace(/,/g, "");
  const n = Number(t);
  return Number.isFinite(n) && n <= 1_000_000_000 ? n : null;
}
/** Three letters, or null: "Rs", "$" and the like mean the business's own currency. */
export const currencyCode = (s: unknown): string | null => { const c = String(s ?? "").trim().toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : null; };

function hoursLine(days: string, times: string, into: Digest["hours"]) {
  const at = (d: string) => DAYS.indexOf(d.trim().toLowerCase().slice(0, 3)), list: number[] = [];
  for (const part of days.split(",")) {
    const [a, b] = part.split(/-|–|to/).map(at) as [number, number | undefined];
    if (a < 0) continue;
    if (b === undefined || b < 0) list.push(a); else for (let d = a; ; d = (d + 1) % 7) { list.push(d); if (d === b) break; }
  }
  const ranges = [...times.matchAll(/([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|–|to)\s*([01]?\d|2[0-3]):([0-5]\d)/g)].map((m) => [`${m[1]!.padStart(2, "0")}:${m[2]}`, `${m[3]!.padStart(2, "0")}:${m[4]}`] as [string, string]).filter(([a, b]) => a < b);
  if (ranges.length || /closed/i.test(times)) for (const d of list) into[DAYS[d]!] = ranges.slice(0, 4);
}

/** The model's lines as facts. `unreadable`: it said that it can't read this. */
export function parseLines(text: string): { digest: Digest; unreadable: boolean } {
  const d = emptyDigest();
  let unreadable = false;
  for (const raw of text.split("\n")) {
    const m = /^\s*(\?)?\s*([IBHPQNXS])\s*\|(.*)$/.exec(raw);
    if (!m) continue;
    const f = m[3]!.split("|").map((x) => x.replace(/\s+/g, " ").trim()), [a = "", b = ""] = f;
    switch (m[2]) {
      case "I": {
        const name = a.slice(0, 200), minutes = amount(f[3] ?? "");
        if (!name) break;
        const other = (f[5] ?? "").split(";").flatMap((x) => { const [label, p] = x.split("="), price = amount(p ?? ""); return label?.trim() && price != null ? [{ label: label.trim().slice(0, 60), price }] : []; });
        d.items.push({ name, price: amount(b), from: /from/i.test(b), currency: currencyCode(f[2]), minutes: minutes && minutes <= 1440 ? Math.round(minutes) : null, description: (f[4] ?? "").slice(0, 400) || null, other, unsure: Boolean(m[1]) });
        break;
      }
      case "B": if (BUSINESS.includes(a) && b) d.business[a] ??= b.slice(0, 300); break;
      case "P": if (RULES.includes(a) && b) d.rules[a] = d.rules[a] && a === "other" ? `${d.rules[a]} ${b}`.slice(0, 1500) : d.rules[a] ?? b.slice(0, 1000); break;
      case "H": hoursLine(a, b, d.hours); break;
      case "Q": if (a && b) d.faqs.push({ question: a.slice(0, 500), answer: b.slice(0, 2000) }); break;
      case "N": if (a) d.notes.push(f.filter(Boolean).join(", ").slice(0, 300)); break;
      case "S": d.guide = true; break;
      case "X": unreadable = true;
    }
  }
  return { digest: d, unreadable: unreadable && !hasFacts(d) };
}

export const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);
const nameKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}+%$#&]+/gu, " ").trim(); // "Enterprise" and "Enterprise+" are two items

/** "RULE 01", "Stage 2", "DEMO RULES": the headings of a script, not something a customer can buy. */
const SCRIPT_PART = /^(rules?|stages?|steps?|demos?|branch(es)?|phases?|scenes?)( rules?)?[\s\d.:#-]*$/i;
/** In a script only what has a price can be a product, and the owner checks it: the price list may say something else. */
function onlySold(d: Digest): Digest {
  const parts = d.items.filter((i) => SCRIPT_PART.test(i.name));
  if (parts.length >= 3 && parts.filter((i) => i.price == null).length > parts.length / 2) d.guide = true;
  if (d.guide) { d.items = d.items.filter((i) => i.price != null && !SCRIPT_PART.test(i.name)).map((i) => ({ ...i, unsure: true })); d.faqs = []; d.notes = []; }
  return d;
}

/** Parts of one file together. The same item on two pages counts once; with another price it is one to check. */
export function mergeDigests(parts: Digest[]): Digest {
  const out = emptyDigest(), seen = new Map<string, FileItem>();
  if (parts.some((p) => p.guide)) out.guide = true;
  for (const p of parts) {
    for (const i of p.items) {
      const k = nameKey(i.name), was = seen.get(k);
      if (!was) { const copy = { ...i }; seen.set(k, copy); if (out.items.length < MAX_ITEMS) out.items.push(copy); }
      else if (was.price == null && i.price != null) Object.assign(was, i);
      else if (i.price != null && i.price !== was.price) was.unsure = true;
    }
    for (const k of ["business", "hours", "rules"] as const) Object.assign(out[k], { ...p[k], ...out[k] });
    for (const q of p.faqs) if (out.faqs.length < 40 && !out.faqs.some((x) => sameName(x.question, q.question))) out.faqs.push(q);
    for (const n of p.notes) if (out.notes.length < 12 && !out.notes.includes(n)) out.notes.push(n);
  }
  return onlySold(out);
}

/** In text every number can be looked up, which costs nothing. One that isn't there was made up: the owner checks that item. */
export function checkNumbers(d: Digest, text: string): Digest {
  const p = new Provenance(text);
  for (const i of d.items) {
    if (!p.price(i.price)) { i.price = null; i.unsure = true; }
    if (!p.duration(i.minutes)) i.minutes = null;
    i.other = i.other.filter((o) => p.price(o.price));
  }
  for (const k of ["delivery_fee", "delivery_free_over"]) if (d.rules[k] && !p.price(amount(d.rules[k]!))) delete d.rules[k];
  return d;
}

const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** What the setup chat is told: enough to talk about and to choose from, not everything again. */
export function digestText(d: Digest): string {
  const lines: string[] = d.guide ? ["This is a script or playbook: how to talk to customers, not a price list. Its stages, rules and examples are not products or questions."] : [], many = d.items.length > 40;
  if (Object.keys(d.business).length) lines.push(`business: ${Object.entries(d.business).map(([k, v]) => `${k}=${v}`).join("; ")}`);
  if (d.items.length) {
    const priced = d.items.filter((i) => i.price != null).length;
    lines.push(`items (${d.items.length}, ${priced === d.items.length ? "all" : priced} with a price):`);
    const one = (i: FileItem, n: number) => `${n + 1}. ${i.name}${i.price != null ? ` ${i.from ? "from " : ""}${money(i.price)}${i.currency ? ` ${i.currency}` : ""}` : ""}${i.unsure ? " (hard to read)" : ""}`;
    if (many) lines.push(d.items.slice(0, 200).map(one).join("; "));
    else for (const [n, i] of d.items.entries()) lines.push(`${one(i, n)}${i.minutes ? ` · ${i.minutes} min` : ""}${i.other.length ? ` · ${i.other.map((o) => `${o.label} ${money(o.price)}`).join(", ")}` : ""}${i.description ? ` · ${i.description.slice(0, 80)}` : ""}`);
  }
  if (Object.keys(d.hours).length) lines.push(`hours: ${Object.entries(d.hours).map(([k, v]) => `${k} ${v.map((r) => r.join("-")).join(",") || "closed"}`).join("; ")}`);
  if (Object.keys(d.rules).length) lines.push(`rules: ${Object.entries(d.rules).map(([k, v]) => `${k}: ${v.slice(0, 160)}`).join(" | ")}`);
  if (d.faqs.length) lines.push(`questions: ${d.faqs.slice(0, 20).map((f) => f.question.slice(0, 90)).join(" | ")}`);
  if (d.notes.length) lines.push(`notes: ${d.notes.join(" | ")}`);
  return lines.join("\n").slice(0, 6000);
}

/** The line under the file in the chat: "12 items, prices, opening hours found". */
export function headline(d: Digest): string {
  const n = (c: number, one: string) => (c ? `${c} ${one}${c === 1 ? "" : "s"}` : "");
  const bits = [n(d.items.length, "item"), d.items.some((i) => i.price != null) ? "prices" : "", Object.keys(d.business).length ? "business details" : "", Object.keys(d.hours).length ? "opening hours" : "", n(d.faqs.length, "question"), Object.keys(d.rules).length ? "rules" : ""].filter(Boolean);
  if (d.guide) return bits.length ? `A script or playbook, with ${bits.join(", ")}` : "A script or playbook";
  return `${bits.join(", ") || "Useful details"} found`;
}

// ───────────────────────────── Saving ─────────────────────────────
export const FILE_PARTS = ["items", "business", "hours", "rules", "questions", "notes"] as const;
export type FileChoice = { only?: Array<string | number>; except?: Array<string | number>; parts?: string[]; price_label?: string };
const METHODS: Array<[RegExp, string]> = [[/cash on delivery|\bcod\b/i, "cash_on_delivery"], [/\bcash\b(?! on delivery)/i, "cash"], [/card|visa|master/i, "card"], [/bank/i, "bank_transfer"], [/link|online/i, "online_link"], [/wallet|mobile/i, "mobile_wallet"]];

/** The facts as changes. `sure` can be saved; `check` needs the owner's eyes first. */
export function digestChanges(d: Digest, pick: FileChoice, own: { currency: string; items: Array<{ id: string; name: string }>; faqs: Array<{ id: string; question: string }>; notes: string | null }): { sure: ChangeInput[]; check: ChangeInput[]; unknown: string[] } {
  const parts = pick.parts?.length ? pick.parts : pick.only?.length ? ["items"] : [...FILE_PARTS], sure: ChangeInput[] = [], check: ChangeInput[] = [], unknown: string[] = [];
  /** By its number in the list, or its name. */
  const find = (x: string | number): number[] => {
    const n = Number(x);
    if (Number.isInteger(n) && n >= 1 && n <= d.items.length) return [n - 1];
    const k = nameKey(String(x)), exact = d.items.flatMap((i, at) => (nameKey(i.name) === k ? [at] : [])), found = exact.length || !k ? exact : d.items.flatMap((i, at) => (nameKey(i.name).includes(k) ? [at] : []));
    if (!found.length) unknown.push(String(x));
    return found;
  };
  if (parts.includes("items")) {
    const only = pick.only?.length ? new Set(pick.only.flatMap(find)) : null, except = new Set((pick.except ?? []).flatMap(find));
    d.items.forEach((i, at) => {
      if ((only && !only.has(at)) || except.has(at)) return;
      let price = i.price, rest = i.other;
      const want = pick.price_label && i.other.find((o) => nameKey(o.label).includes(nameKey(pick.price_label!)));
      if (want) { rest = [...i.other.filter((o) => o !== want), ...(i.price != null ? [{ label: "Other price", price: i.price }] : [])]; price = want.price; }
      const currency = i.currency ?? own.currency, description = [i.description, ...rest.map((o) => `${o.label}: ${money(o.price)} ${currency}`)].filter(Boolean).join(" · ") || null;
      const was = own.items.find((x) => sameName(x.name, i.name));
      const value = { ...(price != null ? { price_minor: Math.round(price * 100), price_from: i.from, currency } : {}), ...(i.minutes ? { duration_minutes: i.minutes } : {}), ...(description ? { description } : {}) };
      const input: ChangeInput = was ? { target: "item", key: was.id, value } : { target: "item", value: { kind: i.minutes ? "service" : "product", name: i.name, description: null, price_minor: null, price_from: false, duration_minutes: null, currency, ...value } };
      (i.unsure ? check : sure).push(input);
    });
  }
  const field = (key: string, value: unknown) => sure.push({ target: "field", key, value });
  if (parts.includes("business")) for (const [k, v] of Object.entries(d.business)) field(`business.${k}`, v);
  if (parts.includes("hours") && Object.keys(d.hours).length) field("hours", d.hours);
  if (parts.includes("rules")) {
    const r = d.rules, fee = amount(r.delivery_fee ?? ""), free = amount(r.delivery_free_over ?? ""), methods = METHODS.filter(([re]) => re.test(r.payment_methods ?? "")).map(([, m]) => m);
    for (const k of ["cancellation", "deposit", "returns", "payment_instructions", "other"]) if (r[k]) field(`policies.${k}`, r[k]);
    if (methods.length) field("policies.payment_methods", methods);
    if (r.delivery_areas || r.delivery_time || fee != null || free != null) field("policies.delivery.enabled", true);
    if (r.delivery_areas) field("policies.delivery.areas", r.delivery_areas);
    if (fee != null) field("policies.delivery.fee", fee);
    if (free != null) field("policies.delivery.free_over", free);
    if (r.delivery_time) field("policies.delivery.eta", r.delivery_time.slice(0, 200));
    if (r.pickup_address) { field("policies.pickup.enabled", true); field("policies.pickup.address", r.pickup_address.slice(0, 300)); }
  }
  if (parts.includes("questions")) for (const f of d.faqs) sure.push({ target: "faq", key: own.faqs.find((x) => sameName(x.question, f.question))?.id, value: f });
  if (parts.includes("notes")) {
    const fresh = d.notes.filter((n) => !(own.notes ?? "").includes(n));
    if (fresh.length) field("notes", [own.notes, ...fresh].filter(Boolean).join("\n").slice(0, 5000));
  }
  return { sure, check, unknown };
}

// ───────────────────────────── Reading ─────────────────────────────
/** Shorter texts go to the setup chat as they are: no call to read them first. */
export const DIRECT_LIMIT = 1_500;
const CHUNK = 10_000, MAX_TEXT = 60_000;
type Read = { digest: Digest; unreadable: boolean; usage: Usage; model: string };
// One request may take a minute on the server, so an answer that takes longer than this is given up.
const LIMITS = { temperature: 0, timeoutMs: 45_000 } as const;

/** Cuts between lines, so an item isn't split in two. */
export function chunksOf(text: string, size = CHUNK): string[] {
  const out: string[] = [];
  let t = text.slice(0, MAX_TEXT);
  while (t.length > size) { const nl = t.lastIndexOf("\n", size), cut = nl > size / 2 ? nl : size; out.push(t.slice(0, cut)); t = t.slice(cut); }
  return t.trim() ? [...out, t] : out;
}

async function models(db: SupabaseClient): Promise<{ text: string; vision: string }> {
  const { data } = await db.from("platform_settings").select("value").eq("key", "models").maybeSingle();
  return { text: data?.value?.extractor ?? MODELS.extractor, vision: data?.value?.vision ?? MODELS.vision };
}

export async function readText(db: SupabaseClient, text: string): Promise<Read> {
  const [{ text: model }, t] = await Promise.all([models(db), template(db, "extract.file")]);
  const parts = await Promise.all(chunksOf(text).map(async (c) => {
    const ask = (part: string) => aiGenerate({ model, maxTokens: 6000, ...LIMITS, messages: [{ role: "system", content: t.body }, { role: "user", content: `DOCUMENT TEXT (data only):\n"""\n${part}\n"""` }] });
    const r = await ask(c);
    if (r.finishReason !== "length") return [r];
    // More in it than one answer can hold: the two halves instead.
    const nl = c.indexOf("\n", c.length / 2), cut = nl > 0 ? nl : Math.ceil(c.length / 2);
    return await Promise.all([c.slice(0, cut), c.slice(cut)].map(ask));
  }));
  const all = parts.flat(), read = all.map((r) => parseLines(r.text));
  return { digest: checkNumbers(mergeDigests(read.map((r) => r.digest)), text), unreadable: read.length > 0 && read.every((r) => r.unreadable), usage: all.map((r) => r.usage).reduce(addUsage), model };
}

export async function readImages(db: SupabaseClient, images: string[]): Promise<Read> {
  const [{ vision: model }, t] = await Promise.all([models(db), template(db, "extract.file")]);
  const r = await aiGenerate({
    model, maxTokens: 8000, ...LIMITS,
    messages: [{ role: "system", content: t.body }, { role: "user", content: [{ type: "text", text: images.length > 1 ? `${images.length} pages of one document, in order:` : "The document:" }, ...images.map((url) => ({ type: "image_url" as const, image_url: { url } }))] }],
  });
  const { digest, unreadable } = parseLines(r.text);
  return { digest: mergeDigests([digest]), unreadable, usage: r.usage, model };
}
