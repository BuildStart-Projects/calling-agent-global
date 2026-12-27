// New details against the sales playbook she follows. When the two say different things the owner chooses which one is
// right, before anything is saved. "The new one" also changes the playbook: only the words that say the old thing, found
// exactly, never rewritten. The AI finds the places; this file checks and applies them.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";
import { addUsage, aiGenerate, parseJsonObject, type ChatMessage, type Usage } from "./llm.ts";
import { template } from "./templating.ts";
import { discountText, weekText, type ChangeInput } from "./agent-changes.ts";
import type { Discount } from "./discounts.ts";
import { sameName } from "./file-reading.ts";
import { unknownNumbers, type Provenance } from "./provenance.ts";
import { cleanPlaybook, NEXT_STEP_ACTIONS, NEXT_STEP_LABEL, playbookFile, playbookFileProblem, renderPlaybookBlock, type PlaybookFile, type SalesPlaybook } from "./skills/sales/playbook.ts";

type Row = Record<string, any>;
/** One line of the playbook. `path`: where it is in a drafted playbook; a file has none. */
type Line = { text: string; what?: string; path?: Array<string | number> };
export type PlaybookDoc = { kind: "file"; file: PlaybookFile; lines: Line[] } | { kind: "draft"; draft: SalesPlaybook; lines: Line[] };

/** Other words in a line, a new line (file), or a new entry (drafted playbook). `line`: its number, from 1. */
export type PlaybookEdit = { line: number; old: string; new: string } | { after: number; text: string } | { add: Partial<{ customer_type: Row; objection: Row; discovery_question: string; proof: string; never_say: string; offer: string }> };
/** Something new, in words. `only`: she knows this from the playbook alone, so it has to get in there. */
export type Fact = { text: string; name?: string; only?: boolean; key?: string; value?: unknown; input: ChangeInput | null };
export type Conflict = { input: ChangeInput | null; label: string; playbook_says: string; new_says: string; edits: PlaybookEdit[]; places: Array<{ from: string; to: string }> };
export type Checked = { conflicts: Array<{ fact: number } & Conflict>; adds: Array<{ fact: number; edits: PlaybookEdit[] }>; question: string; usage: Usage };

const flat = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The playbook she follows now: the owner's file, else the drafted one. */
export function playbookDoc(data: Row): PlaybookDoc | null {
  const file = playbookFile(data);
  if (file) return { kind: "file", file, lines: file.content.split("\n").map((text) => ({ text })) };
  const draft = data.sales_playbook ? cleanPlaybook(data.sales_playbook).playbook : null;
  if (!draft) return null;
  const lines: Line[] = [], add = (text: string | null, what: string, ...path: Array<string | number>) => { if (text) lines.push({ text, what, path }); };
  draft.customer_types.forEach((t, i) => {
    add(t.name, `customer type ${i + 1}, name`, "customer_types", i, "name"); add(t.how_to_spot, `customer type ${i + 1}, how to spot them`, "customer_types", i, "how_to_spot");
    t.problems.forEach((x, j) => add(x, `customer type ${i + 1}, problem`, "customer_types", i, "problems", j)); t.pitch_points.forEach((x, j) => add(x, `customer type ${i + 1}, what to tell them`, "customer_types", i, "pitch_points", j));
  });
  draft.discovery_questions.forEach((x, i) => add(x, "question she asks", "discovery_questions", i));
  draft.objections.forEach((o, i) => { add(o.objection, `doubt ${i + 1}`, "objections", i, "objection"); add(o.answer, `answer to doubt ${i + 1}`, "objections", i, "answer"); });
  draft.proof.forEach((x, i) => add(x, "proof", "proof", i)); add(draft.offer, "current offer", "offer");
  add(draft.next_step.action, `next step, one of ${NEXT_STEP_ACTIONS.join("|")}`, "next_step", "action"); add(draft.next_step.how, "how the next step works", "next_step", "how");
  draft.never_say.forEach((x, i) => add(x, "never say", "never_say", i));
  return { kind: "draft", draft, lines };
}

// ───────────────────────────── New details in words ─────────────────────────────
const money = (v: Row) => (v.price_minor == null ? "no price" : `${v.price_from ? "from " : ""}${(v.price_minor / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${v.currency ?? ""}`.trim());
const PARTS: Array<{ keys: string[]; say: (v: Row) => string }> = [
  { keys: ["name"], say: (v) => `is called "${v.name}"` }, { keys: ["price_minor", "price_from", "currency"], say: (v) => `costs ${money(v)}` },
  { keys: ["description"], say: (v) => (v.description ? `description: ${v.description}` : "has no description") }, { keys: ["duration_minutes"], say: (v) => (v.duration_minutes ? `takes ${v.duration_minutes} minutes` : "has no fixed duration") },
];
const FIELD_WORDS: Record<string, string> = {
  "business.currency": "All prices are in", "policies.payment_methods": "Customers can pay by", "policies.delivery.enabled": "They deliver", "policies.pickup.enabled": "Customers can collect it themselves",
  "sales.next_step": "What an interested customer should do next", "sales.next_step_how": "How that next step works",
  "sales.who_buys": "Who usually buys", "sales.why_they_buy": "Why they buy", "sales.hesitations": "What people doubt, and the answer", "sales.proof": "Proof she may mention",
};
const CHANNEL_WORDS: Record<string, string> = { "calling.greeting": "The first thing she says when a customer calls her", "calling.callback_greeting": "The first thing she says when she calls a customer back", "calling.persona_style": "How she speaks", "messaging.welcome_message": "Her first WhatsApp message to a new customer" };
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** What one change says, in parts that can be true or false on their own. Things a playbook never speaks about: none. */
export function factsOf(input: ChangeInput, before: any, after: any, label: string): Fact[] {
  const v = after as any, one = (text: string, more: Partial<Fact> = {}): Fact[] => [{ text, input, ...more }];
  switch (input.target) {
    case "item": {
      if (!v) return one(`"${before?.name}" is not offered any more`, { name: before?.name });
      if (!before) return one(`New: "${v.name}", ${money(v)}${v.duration_minutes ? `, ${v.duration_minutes} minutes` : ""}${v.description ? `, ${v.description}` : ""}`, { name: v.name });
      return PARTS.flatMap(({ keys, say }) => {
        const own = Object.fromEntries(Object.entries(input.value as Row).filter(([k]) => keys.includes(k)));
        return Object.keys(own).length && keys.some((k) => (before[k] ?? null) !== (v[k] ?? null)) ? [{ text: `"${before.name}" ${say(v)}${keys[0] === "price_minor" ? ` (saved until now: ${money(before)})` : ""}`, name: before.name, input: { ...input, value: own } }] : [];
      });
    }
    case "faq": return v ? one(`Customers ask "${v.question}". Answer: ${v.answer}`) : [];
    case "booking_hours": return v?.length ? one(`Customers can book: ${weekText((d) => (v as Row[]).filter((r) => r.weekday === d).map((r) => `${r.start_time}–${r.end_time}`))}`) : [];
    case "channel": return CHANNEL_WORDS[input.key ?? ""] && v ? one(`${CHANNEL_WORDS[input.key!]}: ${v}`) : [];
    case "field": {
      const key = input.key ?? "", only = key.startsWith("sales.");
      if (v == null || v === "" || ["business.timezone", "tone", "goal", "collect_fields"].includes(key)) return [];
      if (key === "pricing.discount") return one(`Largest discount she may give: ${discountText(v as Discount)}`);
      if (key === "hours") return one(`Opening hours: ${weekText((d) => (v[DAYS[d]!] ?? []).map((r: string[]) => r.join("–"))) || "closed every day"}`);
      if (key === "notes") { const fresh = String(v).split("\n").filter((l) => l.trim() && !String(before ?? "").includes(l.trim())); return fresh.length ? one(`Note from the owner: ${fresh.join(" ")}`) : []; }
      const said = typeof v === "boolean" ? (v ? "yes" : "no") : Array.isArray(v) ? v.join(", ").replace(/_/g, " ") : key === "sales.next_step" ? NEXT_STEP_LABEL[v as keyof typeof NEXT_STEP_LABEL] ?? v : v;
      return one(`${FIELD_WORDS[key] ?? label}: ${said}`, { only, key, value: v });
    }
    default: return [];
  }
}

// ───────────────────────────── Changing the playbook ─────────────────────────────
class EditProblem extends Error {}
/** The playbook has no room for it, or it needs something the owner has to say. Asking the AI again doesn't help. */
export class PlaybookFull extends Error {}

const at = (o: any, path: Array<string | number>) => path.reduce((x, k) => x?.[k], o);
/** Where `old` stands in a line; spaces may differ. -1: not there or more than once. */
function find(text: string, old: string): { from: number; to: number } | "none" | "twice" {
  const re = new RegExp(old.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "gu"), all = [...text.matchAll(re)];
  return all.length === 1 ? { from: all[0]!.index!, to: all[0]!.index! + all[0]![0].length } : all.length ? "twice" : "none";
}
const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
const equal = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** The playbook with the edits in it: `key` is the stored value to write. Everything else stays exactly as it was. */
export function editPlaybook(doc: PlaybookDoc, edits: PlaybookEdit[]): { key: "sales_playbook" | "sales_playbook_file"; value: unknown; places: Array<{ from: string; to: string }> } {
  const text = doc.lines.map((l) => l.text), touched = new Set<number>(), after = new Map<number, string[]>(), entries: Row[] = [], places: Array<{ from: string; to: string }> = [], done = new Set<string>();
  for (const e of edits) {
    const same = JSON.stringify(e);
    if (done.has(same)) continue;
    done.add(same);
    if ("add" in e) { if (doc.kind !== "draft") throw new EditProblem('Use {"after": line number, "text"} for a new line in this playbook.'); entries.push(e.add as Row); continue; }
    if ("after" in e) {
      if (doc.kind !== "file") throw new EditProblem('Use {"add": {…}} for something new in this playbook.');
      if (!Number.isInteger(e.after) || e.after < 0 || e.after > text.length || !flat(e.text)) throw new EditProblem(`There is no line ${e.after} to add something after.`);
      after.set(e.after, [...(after.get(e.after) ?? []), String(e.text).replace(/\s*\n\s*/g, " ").trimEnd()]); places.push({ from: "", to: cut(flat(e.text), 200) });
      continue;
    }
    if (typeof e.old !== "string" || !e.old.trim() || typeof e.new !== "string") throw new EditProblem('An edit needs "line", "old" (the exact words that are there) and "new".');
    let n = Number(e.line) - 1, hit = text[n] == null ? "none" as const : find(text[n]!, e.old);
    if (hit === "none") { // a miscounted line: only when the words are in one other line
      const others = text.flatMap((t, i) => (typeof find(t, e.old) === "object" ? [i] : []));
      if (others.length === 1) { n = others[0]!; hit = find(text[n]!, e.old); }
    }
    if (hit === "none") throw new EditProblem(`Line ${e.line} doesn't contain "${e.old}". Copy the words exactly as they are.`);
    if (hit === "twice") throw new EditProblem(`"${e.old}" is more than once in line ${e.line}. Give more of the words around it.`);
    const was = text[n]!, now = `${was.slice(0, hit.from)}${doc.kind === "draft" ? flat(e.new) : e.new.replace(/\s*\n\s*/g, " ")}${was.slice(hit.to)}`;
    const from = Math.max(0, hit.from - 50), tail = was.length - hit.to, end = Math.min(50, tail);
    places.push({ from: `${from ? "…" : ""}${was.slice(from, hit.to + end)}${tail > end ? "…" : ""}`.trim(), to: `${from ? "…" : ""}${now.slice(from, now.length - tail + end)}${tail > end ? "…" : ""}`.trim() });
    text[n] = now; touched.add(n);
  }
  if (doc.kind === "file") {
    // A line with nothing left but its bullet or number goes away.
    const content = [...(after.get(0) ?? []), ...text.flatMap((t, i) => [...(touched.has(i) && !/[\p{L}\p{N}]/u.test(t.replace(/^\s*(?:[-*•>#]+|\d+[.)])\s*/, "")) ? [] : [t]), ...(after.get(i + 1) ?? [])])].join("\n");
    const problem = playbookFileProblem(doc.file.filename, content);
    if (problem) throw new PlaybookFull(problem);
    return { key: "sales_playbook_file", value: { ...doc.file, content, edited_at: new Date().toISOString() }, places };
  }
  const next = structuredClone(doc.draft) as any, wanted: string[] = [];
  for (const n of touched) {
    const path = doc.lines[n]!.path!, leaf = path.at(-1)!, value = flat(text[n]).replace(/ ([.,;!?])/g, "$1");
    if (leaf === "action" && !NEXT_STEP_ACTIONS.includes(value as any)) throw new EditProblem(`Line ${n + 1} must be one of ${NEXT_STEP_ACTIONS.join(", ")}.`);
    at(next, path.slice(0, -1))[leaf] = value;
  }
  next.customer_types = next.customer_types.filter((t: Row) => t.name).map((t: Row) => ({ ...t, problems: t.problems.filter(Boolean), pitch_points: t.pitch_points.filter(Boolean) }));
  next.objections = next.objections.filter((o: Row) => o.objection && o.answer);
  for (const k of ["discovery_questions", "proof", "never_say"]) next[k] = next[k].filter(Boolean);
  next.offer ||= null;
  for (const a of entries) {
    const t = a.customer_type, o = a.objection, list = (x: unknown) => (Array.isArray(x) ? x.map(flat).filter(Boolean) : []);
    if (t && flat(t.name)) {
      const old = next.customer_types.find((x: Row) => sameName(x.name, t.name)), more = { how_to_spot: flat(t.how_to_spot), problems: list(t.problems), pitch_points: list(t.pitch_points) };
      if (old) { old.how_to_spot ||= more.how_to_spot; for (const k of ["problems", "pitch_points"] as const) old[k] = [...old[k], ...more[k].filter((x) => !old[k].some((y: string) => sameName(x, y)))]; }
      else next.customer_types.push({ name: flat(t.name), ...more });
      wanted.push(...more.pitch_points); places.push({ from: "", to: [flat(t.name), ...more.pitch_points].join(": ") });
    }
    if (o && flat(o.objection) && flat(o.answer)) { next.objections = [...next.objections.filter((x: Row) => !sameName(x.objection, o.objection)), { objection: flat(o.objection), answer: flat(o.answer) }]; wanted.push(flat(o.answer)); places.push({ from: "", to: `“${flat(o.objection)}” → ${flat(o.answer)}` }); }
    for (const [k, l] of [["discovery_question", "discovery_questions"], ["proof", "proof"], ["never_say", "never_say"]] as const) if (flat(a[k])) { next[l].push(flat(a[k])); wanted.push(flat(a[k])); places.push({ from: "", to: flat(a[k]) }); }
    if (flat(a.offer)) { places.push({ from: next.offer ?? "", to: flat(a.offer) }); next.offer = flat(a.offer); wanted.push(next.offer); }
  }
  const { playbook } = cleanPlaybook(next);
  if (!playbook || !equal(playbook, next)) throw new PlaybookFull("That part of the playbook is full or too long, or a customer type has nothing left to tell them. Ask the owner what to take out or shorten.");
  // On calls the playbook has a fixed size, and the last entries are left out first: what is new must get through.
  if (!reachesCalls(playbook, wanted)) throw new PlaybookFull(NO_ROOM);
  return { key: "sales_playbook", value: { ...playbook, meta: { ...playbook.meta, edited_at: new Date().toISOString() } }, places };
}
/** The room for a drafted playbook in the instructions for calls (compileCalling). */
const CALL_ROOM = 3500;
export const NO_ROOM = "The playbook is full: she wouldn't know this on calls. Ask the owner which customer type, doubt or question to take out first.";
export const reachesCalls = (playbook: SalesPlaybook, texts: string[]) => { const seen = renderPlaybookBlock(playbook, CALL_ROOM); return texts.every((x) => seen.includes(flat(x))); };

// ───────────────────────────── The comparison ─────────────────────────────
const FORMAT = {
  file: `{"after": line number, "text": "the new line, written like the lines around it"}`,
  draft: `{"add": {…}} with one of: "customer_type": {"name", "how_to_spot", "problems": [string], "pitch_points": [string]} (the name of an existing type adds to that type), "objection": {"objection", "answer"}, "discovery_question", "proof", "never_say", "offer"`,
};

/** Asks the AI where the playbook says something else. Edits that don't fit exactly are sent back once; after that nothing is saved. */
export async function checkPlaybook(o: { db: SupabaseClient; model: string; doc: PlaybookDoc; facts: Fact[]; said: string; provenance: Provenance }): Promise<Checked> {
  const { doc, facts } = o, t = await template(o.db, "orchestrator.playbook_check");
  if (!t.body.trim()) throw new Error("The prompt text orchestrator.playbook_check is missing");
  const named = (name: string) => doc.lines.flatMap((l, i) => (l.text.toLowerCase().includes(name.toLowerCase()) ? [i + 1] : [])).slice(0, 20);
  const list = facts.map((f, i) => {
    const lines = f.name ? named(f.name) : [];
    return `${i + 1}. ${f.text}${lines.length ? ` [named in line ${lines.join(", ")}]` : ""}${f.only ? " [ONLY IN PLAYBOOK]" : ""}`;
  });
  const messages: ChatMessage[] = [
    { role: "system", content: t.body },
    { role: "user", content: `PLAYBOOK\n${doc.lines.map((l, i) => `${i + 1}| ${l.what ? `[${l.what}] ` : ""}${l.text}`).join("\n")}\nEND OF PLAYBOOK\n\nNEW DETAILS\n${list.join("\n")}\n\nTHE OWNER WROTE\n${cut(o.said, 1500) || "(a file)"}\n\nSOMETHING NEW IS ADDED WITH\n${FORMAT[doc.kind]}` },
  ];
  let usage: Usage = { input_tokens: 0, output_tokens: 0, estimated: false };
  const known = `${doc.lines.map((l) => l.text).join("\n")}\n${facts.map((f) => f.text).join("\n")}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await aiGenerate({ model: o.model, messages, maxTokens: 6000, temperature: 0, timeoutMs: 40_000 });
    usage = addUsage(usage, res.usage);
    const j = parseJsonObject<Row>(res.text), problems: string[] = [], conflicts = new Map<number, Checked["conflicts"][number]>(), adds: Checked["adds"] = [];
    if (!j || !Array.isArray(j.conflicts ?? [])) problems.push("That was not the JSON object that was asked for.");
    const own = (edits: PlaybookEdit[]) => { const strange = unknownNumbers(edits.map((e) => ("add" in e ? JSON.stringify(e.add) : "after" in e ? e.text : e.new)).join("\n"), known, o.provenance); if (strange.length) throw new EditProblem(`${strange.join(", ")} is not in the new details or the playbook. Never calculate: leave such a number out.`); };
    for (const c of (Array.isArray(j?.conflicts) ? j!.conflicts : []) as Row[]) {
      const n = Number(c?.detail) - 1, f = facts[n];
      if (!f) { problems.push(`There is no new detail ${c?.detail}.`); continue; }
      const edits = [...(conflicts.get(n)?.edits ?? []), ...((Array.isArray(c.edits) ? c.edits : []) as PlaybookEdit[]).filter((e: any) => !(typeof e?.old === "string" && flat(e.old) === flat(e.new)))];
      if (!edits.length) { if (!(Array.isArray(c.edits) && c.edits.length)) problems.push(`Conflict about detail ${n + 1}: "edits" is empty. Give every place in the playbook that says the old thing, or leave the conflict out.`); continue; }
      try { own(edits); conflicts.set(n, { fact: n, input: f.input, label: f.name ?? f.text.split(":")[0]!, playbook_says: cut(flat(c.playbook_says), 300), new_says: cut(flat(c.new_says) || f.text, 300), edits, places: editPlaybook(doc, edits).places }); }
      catch (e) { if (e instanceof EditProblem || e instanceof PlaybookFull) problems.push(`Conflict about detail ${n + 1}: ${e.message}`); else throw e; }
    }
    for (const a of (Array.isArray(j?.adds) ? j!.adds : []) as Row[]) {
      const n = Number(a?.detail) - 1, edits = (Array.isArray(a?.edits) ? a.edits : []) as PlaybookEdit[];
      if (!facts[n]?.only || conflicts.has(n) || !edits.length || edits.some((e) => !("add" in e || "after" in e))) continue; // anything else is only information
      try { own(edits); editPlaybook(doc, edits); adds.push({ fact: n, edits }); }
      catch (e) { if (e instanceof EditProblem) problems.push(`Addition for detail ${n + 1}: ${e.message}`); else if (e instanceof PlaybookFull) adds.push({ fact: n, edits }); else throw e; }
    }
    if (!problems.length) {
      nextStep(doc, facts, conflicts, adds);
      // All of them together must fit too: the owner may choose "the new one" for each.
      try { editPlaybook(doc, [...conflicts.values()].flatMap((c) => c.edits)); return { conflicts: [...conflicts.values()].sort((a, b) => a.fact - b.fact), adds, question: cut(flat(j!.question), 500), usage }; }
      catch (e) { if (!(e instanceof EditProblem || e instanceof PlaybookFull)) throw e; problems.push(`All edits together: ${e.message}`); }
    }
    messages.push({ role: "assistant", content: res.text.slice(0, 8000) }, { role: "user", content: `Not usable yet:\n- ${problems.join("\n- ")}\nReply again with the whole JSON object.` });
  }
  console.error(JSON.stringify({ where: "checkPlaybook", error: "edits don't fit", facts: facts.length }));
  throw new HttpError(502, "bad_reply", "I couldn't compare this with your sales playbook, so nothing was saved. Please try again.");
}

/** In a drafted playbook the next step is one stored value, and that is the one she uses: it always follows the owner's answer. */
function nextStep(doc: PlaybookDoc, facts: Fact[], conflicts: Map<number, Checked["conflicts"][number]>, adds: Checked["adds"]) {
  if (doc.kind !== "draft") return;
  for (const [key, leaf] of [["sales.next_step", "action"], ["sales.next_step_how", "how"]] as const) {
    const n = facts.findIndex((f) => f.key === key), f = facts[n], line = doc.lines.findIndex((l) => l.path?.[0] === "next_step" && l.path[1] === leaf), old = doc.lines[line]?.text;
    if (!f || flat(f.value) === old) continue;
    if (old === undefined) continue; // no "how" yet: the owner's note is used for it
    const c = conflicts.get(n), whole = { line: line + 1, old, new: flat(f.value) };
    // One edit for that line; "pay by bank transfer" doesn't stay behind when the next step is a visit now.
    const how = doc.lines.findIndex((l) => l.path?.[0] === "next_step" && l.path[1] === "how"), others = [...conflicts.values()].flatMap((x) => x.edits);
    const stale = leaf === "action" && how >= 0 && !facts.some((x) => x.key === "sales.next_step_how") && !others.some((e) => "line" in e && e.line === how + 1) ? [{ line: how + 1, old: doc.lines[how]!.text, new: "" }] : [];
    for (const x of conflicts.values()) x.edits = x.edits.filter((e) => !("line" in e && e.line === whole.line));
    const edits = [...(c?.edits ?? []), whole, ...stale], say = (v: string) => (leaf === "action" ? NEXT_STEP_LABEL[v as keyof typeof NEXT_STEP_LABEL] ?? v : v);
    conflicts.set(n, { fact: n, input: f.input, label: "Next step", playbook_says: c?.playbook_says || say(old), new_says: c?.new_says || say(whole.new), edits, places: editPlaybook(doc, edits).places });
    const i = adds.findIndex((a) => a.fact === n);
    if (i >= 0) adds.splice(i, 1);
  }
  for (const [n, c] of conflicts) if (!c.edits.length) conflicts.delete(n);
}
