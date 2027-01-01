// Deterministic prompt compiler for the Calling Agent and Messaging Agent (IMPLEMENTATION_PLAN.md §10.2).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { render, template } from "./templating.ts";
import { aiGenerate, parseJsonObject, MODELS, type Usage, addUsage } from "./llm.ts";
import { FIXED, fill } from "./fixed-messages.ts";
import type { AgentConfigPayload } from "./engine.ts";
import { spokenStyleBlock, spokenStyleNotes } from "./spoken-style.ts";
import { loadAgentSkills } from "./skills/registry.ts";
import { callingTools } from "./skills/core-tools.ts";
import type { AgentSkill } from "./skills/registry.ts";
import type { PromptCtx } from "./skills/types.ts";
import { discountOf, discountVars, lowestPrice } from "./discounts.ts";
import { messagesOn } from "./engine.ts";

const DAY_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_LABEL: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const WEEKDAY_KEY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export const PERSONA: Record<string, string> = {
  friendly: "friendly and warm, with a natural smile in your voice",
  professional: "professional and calm, clear and composed",
  energetic: "upbeat and energetic, positive without being loud",
  reassuring: "gentle and reassuring, patient and kind",
};
export const EMOJI_RULE: Record<string, string> = {
  none: "Don't use emojis.",
  light: "Use at most one emoji per message, only where it helps (✅ confirmations, 📅 dates).",
  expressive: "Use a few friendly emojis to structure messages (max 3 per message).",
};
const GOAL_LABEL: Record<string, string> = { appointment: "an appointment", book_visit: "a visit", quote: "a quote", callback: "a callback from the team", order: "an order" };

export type CompileContext = Awaited<ReturnType<typeof loadCompileContext>>;

export async function loadCompileContext(db: SupabaseClient, agentId: string) {
  const [agent, bp, catalog, faqs, rules, settings, channels, skills] = await Promise.all([
    db.from("agents").select("*").eq("id", agentId).single(),
    db.from("agent_blueprints").select("data").eq("agent_id", agentId).single(),
    db.from("catalog_items").select("*").eq("agent_id", agentId).eq("active", true).order("sort").order("created_at"),
    db.from("faqs").select("*").eq("agent_id", agentId).eq("active", true).order("sort").order("created_at"),
    db.from("availability_rules").select("weekday,start_time,end_time").eq("agent_id", agentId).order("weekday").order("start_time"),
    db.from("booking_settings").select("*").eq("agent_id", agentId).maybeSingle(),
    db.from("channel_configs").select("*").eq("agent_id", agentId),
    loadAgentSkills(db, agentId),
  ]);
  const { data: ws } = await db.from("workspaces").select("*").eq("id", agent.data.workspace_id).single();
  const { data: plan } = await db.from("plans").select("limits").eq("id", ws.plan_id).maybeSingle();
  const { data: langs } = await db.from("languages").select("code,label");
  // Local packages only: remaining minutes / active cycle shape the engine config (global: null, unchanged).
  const local = ws.market === "local" ? ((await db.rpc("local_state", { ws: ws.id })).data as Record<string, any> | null) : null;
  return {
    local, skills,
    agent: agent.data, blueprint: (bp.data?.data ?? {}) as Record<string, any>, catalog: catalog.data ?? [], faqs: faqs.data ?? [],
    rules: rules.data ?? [], bookingSettings: settings.data, workspace: ws, planLimits: (plan?.limits ?? {}) as Record<string, any>,
    calling: (channels.data ?? []).find((c) => c.channel === "calling"), messaging: (channels.data ?? []).find((c) => c.channel === "messaging"),
    languages: new Map((langs ?? []).map((l) => [l.code, l.label])),
  };
}

function money(minor: number | null, currency: string | null, from: boolean) {
  if (minor == null) return "";
  const v = (minor / 100).toFixed(minor % 100 ? 2 : 0);
  return `${from ? "from " : ""}${v} ${currency ?? ""}`.trim();
}

/** What else she must know about an item: the lowest price with a discount, and what can be done with it (only when a
 *  helper skill is on; with one skill everything belongs to it). */
function itemNotes(c: CompileContext, i: any, discount: ReturnType<typeof discountOf>): string {
  const low = lowestPrice(discount, i.price_minor, i.price_from);
  const can = c.skills.helpers.length ? c.skills.on.flatMap((s) => (s.skill.covers && i[s.skill.covers.column] ? [s.skill.covers.mark] : [])) : [];
  return `${low != null ? ` (lowest with discount: ${money(low, i.currency, false)})` : ""}${can.length ? ` (${can.join(", ")})` : ""}`;
}

/** Opening hours, plus the hours for appointments when a skill takes bookings and they differ. */
function hoursBlock(c: CompileContext): string {
  let opening = "";
  if (c.blueprint.hours && Object.keys(c.blueprint.hours).length) {
    opening = DAY_ORDER.map((d) => {
      const r = c.blueprint.hours[d] as [string, string][] | undefined;
      return `${DAY_LABEL[d]} ${r?.length ? r.map(([s, e]) => `${s}–${e}`).join(", ") : "closed"}`;
    }).join("; ");
  }
  if (!c.rules.length || !c.skills.on.some((s) => s.skill.usesBookingHours)) return opening;
  const byDay = new Map<string, string[]>();
  for (const r of c.rules) byDay.set(WEEKDAY_KEY[r.weekday]!, [...(byDay.get(WEEKDAY_KEY[r.weekday]!) ?? []), `${r.start_time.slice(0, 5)}–${r.end_time.slice(0, 5)}`]);
  const booking = DAY_ORDER.map((d) => `${DAY_LABEL[d]} ${byDay.get(d)?.join(", ") ?? "closed"}`).join("; ");
  if (opening === booking || (!opening && c.skills.main.skill.usesBookingHours)) return booking;
  return `${opening || "not given"}\nHours for appointments: ${booking}`;
}

/** Knowledge blocks shared by both agents; `channel` filters by in_calling / in_messaging. */
export function knowledgeBlocks(c: CompileContext, channel: "calling" | "messaging", budgetChars: number) {
  const b = c.blueprint.business ?? {};
  const info = [
    b.name && `Business: ${b.name}`, b.industry && `Type: ${b.industry}`, b.description && `About: ${b.description}`,
    b.address && `Address: ${b.address}`, b.service_area && `Service area: ${b.service_area}`, b.website && `Website: ${b.website}`,
  ].filter(Boolean).join("\n");

  const hours = hoursBlock(c);

  const flag = channel === "calling" ? "in_calling" : "in_messaging";
  const items = c.catalog.filter((i: any) => i[flag]);
  const faqs = c.faqs.filter((f: any) => f[flag]);
  const discount = discountOf(c.blueprint);
  const itemLine = (i: any) => `- [${i.ref}] ${i.name}${i.duration_minutes ? ` (${i.duration_minutes} min)` : ""}${i.price_minor != null ? `: ${money(i.price_minor, i.currency, i.price_from)}` : ""}${itemNotes(c, i, discount)}`;
  let catalogLines = items.map((i: any) => `${itemLine(i)}${i.description ? `. ${i.description}` : ""}`);
  let faqLines = faqs.map((f: any) => `Q: ${f.question}\nA: ${f.answer}`);

  // Size budget: trim descriptions first, then drop FAQs beyond the top 20.
  const size = () => catalogLines.join("\n").length + faqLines.join("\n").length + info.length + hours.length;
  if (size() > budgetChars) catalogLines = items.map(itemLine);
  if (size() > budgetChars) faqLines = faqLines.slice(0, 20);

  const p = c.blueprint.policies ?? {};
  const policies = [
    p.cancellation && `Cancellation: ${p.cancellation}`, p.deposit && `Deposit: ${p.deposit}`, p.returns && `Returns: ${p.returns}`,
    p.delivery?.enabled && `Delivery: ${[p.delivery.areas && `areas ${p.delivery.areas}`, p.delivery.fee != null && `fee ${p.delivery.fee} ${b.currency ?? ""}`, p.delivery.free_over != null && `free over ${p.delivery.free_over} ${b.currency ?? ""}`, p.delivery.eta && `usually ${p.delivery.eta}`].filter(Boolean).join(", ")}`,
    p.pickup?.enabled && `Pickup: ${p.pickup.address ?? "available"}`, p.other,
    c.blueprint.notes && `Notes from the owner: ${c.blueprint.notes}`,
  ].filter(Boolean).join("\n");
  const payment = [p.payment_methods?.length && `Accepted: ${p.payment_methods.join(", ").replace(/_/g, " ")}`, p.payment_instructions].filter(Boolean).join("\n");

  return {
    business_info_block: info || "(no business details yet)",
    hours_block: hours,
    catalog_heading: c.skills.helpers.length ? "Products & services" : c.skills.main.skill.catalogHeading,
    catalog_block: catalogLines.join("\n"),
    faq_block: faqLines.join("\n"),
    policies_block: policies,
    payment_block: payment,
  };
}

function splitType(body: string): { objective: string; flow: string } {
  const [objective, ...rest] = body.split(/\n---\n/);
  return { objective: (objective ?? "").trim(), flow: rest.join("\n").trim() };
}

function languageName(c: CompileContext, code: string) {
  return c.languages.get(code) ?? new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
}

export const promptCtx = (c: CompileContext): PromptCtx => ({ blueprint: c.blueprint, discount: discountOf(c.blueprint) });

/** The details one skill asks for. The main skill uses the agent's list unless it has its own; a helper only its own. */
function collectVars(c: CompileContext, s: AgentSkill) {
  const fields: string[] = s.settings.collect_fields ?? (s.role === "main" ? c.blueprint.collect_fields ?? [] : []);
  const collect = fields.filter((f) => f !== "name").map((f) => f.replace(/_/g, " "));
  return { collect_extra: collect.join(", "), collect_fields_label: ["name", ...collect].join(", ") };
}

/** Variables every text can use. A skill's text also gets that skill's own (skillVars), never another skill's. */
function sharedVars(c: CompileContext, channelCfg: any) {
  const tone = channelCfg?.persona_style ?? c.blueprint.tone ?? "friendly";
  return {
    agent_name: "the assistant",
    business_name: c.blueprint.business?.name || "this business", // never the agent's own name: that is private
    business_description: c.blueprint.business?.industry ?? "",
    persona_style_description: PERSONA[tone] ?? PERSONA.friendly,
    default_language_name: languageName(c, channelCfg?.language ?? c.workspace.locale ?? "en-US"),
    adapt_language: channelCfg?.adapt_language ?? true,
    timezone_label: c.bookingSettings?.timezone ?? c.blueprint.business?.timezone ?? c.workspace.timezone,
    emergency_rule: c.blueprint.emergency_rule ?? "",
    custom_instructions: channelCfg?.custom_instructions ?? "",
    goal_label: GOAL_LABEL[c.blueprint.goal ?? ""] ?? "the next step",
    response_time: c.blueprint.response_time ?? "",
    is_home_services: c.agent.industry_key === "home_services",
  };
}

const skillVars = (c: CompileContext, s: AgentSkill) => ({ ...collectVars(c, s), ...s.skill.promptVars(promptCtx(c)) });

/** Can a switched-on helper finish the main skill's next step on this call or chat? */
function nextStepVars(c: CompileContext) {
  const main = c.skills.main.skill;
  const able = c.skills.helpers.flatMap((h) => h.skill.completesNextSteps ?? []);
  if (!main.nextStep || !able.length) return {};
  const action = main.nextStep(c.blueprint);
  return action ? { next_step_done_now: able.some((x) => x.actions.includes(action)) } : { next_step_if: able.map((x) => x.phrase).join(", or ") };
}

const ALSO = { calling: "ALSO ON THIS CALL", messaging: "ALSO IN THIS CHAT" };

/** The main skill's goal and steps, one short block per helper, and the discount rule when a limit is set. */
async function skillTexts(db: SupabaseClient, c: CompileContext, channel: "calling" | "messaging", shared: Record<string, unknown>) {
  const load = async (key: string) => {
    const t = await template(db, key);
    if (!t.body.trim()) throw new Error(`The prompt text ${key} is missing`);
    return t;
  };
  const discount = discountOf(c.blueprint);
  const [main, rule, ...helpers] = await Promise.all([
    load(c.skills.main.skill.prompts[channel].main),
    discount ? load("core.discounts") : null,
    ...c.skills.helpers.map((h) => load(h.skill.prompts[channel].helper!)),
  ]);
  const t = splitType(render(main!.body, { ...shared, ...skillVars(c, c.skills.main), ...nextStepVars(c) }));
  const parts = [t.flow];
  if (helpers.length) parts.push([ALSO[channel], ...helpers.map((h, i) => render(h!.body, { ...shared, ...skillVars(c, c.skills.helpers[i]!) }))].join("\n"));
  if (rule) parts.push(render(rule.body, { ...discountVars(discount!), discount_in_quote: c.skills.on.some((s) => s.skill.appliesDiscount) }));
  return { objective: t.objective, flow: parts.join("\n\n"), version: main!.version };
}

/** Plain ready-made texts, for when the AI can't write them: Sinhala for Sinhala agents, English for every other language. */
export function standardTexts(name: string, language: string): Record<string, string> {
  if (language.startsWith("si")) return {
    greeting: `හෙලෝ! ${name ? `${name} එකෙන් කතා කරන්නේ. ` : ""}කියන්න, මම කොහොමද ඔයාට උදව් කරන්නේ?`,
    missed_call_message: "සොරි, ඔයාගේ call එක ගන්න බැරි වුණා. අපි ඉක්මනටම ඔයාට ආපහු call කරන්නම්.",
    callback_greeting: `හෙලෝ${name ? `, ${name} එකෙන්` : ""}. ඔයා ගත්ත call එකට ආපහු කතා කරන්නේ.`,
    off_topic_reply: `සොරි, ඒ ගැන නම් මට උදව් කරන්න බැහැ. ${name || "අපේ services"} ගැන මොනවා හරි දැනගන්න ඕනේ නම් කියන්න.`,
    handoff_caller_line: "හරි, මම අපේ කෙනෙක්ට කියන්නම්. එයා ඉක්මනටම මේ number එකට call කරයි.",
    handoff_chat_line: "හරි, මම අපේ කෙනෙක්ට කිව්වා. එයා ඉක්මනටම ඔයාට මෙතනින් reply කරයි.",
    welcome_message: `හෙලෝ! ${name ? `මේ ${name}. ` : ""}කියන්න, මම කොහොමද ඔයාට උදව් කරන්නේ?`,
  };
  return {
    greeting: `Hi! Thanks for calling${name ? ` ${name}` : ""}. How can I help?`,
    missed_call_message: "Sorry we missed your call. We'll call you right back.",
    callback_greeting: `Hi, ${name ? `this is ${name}, ` : ""}returning your call.`,
    off_topic_reply: fill(FIXED.agent_off_topic, { business_name: name || "our services" }),
    handoff_caller_line: FIXED.handoff_caller_line, handoff_chat_line: FIXED.handoff_chat_line,
    welcome_message: `Hi! Thanks for your message${name ? ` to ${name}` : ""}. How can I help?`,
  };
}

/** Fills only the texts that are missing, in memory: nothing is saved, so the AI can still write the real ones later. */
function useStandardTexts(c: CompileContext, name: string, language: string) {
  const t = standardTexts(name, language), missing = (cfg: any, texts: Record<string, string>) => ({ ...cfg, ...Object.fromEntries(Object.entries(texts).filter(([k]) => !cfg?.[k])) });
  c.calling = missing(c.calling, pick(t, ["greeting", "missed_call_message", "callback_greeting", "off_topic_reply", "handoff_caller_line"]) as Record<string, string>);
  c.messaging = missing(c.messaging, { welcome_message: t.welcome_message!, off_topic_reply: t.off_topic_reply!, handoff_caller_line: t.handoff_chat_line! });
}

/** Short texts in the agent's language (one cheap call, only when missing or language changed). Without the AI, or before
 *  the business has a name, `c` gets standard texts for now (`standard`; "ai_down": try again later). */
export async function ensureShortTexts(db: SupabaseClient, c: CompileContext): Promise<{ usage: Usage; updated: boolean; standard?: "ai_down" | "no_name" }> {
  const cfg = c.calling;
  const mcfg = c.messaging;
  const lang = cfg?.language ?? "en-US";
  const businessName = String(c.blueprint.business?.name ?? "").trim();
  const needs = !cfg?.greeting || !cfg?.callback_greeting || !cfg?.missed_call_message || !cfg?.off_topic_reply || !cfg?.handoff_caller_line || !mcfg?.welcome_message || !mcfg?.off_topic_reply;
  if (!needs) return { usage: { input_tokens: 0, output_tokens: 0, estimated: false }, updated: false };
  const none: Usage = { input_tokens: 0, output_tokens: 0, estimated: false };
  if (!businessName) { useStandardTexts(c, "", lang); return { usage: none, updated: false, standard: "no_name" }; }

  const t = await template(db, "generate.greeting");
  const prompt = render(t.body, {
    business_name: businessName, industry: c.blueprint.business?.industry ?? "business", language_name: languageName(c, lang),
    persona_style: cfg?.persona_style ?? "friendly", emoji_rule: EMOJI_RULE[mcfg?.emoji_level ?? "light"],
    spoken_style_notes: spokenStyleNotes(lang, languageName(c, lang), 5),
    off_topic_source: fill(FIXED.agent_off_topic, { business_name: businessName }),
    handoff_caller_source: FIXED.handoff_caller_line, handoff_chat_source: FIXED.handoff_chat_line,
  });
  // These lines are spoken word for word on every call, so they get the stronger writer model (one call per agent).
  let res: Awaited<ReturnType<typeof aiGenerate>>;
  try {
    res = await aiGenerate({ model: MODELS.writer, messages: [{ role: "user", content: prompt }], maxTokens: 2000, temperature: 0.5, timeoutMs: 20_000 });
  } catch (e) {
    console.error(JSON.stringify({ where: "ensureShortTexts", agent: c.agent.id, error: String(e) }));
    useStandardTexts(c, businessName, lang);
    return { usage: none, updated: false, standard: "ai_down" };
  }
  const j = parseJsonObject<Record<string, string>>(res.text) ?? {};
  const isEnglish = lang.startsWith("en");
  const offTopic = isEnglish ? fill(FIXED.agent_off_topic, { business_name: businessName }) : j.off_topic_reply;
  await db.from("channel_configs").update({
    greeting: cfg?.greeting || j.greeting || `Hi! Thanks for calling ${businessName}. How can I help?`,
    missed_call_message: cfg?.missed_call_message || j.missed_call_message || `Sorry we missed your call — we'll call you right back.`,
    callback_greeting: cfg?.callback_greeting || j.callback_greeting || `Hi, this is ${businessName} returning your call.`,
    off_topic_reply: cfg?.off_topic_reply || offTopic || fill(FIXED.agent_off_topic, { business_name: businessName }),
    handoff_caller_line: cfg?.handoff_caller_line || (isEnglish ? FIXED.handoff_caller_line : j.handoff_caller_line) || FIXED.handoff_caller_line,
  }).eq("agent_id", c.agent.id).eq("channel", "calling");
  await db.from("channel_configs").update({
    welcome_message: mcfg?.welcome_message || j.welcome_message || null,
    off_topic_reply: mcfg?.off_topic_reply || offTopic || fill(FIXED.agent_off_topic, { business_name: businessName }),
    handoff_caller_line: mcfg?.handoff_caller_line || (isEnglish ? FIXED.handoff_chat_line : j.handoff_chat_line) || FIXED.handoff_chat_line,
  }).eq("agent_id", c.agent.id).eq("channel", "messaging");
  return { usage: res.usage, updated: true };
}

/** Renders a base template and puts the playbook in afterwards, so not even its blank lines are touched by the renderer. */
function renderWithPlaybook(body: string, playbook: string, vars: Record<string, unknown>): string {
  const mark = "\u0001SALES_PLAYBOOK\u0001";
  return render(body, { ...vars, sales_playbook_block: playbook ? mark : "" }).replaceAll(mark, () => playbook);
}

export async function compileCalling(db: SupabaseClient, c: CompileContext) {
  const base = await template(db, "calling.base");
  const shared = sharedVars(c, c.calling);
  const t = await skillTexts(db, c, "calling", shared);
  const vars = { ...shared, ...skillVars(c, c.skills.main) };
  const lang = c.calling?.language ?? c.workspace.locale ?? "en-US";
  const prompt = renderWithPlaybook(base.body, c.skills.main.skill.playbook?.prompt(c.blueprint, 3500) ?? "", {
    ...vars, ...knowledgeBlocks(c, "calling", 24_000),
    type_objective: t.objective, type_flow: t.flow,
    spoken_style_block: spokenStyleBlock(lang, languageName(c, lang), { sales: Boolean(c.skills.main.skill.persuasive) }),
    off_topic_reply: c.calling?.off_topic_reply ?? fill(FIXED.agent_off_topic, { business_name: vars.business_name }),
    handoff_caller_line: c.calling?.handoff_caller_line ?? FIXED.handoff_caller_line,
  });
  return { prompt, version: base.version * 1000 + t.version };
}

export async function compileMessaging(db: SupabaseClient, c: CompileContext) {
  const base = await template(db, "messaging.base");
  const shared = sharedVars(c, c.messaging?.synced_from_calling ? { ...c.messaging, ...pick(c.calling, ["language", "adapt_language", "persona_style", "custom_instructions"]) } : c.messaging);
  const t = await skillTexts(db, c, "messaging", shared);
  const vars = { ...shared, ...skillVars(c, c.skills.main) };
  const prompt = renderWithPlaybook(base.body, c.skills.main.skill.playbook?.prompt(c.blueprint, 5000) ?? "", {
    ...vars, ...knowledgeBlocks(c, "messaging", 40_000),
    type_objective: t.objective, type_flow: t.flow,
    emoji_rule: EMOJI_RULE[c.messaging?.emoji_level ?? "light"],
    welcome_message: c.messaging?.welcome_message ?? "",
  });
  return { prompt, version: base.version * 1000 + t.version };
}

function pick(o: any, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, o?.[k]]).filter(([, v]) => v !== undefined && v !== null));
}

export async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function engineConfig(c: CompileContext, callingPrompt: string): AgentConfigPayload {
  const paused = c.agent.status === "paused";
  const live = c.agent.status === "live" || c.agent.status === "ready";
  const planMax = Number(c.planLimits.max_call_seconds ?? 900);
  // Local packages: no answering once minutes are used up or the cycle has lapsed (D18); calls capped at the minutes left.
  const localBlocked = Boolean(c.local) && (!c.local!.active || Boolean(c.local!.calling_blocked));
  const localCap = c.local?.active ? Math.max(1, Math.min(planMax, Number(c.local.call_seconds_remaining ?? 0))) : planMax;
  return {
    business_prompt: callingPrompt,
    greeting_message: c.calling?.greeting ?? "",
    callback_greeting: c.calling?.callback_greeting ?? "",
    fallback_message: messagesOn(c.agent) ? c.calling?.missed_call_message ?? "" : "", // empty: the engine calls back without a message
    voice_model: c.calling?.voice_name ?? "Aoede",
    voice_enabled: live && !paused && c.agent.calling_enabled && !localBlocked,
    auto_answer: true,
    auto_callback: live && !paused && c.agent.calling_enabled && !localBlocked,
    callback_keywords: ["call me", "callback", "call back"],
    max_call_seconds: c.local ? localCap : planMax,
    timezone: c.bookingSettings?.timezone ?? c.blueprint.business?.timezone ?? c.workspace.timezone ?? "UTC",
    tools: callingTools(c.skills, promptCtx(c)),
  };
}

export { addUsage };
