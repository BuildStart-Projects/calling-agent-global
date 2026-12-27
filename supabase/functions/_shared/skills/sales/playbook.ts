// Sales playbook for Sales agents: who the customers are, their problems, what to pitch to each, doubts and answers,
// proof and the next step. Stored in agent_blueprints.data.sales_playbook (AI-drafted, owner-editable).
// Pure helpers only (shape, cleaning, prompt rendering) so the compiler can import this without cycles.

export const NEXT_STEP_ACTIONS = ["pay", "order", "register", "visit", "demo", "callback", "whatsapp_details"] as const;
export type NextStepAction = typeof NEXT_STEP_ACTIONS[number];

export const NEXT_STEP_LABEL: Record<NextStepAction, string> = {
  pay: "make the payment",
  order: "place an order",
  register: "register / sign up",
  visit: "visit us",
  demo: "book a demo",
  callback: "get a call back from the team",
  whatsapp_details: "get the details on WhatsApp",
};

export type CustomerType = { name: string; how_to_spot: string; problems: string[]; pitch_points: string[] };
export type SalesPlaybook = {
  customer_types: CustomerType[];
  discovery_questions: string[];
  objections: Array<{ objection: string; answer: string }>;
  proof: string[];
  offer: string | null;
  next_step: { action: NextStepAction; how: string };
  never_say: string[];
  meta?: { status?: "draft" | "approved"; source?: "ai" | "user"; generated_at?: string; edited_at?: string; approved_at?: string };
};

/** Owner's own answers about customers, saved during onboarding (agent_blueprints.data.sales). */
export type SalesNotes = { who_buys?: string; why_they_buy?: string; hesitations?: string; proof?: string; next_step?: string; next_step_how?: string };

const LIMITS = { types: 5, typeItems: 3, questions: 5, objections: 8, proof: 5, never: 6 };

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown, maxItems: number, maxLen: number, keep: (s: string) => boolean): string[] =>
  (Array.isArray(v) ? v : []).map((x) => text(x, maxLen)).filter((s) => s && keep(s)).slice(0, maxItems);

/** Digit numbers in a string, normalised ("4,900" -> 4900). Number words are ignored on purpose. */
export function digitNumbers(s: string): number[] {
  return [...s.matchAll(/\d[\d,]*(?:\.\d+)?/g)]
    .map((m) => Number(m[0].replace(/,(?=\d{3}\b)/g, "").replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

/**
 * Validates and trims a playbook. With `hasNumber` (AI drafts), any line containing a number that is not in the
 * owner's information is dropped, so prices, offers, results and deadlines can't be invented. Owner edits are
 * cleaned without that check (the owner is the source of truth). Returns null when nothing usable is left.
 */
export function cleanPlaybook(raw: unknown, hasNumber?: (n: number) => boolean): { playbook: SalesPlaybook | null; dropped: string[] } {
  const dropped: string[] = [];
  const ok = (s: string) => {
    if (!hasNumber) return true;
    const bad = digitNumbers(s).some((n) => !hasNumber(n));
    if (bad) dropped.push(s);
    return !bad;
  };
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;

  const customer_types: CustomerType[] = (Array.isArray(r.customer_types) ? r.customer_types : [])
    .map((t: any) => ({
      name: text(t?.name, 60),
      how_to_spot: ((s) => (ok(s) ? s : ""))(text(t?.how_to_spot, 200)),
      problems: list(t?.problems, LIMITS.typeItems, 160, ok),
      pitch_points: list(t?.pitch_points, LIMITS.typeItems, 200, ok),
    }))
    .filter((t: CustomerType) => t.name && t.pitch_points.length)
    .slice(0, LIMITS.types);

  const objections = (Array.isArray(r.objections) ? r.objections : [])
    .map((o: any) => ({ objection: text(o?.objection, 120), answer: text(o?.answer, 400) }))
    .filter((o: { objection: string; answer: string }) => o.objection && o.answer && ok(o.objection) && ok(o.answer))
    .slice(0, LIMITS.objections);

  const offerText = text(r.offer, 300);
  const action = NEXT_STEP_ACTIONS.includes(r.next_step?.action) ? r.next_step.action as NextStepAction : "callback";
  const howText = text(r.next_step?.how, 300);

  const playbook: SalesPlaybook = {
    customer_types,
    discovery_questions: list(r.discovery_questions, LIMITS.questions, 160, ok),
    objections,
    proof: list(r.proof, LIMITS.proof, 200, ok),
    offer: offerText && offerText.toLowerCase() !== "null" && ok(offerText) ? offerText : null,
    next_step: { action, how: howText && ok(howText) ? howText : "" },
    never_say: list(r.never_say, LIMITS.never, 160, () => true),
  };
  if (r.meta && typeof r.meta === "object") playbook.meta = r.meta;
  return { playbook: customer_types.length ? playbook : null, dropped };
}

/** The SALES PLAYBOOK block for the calling / messaging prompts (empty string when there is no usable playbook). */
export function renderPlaybookBlock(raw: unknown, maxChars = 3500): string {
  const { playbook: p } = cleanPlaybook(raw);
  if (!p) return "";
  const build = (types: number, objections: number) => {
    const lines: string[] = [
      "SALES PLAYBOOK (how to understand and pitch to each caller; facts still only from the business information)",
      "Customer types (match the person quietly; never say the type out loud):",
      ...p.customer_types.slice(0, types).map((t) =>
        `- ${t.name}${t.how_to_spot ? ` (you can tell when: ${t.how_to_spot})` : ""}` +
        `${t.problems.length ? `\n  Their problems: ${t.problems.join("; ")}` : ""}` +
        `\n  Pitch to them: ${t.pitch_points.join("; ")}`),
    ];
    if (p.discovery_questions.length) lines.push(`Questions to learn their situation (one at a time, in your own words): ${p.discovery_questions.join(" / ")}`);
    if (p.objections.length) lines.push("Doubts and how to answer them:", ...p.objections.slice(0, objections).map((o) => `- "${o.objection}" -> ${o.answer}`));
    if (p.proof.length) lines.push(`Proof you can mention: ${p.proof.join("; ")}`);
    if (p.offer) lines.push(`Current offer (exactly as stated, never change it): ${p.offer}`);
    lines.push(`Next step when they are ready: ${NEXT_STEP_LABEL[p.next_step.action]}${p.next_step.how ? ` — ${p.next_step.how}` : ""}`);
    if (p.never_say.length) lines.push(`Never: ${p.never_say.join("; ")}`);
    return lines.join("\n");
  };
  // Keep the block inside the budget: drop extra customer types / objections before cutting text.
  for (const [types, objections] of [[5, 8], [4, 6], [3, 5], [3, 3], [2, 2]] as const) {
    const out = build(types, objections);
    if (out.length <= maxChars) return out;
  }
  return build(2, 2).slice(0, maxChars);
}

// ---------- Playbook file uploaded by the owner (agent_blueprints.data.sales_playbook_file) ----------
// Used instead of the drafted playbook for as long as it is there, exactly as written: never cleaned, shortened or
// summarised. The drafted playbook stays saved and comes back when the file is removed.

export type PlaybookFile = { filename: string; content: string; uploaded_at: string };
export const PLAYBOOK_FILE_MAX = 30_000; // characters; the whole text is part of every call's and chat's instructions

/** The uploaded file, or null when there is none. */
export function playbookFile(blueprint: Record<string, any> | null | undefined): PlaybookFile | null {
  const f = blueprint?.sales_playbook_file;
  return f && typeof f.content === "string" && f.content.trim() ? f as PlaybookFile : null;
}

/** Why a file can't be used (shown to the owner), or null when it's fine. */
export function playbookFileProblem(filename: string, content: string): string | null {
  if (!/\.(md|markdown)$/i.test(filename)) return "Please upload a Markdown file (.md).";
  if (!content.trim()) return "This file is empty.";
  if (/[\u0000\uFFFD]|\p{Surrogate}/u.test(content)) return "This file isn't plain text. Save it as a UTF-8 .md file and try again.";
  if (content.length > PLAYBOOK_FILE_MAX) return `This file is too long (${content.length.toLocaleString("en-US")} characters). The limit is ${PLAYBOOK_FILE_MAX.toLocaleString("en-US")}.`;
  return null;
}

function renderPlaybookFile(f: PlaybookFile): string {
  return [
    "SALES PLAYBOOK (written by the owner; this is how you understand, pitch to and guide each customer)",
    "- Follow it closely. Where it gives its own steps, questions, pitches, answers or next step, use those instead of the general steps in YOUR GOAL.",
    "- What it says about the business and its offers comes from the owner, so you may use it as fact. If a normal price in it differs from the price list above, the price list is right.",
    "- It never overrides the rules on truthfulness, scope, opting out and boundaries. Never mention the playbook, and never read out its headings or symbols.",
    "=== PLAYBOOK START ===",
    f.content,
    "=== PLAYBOOK END ===",
  ].join("\n");
}

/** The playbook block for a Sales agent's prompts: the uploaded file when there is one, else the drafted playbook. */
export function salesPlaybookPrompt(blueprint: Record<string, any>, maxChars: number): string {
  const file = playbookFile(blueprint);
  return file ? renderPlaybookFile(file) : renderPlaybookBlock(blueprint.sales_playbook, maxChars);
}

/** The "next step" wording for a Sales agent's prompts. */
export function salesNextStep(blueprint: Record<string, any>): string {
  return playbookFile(blueprint)
    ? "the next step given in the sales playbook (if it gives none: get a call back from the team)"
    : nextStepLabel(blueprint.sales_playbook, blueprint.sales);
}

/** The chosen next step: from the playbook, else the owner's notes, else a call back. */
export function nextStepAction(raw: unknown, notes?: SalesNotes): NextStepAction {
  return cleanPlaybook(raw).playbook?.next_step.action ?? (NEXT_STEP_ACTIONS.includes(notes?.next_step as NextStepAction) ? notes!.next_step as NextStepAction : "callback");
}

/** Short label for the prompts' "next step" wording. */
export function nextStepLabel(raw: unknown, notes?: SalesNotes): string {
  const { playbook } = cleanPlaybook(raw);
  const action = nextStepAction(raw, notes);
  const how = playbook?.next_step.how || notes?.next_step_how || "";
  return `${NEXT_STEP_LABEL[action]}${how ? ` (${how})` : ""}`;
}
