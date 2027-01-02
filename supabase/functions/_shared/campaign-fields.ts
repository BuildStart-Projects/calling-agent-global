// What a campaign finds out on every call: the columns of its results table. The script writer suggests them, the owner
// confirms them, the calling agent asks for them, and after each call saveAnswers (campaign-results.ts) keeps the answers.

const TYPES = { yes_no: "yes or no", date_time: "exact date and time", date: "exact date", number: "number", text: "" } as const;
export type CollectType = keyof typeof TYPES;
export type CollectField = { key: string; label: string; type: CollectType };
const MAX_FIELDS = 8;

/** The saved or suggested list, cleaned. Campaigns written before columns had types hold plain words ("Vehicle number"). */
export function collectFields(raw: unknown): CollectField[] {
  const out: CollectField[] = [], seen = new Set<string>();
  for (const [i, x] of (Array.isArray(raw) ? raw : []).entries()) {
    const o = (typeof x === "string" ? { label: x, key: `f${i + 1}` } : x ?? {}) as Record<string, unknown>;
    const label = typeof o.label === "string" ? o.label.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    if (!label || out.length >= MAX_FIELDS) continue;
    let key = typeof o.key === "string" && /^[a-z0-9_]{1,40}$/i.test(o.key) ? o.key : "";
    if (!key || seen.has(key)) key = `c${crypto.randomUUID().slice(0, 8)}`;
    seen.add(key);
    out.push({ key, label, type: typeof o.type === "string" && Object.hasOwn(TYPES, o.type) ? o.type as CollectType : "text" });
  }
  return out;
}

/** The list as the calling agent reads it. */
export const collectLines = (fields: CollectField[]) => fields.map((f) => `- ${f.label}${TYPES[f.type] ? ` (${TYPES[f.type]})` : ""}`).join("\n");

/** One answer as it is saved: "yes" / "no", "2027-01-05T10:00", "2027-01-05", or a few words. Nothing known: null. */
export function cleanAnswer(type: CollectType, v: unknown): string | null {
  if (typeof v === "boolean") v = v ? "yes" : "no";
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).replace(/\s+/g, " ").trim().slice(0, 200);
  if (!s || /^(null|none|n\/?a|unknown|not (mentioned|discussed|provided|specified|stated|given))\.?$/i.test(s)) return null;
  if (type === "yes_no") return /^(yes|true)\b/i.test(s) ? "yes" : /^(no|false)\b/i.test(s) ? "no" : s;
  if (type === "date_time" || type === "date") {
    const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
    if (m) return m[2] && type === "date_time" ? `${m[1]}T${m[2]}` : m[1]!;
  }
  return s;
}

export type Line = { role: string; text: string };

/** The request that reads the answers from a finished call. Exported for tests. */
export function answersPrompt(fields: CollectField[], o: { at: Date; tz: string; purpose?: string; summary?: string | null; transcript: Line[] }) {
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: o.tz, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(o.at);
  const system = `You fill in one row of a results table after a phone call that a business's AI assistant made to a customer.
The call was on ${when} (${o.tz}).${o.purpose ? `\nWhat the call was for: ${o.purpose}` : ""}

Columns:
${fields.map((f, i) => `${i + 1}. ${f.label} [${f.type}]`).join("\n")}

Return ONLY JSON with the column numbers as keys, for example {"1": "yes", "2": null}.
- Only what the customer said or clearly agreed to. What the assistant suggested counts only if the customer agreed. Never guess: if it didn't come up or isn't clear, use null.
- If the customer changed their mind, use the last answer.
- yes_no: "yes" or "no".
- date_time: YYYY-MM-DDTHH:MM in the customer's local time. Only the day is known: YYYY-MM-DD. Too vague for a day: a few English words, such as "next week, evening". Work out "tomorrow" or "next Tuesday" from the date of the call.
- date: YYYY-MM-DD, or a few English words if it is too vague.
- number: digits only, with the unit only if it matters.
- text: a few words in English, never a sentence about the call. Keep names, products and numbers exactly as they were said.`;
  const talk = o.transcript.map((x) => `${x.role === "assistant" ? "Assistant" : "Customer"}: ${x.text}`).join("\n").slice(-16_000);
  return { system, user: `${o.summary ? `The assistant's own note about the call: ${o.summary}\n\n` : ""}The call:\n${talk}` };
}
