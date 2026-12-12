// Sinhala number words for the ElevenLabs voice (local, Sinhala-speaking agents only; see elevenlabs.ts).
// The voice reads exactly what it is given: English number words come out in English and bare digits are misread
// ("31" → "තීස් එක්ට"), and the LLM often gets large Sinhala numbers wrong. So code writes the words, not the model.

const UNIT = ["", "එක", "දෙක", "තුන", "හතර", "පහ", "හය", "හත", "අට", "නවය", "දහය", "එකොළහ", "දොළහ", "දහතුන", "දාහතර", "පහළොව", "දාසය", "දාහත", "දහඅට", "දහනවය"];
// The same numbers when another word follows (එකොළොස් දාස්, විසි පන් දාස් …).
const UNIT_JOIN = ["", "එක්", "දෙ", "තුන්", "හාර", "පන්", "හය", "හත්", "අට", "නව", "දහ", "එකොළොස්", "දොළොස්", "දහතුන්", "දාහතර", "පහළොස්", "දාසය", "දාහත්", "දහඅට", "දහනව"];
const TENS = ["", "", "විස්ස", "තිහ", "හතළිහ", "පනහ", "හැට", "හැත්තෑව", "අසූව", "අනූව"];
const TENS_JOIN = ["", "", "විසි", "තිස්", "හතළිස්", "පනස්", "හැට", "හැත්තෑ", "අසූ", "අනූ"];

/** 1–99 as it is joined to a following word: 25 → "විසි පන්". */
function joinForm(n: number): string {
  if (n < 20) return UNIT_JOIN[n]!;
  const u = n % 10;
  if (!u) return TENS_JOIN[Math.floor(n / 10)]!;
  return `${TENS_JOIN[Math.floor(n / 10)]} ${u === 4 ? "හතර" : UNIT_JOIN[u]}`;
}

/** "5 වෙනිදා" → "පස්වෙනිදා", "31 වෙනි" → "තිස් එක්වෙනි". */
function ordinalStem(n: number): string {
  if (n === 1) return "පළ";
  const j = joinForm(n);
  return n === 4 ? "හතර" : n % 10 === 5 && n !== 15 ? j.replace(/පන්$/, "පස්") : n === 2 ? "දෙ" : j;
}

function below100(n: number): string {
  if (n < 20) return UNIT[n]!;
  const u = n % 10;
  return u ? `${TENS_JOIN[Math.floor(n / 10)]} ${UNIT[u]}` : TENS[Math.floor(n / 10)]!;
}

function below1000(n: number, alone: boolean): string {
  const h = Math.floor(n / 100), r = n % 100;
  if (!h) return below100(r);
  const stem = h === 1 ? "එක" : UNIT_JOIN[h]!;
  if (r) return `${stem}සිය ${below100(r)}`;
  return h === 1 && alone ? "සීය" : `${stem}සීය`;
}

/** Spoken Sinhala for a whole number, 0 to 9,999,999. Null when out of range (the caller keeps the digits). */
export function sinhalaNumber(n: number): string | null {
  if (!Number.isInteger(n) || n < 0 || n > 9_999_999) return null;
  if (n === 0) return "බිංදුව";
  const lakhs = Math.floor(n / 100_000), thousands = Math.floor((n % 100_000) / 1000), rest = n % 1000;
  const parts: string[] = [];
  if (lakhs) {
    const end = thousands || rest ? "ලක්ෂ" : "ලක්ෂය";
    parts.push(lakhs === 1 ? (thousands || rest ? "එක් ලක්ෂ" : "ලක්ෂය") : `${joinForm(lakhs)}${lakhs < 10 ? "" : " "}${end}`);
  }
  if (thousands) {
    const end = rest ? "දාස්" : "දාහ";
    if (thousands === 1) parts.push(rest ? "එක්දාස්" : lakhs ? "එක්දාහ" : "දාහ");
    else parts.push(`${joinForm(thousands)}${end}`);
  }
  if (rest) parts.push(below1000(rest, !lakhs && !thousands));
  return parts.join(" ");
}

/** "රුපියල් විසි පන්දාස් නවසිය අනූ නවය" for 25999. Null when the amount can't be said safely. */
export function sinhalaRupees(amount: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const cents = Math.round(amount * 100);
  const rupees = sinhalaNumber(Math.floor(cents / 100));
  if (rupees === null) return null;
  const sub = cents % 100;
  if (Math.floor(cents / 100) === 0) return `සත ${below100(sub)}`;
  return `රුපියල් ${rupees}${sub ? ` සත ${below100(sub)}` : ""}`;
}

// "Rs 25,999", "Rs. 4,900", "LKR 5000", "රු. 500", "රුපියල් 500" or "25999 LKR". Never part of a longer number, a range
// ("1,000-2,000") or a scaled amount ("Rs. 10 lakh", "Rs 5k").
const NUM = String.raw`(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?`;
const TAIL = String.raw`(?![\d,.]*\d)(?!\s*(?:[-–—]\s*(?:Rs|LKR|රු)?\.?\s*\d|%|lakhs?\b|lacs?\b|million\b|mn\b|billion\b|bn\b|crores?\b|k\b|m\b|ලක්ෂ|මිලියන|දාහ|දහස))`;
const AMOUNT = new RegExp(
  String.raw`(?<![\p{L}\p{M}\d])(?:Rs\.?|LKR|රුපියල්|රු\.?)\s?${NUM}${TAIL}(?:\s?\/[=-])?|(?<![\p{L}\d.,/:+-])${NUM}${TAIL}\s?(?:LKR|Rs\b|rupees\b|රුපියල්)`, "giu");

// Other big numbers in notes ("1,200 minutes"), written with commas. Same exclusions as above.
const AMOUNT_OR_COUNT = new RegExp(String.raw`${AMOUNT.source}|(?<![\p{L}\d.,/:+-])(\d{1,3}(?:,\d{3})+)${TAIL}(?!\.\d)`, "giu");

function amountOf(a: string[]): number {
  const [i1, c1, i2, c2] = a;
  return Number(`${(i1 ?? i2 ?? "").replace(/,/g, "")}${c1 ?? c2 ?? ""}`);
}

/**
 * Keeps every rupee amount and big number, and adds how to say it: `Rs 25,999 (say "රුපියල් …")`, `1,200 (say "…")`.
 * For prompts, notes and tool results.
 */
export function annotateNumbers(text: string): string {
  return text.replace(AMOUNT_OR_COUNT, (m, ...g) => {
    const words = wordsFor(g as string[]);
    return words ? `${m} (say "${words}")` : m;
  });
}

function wordsFor(g: string[]): string | null {
  return g[4] ? sinhalaNumber(Number(g[4].replace(/,/g, ""))) : sinhalaRupees(amountOf(g.slice(0, 4)));
}

/**
 * Same as annotateNumbers, but `verbatim` (the owner's own playbook file) is left exactly as written: how to say its
 * amounts is listed right after the prompt instead.
 */
export function annotateAround(prompt: string, verbatim: string | null): string {
  const at = verbatim ? prompt.indexOf(verbatim) : -1;
  if (!verbatim || at < 0) return annotateNumbers(prompt);
  const said = new Map<string, string>();
  for (const m of verbatim.matchAll(AMOUNT_OR_COUNT)) {
    const words = wordsFor(m.slice(1) as string[]);
    if (words) said.set(m[0].trim(), words);
  }
  const list = said.size ? `\n\nHOW TO SAY THE AMOUNTS IN THE SALES PLAYBOOK\n${[...said].map(([m, w]) => `- ${m}: say "${w}"`).join("\n")}` : "";
  return `${annotateNumbers(prompt.slice(0, at))}${verbatim}${annotateNumbers(prompt.slice(at + verbatim.length))}${list}`;
}

/** Same, for every text inside a tool result. */
export function annotateNumbersDeep<T>(v: T): T {
  if (typeof v === "string") return annotateNumbers(v) as T;
  if (Array.isArray(v)) return v.map(annotateNumbersDeep) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, annotateNumbersDeep(x)])) as T;
  return v;
}

/**
 * A fixed Sinhala line the voice says word for word (greeting, campaign opening): digits become Sinhala words. Phone
 * numbers, times, decimals, "24/7" and codes such as "B2" stay as written, and so do lines that aren't in Sinhala.
 */
export function speakDigits(text: string): string {
  if (!/[\u0D80-\u0DFF]/.test(text)) return text;
  return text
    .replace(AMOUNT, (m, ...g) => sinhalaRupees(amountOf(g.slice(0, 4) as string[])) ?? m)
    .replace(/(?<![A-Za-z\d.,:/+#-])([1-9]\d?)\s?(?:වෙනි|වැනි|වන)/g, (_m, d: string) => `${ordinalStem(Number(d))}වෙනි`)
    .replace(/(?<![A-Za-z\d.,:/+#-])(\d{1,3}(?:,\d{3})+|[1-9]\d{0,4})(?![A-Za-z\d:/%-]|[.,]\d|\s\d)/g, (m, d: string, at: number, all: string) =>
      /\d\s$/.test(all.slice(0, at)) ? m : sinhalaNumber(Number(d.replace(/,/g, ""))) ?? m);
}
