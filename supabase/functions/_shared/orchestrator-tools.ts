// Orchestrator tools: declarations (Gemini functionDeclarations) + validated executors.
import { z } from "npm:zod@3.25.76";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { applyChanges, type Change, type ChangeInput, type LockedChange } from "./agent-changes.ts";
import { SKILLS } from "./skills/registry.ts";
import { Provenance } from "./provenance.ts";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const str = (description: string) => ({ type: "string", description });
const hoursSchema = {
  type: "object",
  description: "Weekly hours. Keys mon..sun; each value is a list of [\"HH:MM\",\"HH:MM\"] ranges (24h). Omit closed days or use [].",
  properties: Object.fromEntries(DAYS.map((d) => [d, { type: "array", items: { type: "array", items: { type: "string" } } }])),
};

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export const ORCHESTRATOR_TOOLS: Record<string, ToolSpec> = {
  update_blueprint: {
    name: "update_blueprint",
    description: "Save business facts the owner stated. Only include fields you are changing.",
    parameters: {
      type: "object",
      properties: {
        business: {
          type: "object",
          properties: {
            name: str("Business name"), industry: str("Short industry, e.g. 'hair salon'"), description: str("One or two sentences about the business"),
            address: str("Street address if given"), service_area: str("Areas served"), website: str("Website URL if given"),
            timezone: str("IANA timezone if the location clearly implies one"), currency: str("ISO 4217 code if stated"),
          },
        },
        hours: hoursSchema,
        policies: {
          type: "object",
          properties: {
            cancellation: str("Cancellation policy"), deposit: str("Deposit policy"), returns: str("Returns policy"),
            payment_methods: { type: "array", items: { type: "string", enum: ["cash", "card", "bank_transfer", "online_link", "mobile_wallet", "cash_on_delivery"] } },
            payment_instructions: str("Exact payment instructions to share (bank details, link)"),
            delivery: { type: "object", properties: { enabled: { type: "boolean" }, areas: str("Delivery areas"), fee: { type: "number" }, free_over: { type: "number" }, eta: str("Typical delivery time") } },
            pickup: { type: "object", properties: { enabled: { type: "boolean" }, address: str("Pickup address") } },
            other: str("Any other policy"),
          },
        },
        collect_fields: { type: "array", items: { type: "string" }, description: "Details to collect from customers besides name and phone, e.g. address, problem_description, preferred_staff" },
        goal: { type: "string", enum: ["appointment", "book_visit", "quote", "callback", "order"] },
        tone: { type: "string", enum: ["friendly", "professional", "energetic", "reassuring"] },
        notes: str("Other things the owner wants the agents to know"),
        response_time: str("How fast the team usually replies, e.g. 'within 2 hours'"),
      },
    },
  },
  upsert_catalog_items: {
    name: "upsert_catalog_items",
    description: "Add, update or remove services/products. Use match_ref to update/remove an existing item.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              match_ref: str("Existing item ref like s3, to update or remove it"),
              name: str("Item name"),
              kind: { type: "string", enum: ["service", "product"] },
              description: str("Short description"),
              price: { type: "number", description: "Price in major units, exactly as stated" },
              price_from: { type: "boolean", description: "True if the owner said 'from'/'starting at'" },
              currency: str("ISO currency if different from the workspace currency"),
              duration_minutes: { type: "integer", description: "Duration for services" },
              remove: { type: "boolean" },
            },
            required: ["name", "kind"],
          },
        },
      },
      required: ["items"],
    },
  },
  upsert_faqs: {
    name: "upsert_faqs",
    description: "Add, update or remove FAQs. Answers must use only the owner's information.",
    parameters: {
      type: "object",
      properties: {
        faqs: { type: "array", items: { type: "object", properties: { match_question: str("Existing question to update/remove"), question: str("Question"), answer: str("Answer"), remove: { type: "boolean" } }, required: ["question", "answer"] } },
      },
      required: ["faqs"],
    },
  },
  set_availability: {
    name: "set_availability",
    description: "Set when customers can book.",
    parameters: {
      type: "object",
      properties: {
        weekly: hoursSchema,
        slot_interval_minutes: { type: "integer", enum: [15, 30, 60] },
        buffer_minutes: { type: "integer" },
        capacity: { type: "integer", description: "How many customers can be served at the same time" },
        min_notice_minutes: { type: "integer" },
        max_days_ahead: { type: "integer" },
        auto_confirm: { type: "boolean" },
        exceptions: { type: "array", items: { type: "object", properties: { date: str("YYYY-MM-DD"), closed: { type: "boolean" }, start: str("HH:MM"), end: str("HH:MM"), note: str("Reason") }, required: ["date", "closed"] } },
      },
    },
  },
  set_discount: {
    name: "set_discount",
    description: "Save the largest discount she may give and when. Only what the owner stated. Without one she never gives a discount.",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["percent", "amount"], description: "percent of the price, or an amount per item" },
        value: { type: "number", description: "e.g. 5 for 5%, or the amount in major units" },
        when: { type: "array", items: { type: "string", enum: ["paid_in_full", "min_qty"] }, description: "All conditions the owner named; empty when it's whenever the customer asks" },
        min_qty: { type: "integer", description: "With min_qty: how many they must buy" },
        refuse_line: str("What to say when they push for more, if the owner gave words for it"),
        remove: { type: "boolean", description: "True: no discounts any more" },
      },
    },
  },
  set_handoff_phone: {
    name: "set_handoff_phone",
    description: "Save the phone number that should get a WhatsApp alert when a customer asks for a human.",
    parameters: { type: "object", properties: { phone: str("Phone number in international format") }, required: ["phone"] },
  },
  save_sales_notes: {
    name: "save_sales_notes",
    description: "Save what the owner says about their customers and how they sell. Use the owner's own facts; only include fields you are changing.",
    parameters: {
      type: "object",
      properties: {
        who_buys: str("The kinds of people who usually buy, in the owner's words (e.g. 'school leavers, working adults, parents')"),
        why_they_buy: str("The problems or goals that make them buy"),
        hesitations: str("What people usually doubt or hesitate about, and how the owner answers it"),
        proof: str("Results, reviews, years in business, well-known customers, guarantees the owner stated"),
        next_step: { type: "string", enum: ["pay", "order", "register", "visit", "demo", "callback", "whatsapp_details"], description: "What an interested customer should do next" },
        next_step_how: str("How that next step works (e.g. 'pay by bank transfer and send the slip', 'visit the showroom in Colombo 5')"),
      },
    },
  },
  set_calling_greeting: {
    name: "set_calling_greeting",
    description: "Change the first thing the Calling Agent says: its greeting. This is the only place greetings are saved; never put one in notes. If the owner gives the exact words, save them exactly as written, unchanged and complete. If they describe what they want, write it in the language of the current greeting, short and natural. Only include fields you are changing.",
    parameters: {
      type: "object",
      properties: {
        greeting: str("What the agent says first when it answers a customer's call"),
        callback_greeting: str("What the agent says first when it calls a customer back; only if the owner asks about call-backs"),
      },
    },
  },
  ask_question: {
    name: "ask_question",
    description: "Ask the owner ONE question. This is the only way to ask questions.",
    parameters: {
      type: "object",
      properties: { question: str("The question, short and friendly"), suggestions: { type: "array", items: { type: "string" }, description: "2–4 short tap-to-reply suggestions" }, topic: str("What this question is about") },
      required: ["question", "suggestions", "topic"],
    },
  },
  finish_onboarding: {
    name: "finish_onboarding",
    description: "Finish setup when required info is complete or no questions remain.",
    parameters: {
      type: "object",
      properties: { summary: str("One-paragraph summary of the agent"), defaults_applied: { type: "array", items: { type: "string" } }, recommended_next: { type: "array", items: { type: "string" } } },
      required: ["summary", "defaults_applied"],
    },
  },
  decline_off_topic: {
    name: "decline_off_topic",
    description: "Use when the owner asks for something unrelated to setting up their agent.",
    parameters: { type: "object", properties: { topic: str("What they asked about") } },
  },
};

// ─────────────────────────── Validation schemas ───────────────────────────
const range = z.tuple([z.string().regex(HHMM), z.string().regex(HHMM)]).refine(([a, b]) => a < b, "start must be before end");
const weekly = z.object(Object.fromEntries(DAYS.map((d) => [d, z.array(range).max(4).optional()]))).partial();

const catalogItem = z.object({
  match_ref: z.string().max(10).optional(),
  name: z.string().min(1).max(200),
  kind: z.enum(["service", "product"]),
  description: z.string().max(1000).optional(),
  price: z.number().min(0).max(10_000_000).optional(),
  price_from: z.boolean().optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
  duration_minutes: z.number().int().min(1).max(1440).optional(),
  remove: z.boolean().optional(),
});

/** What happened in one turn, for the page and the saved message. */
export type ToolEvent = { type: "blueprint_patch"; path: string; source: "ai" | "document" };
/** Something found in a file: saved only when the owner adds it. */
export type Suggestion = { input: ChangeInput; label: string; text: string };

export type ToolContext = {
  db: SupabaseClient;
  agentId: string;
  workspace: { currency: string; timezone: string };
  provenance: Provenance;
  source: "ai" | "document";
  emit: (e: ToolEvent) => void;
  /** Collected during the turn. */
  changes: Change[];
  locked: LockedChange[];
  suggestions: Suggestion[];
};

type Result = Record<string, unknown>;
/** Actions that aren't about saving something. */
export const TALK_TOOLS = ["ask_question", "finish_onboarding", "decline_off_topic"];

/** The actions this chat may use: the general ones, plus those of the skills it is about. */
export function setupActions(skillKeys: string[], onlySkill = false): string[] {
  const bySkill = new Map(SKILLS.flatMap((s) => (s.setupTools ?? []).map((t) => [t, s.key] as const)));
  return Object.keys(ORCHESTRATOR_TOOLS).filter((n) => {
    if (TALK_TOOLS.includes(n)) return false;
    if (bySkill.has(n)) return skillKeys.includes(bySkill.get(n)!);
    return !onlySkill || !["set_handoff_phone", "set_calling_greeting"].includes(n);
  });
}

export async function runOrchestratorTool(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  switch (name) {
    case "update_blueprint": return updateBlueprint(args, ctx);
    case "upsert_catalog_items": return upsertCatalog(args, ctx);
    case "upsert_faqs": return upsertFaqs(args, ctx);
    case "set_availability": return setAvailability(args, ctx);
    case "set_discount": return setDiscount(args, ctx);
    case "set_handoff_phone": return setHandoff(args, ctx);
    case "save_sales_notes": return saveSalesNotes(args, ctx);
    case "set_calling_greeting": return setCallingGreeting(args, ctx);
    default: return { ok: false, error: `unknown tool ${name}` };
  }
}

/** Which card of the page a change belongs to. */
const pathOf = (c: { target: string; key: string }) => {
  switch (c.target) {
    case "field": return c.key;
    case "item": return `catalog.${c.key}`;
    case "faq": return "faqs";
    case "booking_hours": return "availability.weekly";
    case "day_off": return "availability.days_off";
    case "booking_rules": return "availability.settings";
    case "channel": return c.key;
    default: return c.target;
  }
};

/** Saves (or, for a file, only suggests) what the assistant found. One wrong value doesn't stop the others. */
async function save(inputs: ChangeInput[], ctx: ToolContext): Promise<{ saved: string[]; suggested: string[]; locked: string[]; invalid: string[] }> {
  const out = { saved: [] as string[], suggested: [] as string[], locked: [] as string[], invalid: [] as string[] };
  for (const input of inputs) {
    try {
      if (ctx.source === "document") {
        const r = await applyChanges(ctx.db, ctx.agentId, [input], "document", false, true);
        for (const c of r.changes) { ctx.suggestions.push({ input, label: c.label, text: c.text }); out.suggested.push(c.text); }
        for (const l of r.locked) out.locked.push(l.label);
        continue;
      }
      const r = await applyChanges(ctx.db, ctx.agentId, [input], "ai");
      for (const c of r.changes) { ctx.changes.push(c); out.saved.push(c.text); ctx.emit({ type: "blueprint_patch", path: pathOf(c), source: ctx.source }); }
      for (const l of r.locked) { ctx.locked.push(l); out.locked.push(l.label); }
    } catch (e) {
      if ((e as { status?: number }).status !== 400) throw e;
      out.invalid.push((e as Error).message);
    }
  }
  return out;
}
const report = (r: Awaited<ReturnType<typeof save>>, rejected: string[] = []): Result => ({
  ok: r.invalid.length === 0,
  ...(r.saved.length ? { saved: r.saved } : {}),
  ...(r.suggested.length ? { shown_as_suggestions_not_saved: r.suggested } : {}),
  ...(r.locked.length ? { locked_owner_is_asked_to_confirm: r.locked } : {}),
  ...(r.invalid.length ? { error: r.invalid.join(" ") } : {}),
  rejected_not_from_owner: rejected,
});

/** {"policies":{"delivery":{"fee":300}}} → policies.delivery.fee. "hours" is one value. */
function fieldsOf(patch: Record<string, unknown>, prefix = ""): ChangeInput[] {
  return Object.entries(patch).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v) && path !== "hours") return fieldsOf(v as Record<string, unknown>, path);
    return v === undefined ? [] : [{ target: "field" as const, key: path, value: v === "" ? null : v }];
  });
}

async function updateBlueprint(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const patch = structuredClone(args), rejected: string[] = [];
  // Numbers must come from the owner.
  const hours = patch.hours as Record<string, [string, string][]> | undefined;
  if (hours) {
    if (!weekly.safeParse(hours).success) { delete patch.hours; rejected.push("hours (invalid format)"); }
    else if (Object.values(hours).flat().some(([a, b]) => !ctx.provenance.time(a) || !ctx.provenance.time(b))) { delete patch.hours; rejected.push("hours (not stated by the owner)"); }
  }
  const pol = patch.policies as Record<string, unknown> | undefined;
  const delivery = pol?.delivery as { fee?: number; free_over?: number } | undefined;
  if (delivery) {
    if (delivery.fee != null && !ctx.provenance.price(delivery.fee)) { delete delivery.fee; rejected.push("delivery fee"); }
    if (delivery.free_over != null && !ctx.provenance.price(delivery.free_over)) { delete delivery.free_over; rejected.push("free delivery minimum"); }
  }
  if (pol && typeof pol.payment_instructions === "string" && !ctx.provenance.text(pol.payment_instructions)) { delete pol.payment_instructions; rejected.push("payment_instructions"); }
  return report(await save(fieldsOf(patch), ctx), rejected);
}

const SALES_NOTE_KEYS = ["who_buys", "why_they_buy", "hesitations", "proof", "next_step", "next_step_how"] as const;

async function saveSalesNotes(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const inputs: ChangeInput[] = [], rejected: string[] = [];
  for (const k of SALES_NOTE_KEYS) {
    const v = args[k];
    if (typeof v !== "string" || !v.trim()) continue;
    const val = v.replace(/\s+/g, " ").trim().slice(0, 600);
    // Numbers (results, prices, years, counts) must come from the owner's words or documents.
    if ([...val.matchAll(/\d[\d,]*(?:\.\d+)?/g)].some((m) => !ctx.provenance.hasNumber(Number(m[0].replace(/,/g, ""))))) { rejected.push(k); continue; }
    inputs.push({ target: "field", key: `sales.${k}`, value: val });
  }
  return report(await save(inputs, ctx), rejected);
}

async function setDiscount(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  if (args.remove === true) return report(await save([{ target: "field", key: "pricing.discount", value: null }], ctx));
  const { remove: _r, ...d } = args, numbers = [Number(d.value), ...(d.min_qty != null ? [Number(d.min_qty)] : [])];
  if (numbers.some((n) => !ctx.provenance.hasNumber(n))) return { ok: false, error: "The discount must be a number the owner stated. Ask for it." };
  return report(await save([{ target: "field", key: "pricing.discount", value: { ...d, when: d.when ?? [] } }], ctx));
}

export const GREETING_MAX = 600;

/** Amounts, dates and other digits in a greeting must come from the owner or from what is already saved. */
export function unknownNumbers(text: string, known: string, provenance: Provenance): string[] {
  const saved = new Set([...known.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ""))));
  return [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0]).filter((d) => {
    const n = Number(d.replace(/,/g, ""));
    return !saved.has(n) && !provenance.hasNumber(n);
  });
}

async function setCallingGreeting(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const patch: Record<string, string> = {};
  for (const k of ["greeting", "callback_greeting"]) {
    const v = args[k];
    if (typeof v !== "string" || !v.trim()) continue;
    if (v.trim().length > GREETING_MAX) return { ok: false, error: `The greeting is too long (limit ${GREETING_MAX} characters). Ask the owner for a shorter one.` };
    patch[k] = v.trim();
  }
  if (!Object.keys(patch).length) return { ok: false, error: "No greeting text was given. Ask the owner what the agent should say." };
  const [{ data: cfg }, { data: items }, bp] = await Promise.all([
    ctx.db.from("channel_configs").select("greeting,callback_greeting").eq("agent_id", ctx.agentId).eq("channel", "calling").single(),
    ctx.db.from("catalog_items").select("price_minor").eq("agent_id", ctx.agentId),
    ctx.db.from("agent_blueprints").select("data").eq("agent_id", ctx.agentId).single(),
  ]);
  const known = [cfg?.greeting, cfg?.callback_greeting, JSON.stringify(bp.data?.data ?? {}), ...(items ?? []).map((i) => (i.price_minor == null ? "" : String(i.price_minor / 100)))].join("\n");
  const unknown = unknownNumbers(Object.values(patch).join("\n"), known, ctx.provenance);
  if (unknown.length) return { ok: false, error: `Not saved: ${unknown.join(", ")} didn't come from the owner. Leave it out or ask.` };
  return report(await save(Object.entries(patch).map(([k, v]) => ({ target: "channel" as const, key: `calling.${k}`, value: v })), ctx));
}

async function upsertCatalog(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const parsed = z.object({ items: z.array(catalogItem).max(200) }).safeParse(args);
  if (!parsed.success) return { ok: false, error: "invalid items", details: parsed.error.issues.slice(0, 3) };
  const inputs: ChangeInput[] = [], rejected: string[] = [];
  const { data: existing } = await ctx.db.from("catalog_items").select("id,ref,name").eq("agent_id", ctx.agentId);
  for (const it of parsed.data.items) {
    const match = (existing ?? []).find((e) => it.match_ref && e.ref === it.match_ref) ?? (existing ?? []).find((e) => e.name.toLowerCase() === it.name.toLowerCase());
    if (it.remove) { if (match) inputs.push({ target: "item", key: match.id, value: null }); continue; }
    const priceOk = ctx.provenance.price(it.price), durOk = ctx.provenance.duration(it.duration_minutes);
    if (!priceOk) rejected.push(`${it.name}: price`);
    if (!durOk) rejected.push(`${it.name}: duration`);
    const price = priceOk && it.price != null ? { price_minor: Math.round(it.price * 100), price_from: it.price_from ?? false } : {};
    const minutes = durOk && it.duration_minutes != null ? { duration_minutes: it.duration_minutes } : {};
    // An existing item keeps what wasn't mentioned.
    inputs.push(match
      ? { target: "item", key: match.id, value: { name: it.name, ...(it.description ? { description: it.description } : {}), ...price, ...minutes, ...(it.currency ? { currency: it.currency } : {}) } }
      : { target: "item", value: { kind: it.kind, name: it.name, description: it.description ?? null, price_minor: null, price_from: false, duration_minutes: null, ...price, ...minutes, currency: it.currency ?? ctx.workspace.currency } });
  }
  return report(await save(inputs, ctx), rejected);
}

async function upsertFaqs(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const parsed = z.object({ faqs: z.array(z.object({ match_question: z.string().optional(), question: z.string().min(1).max(500), answer: z.string().min(1).max(3000), remove: z.boolean().optional() })).max(50) }).safeParse(args);
  if (!parsed.success) return { ok: false, error: "invalid faqs" };
  const { data: existing } = await ctx.db.from("faqs").select("id,question").eq("agent_id", ctx.agentId);
  const inputs: ChangeInput[] = [], rejected: string[] = [];
  for (const f of parsed.data.faqs) {
    const match = (existing ?? []).find((e) => e.question.toLowerCase().trim() === (f.match_question ?? f.question).toLowerCase().trim());
    if (f.remove) { if (match) inputs.push({ target: "faq", key: match.id, value: null }); continue; }
    if (!ctx.provenance.text(f.answer)) { rejected.push(f.question); continue; }
    inputs.push({ target: "faq", key: match?.id, value: { question: f.question, answer: f.answer } });
  }
  return report(await save(inputs, ctx), rejected);
}

async function setAvailability(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const p = z.object({
    weekly: weekly.optional(),
    slot_interval_minutes: z.number().optional(), buffer_minutes: z.number().optional(), capacity: z.number().optional(),
    min_notice_minutes: z.number().optional(), max_days_ahead: z.number().optional(), auto_confirm: z.boolean().optional(),
    exceptions: z.array(z.object({ date: z.string(), closed: z.boolean(), start: z.string().optional(), end: z.string().optional(), note: z.string().max(200).optional() })).max(60).optional(),
  }).safeParse(args);
  if (!p.success) return { ok: false, error: "invalid availability", details: p.error.issues.slice(0, 3) };
  const { weekly: week, exceptions, ...rules } = p.data, inputs: ChangeInput[] = [], rejected: string[] = [];
  if (week) {
    const ranges = Object.values(week).flat() as [string, string][];
    if (ranges.some(([s, e]) => !ctx.provenance.time(s) || !ctx.provenance.time(e))) rejected.push("weekly hours (not stated by the owner)");
    else inputs.push({ target: "booking_hours", value: Object.entries(week).flatMap(([day, rs]) => (rs ?? []).map(([s, e]) => ({ weekday: DAYS.indexOf(day as typeof DAYS[number]), start_time: s, end_time: e }))) });
  }
  if (rules.capacity != null && rules.capacity > 1 && !ctx.provenance.hasNumber(rules.capacity)) { rejected.push("capacity"); delete rules.capacity; }
  for (const [key, value] of Object.entries(rules)) if (value !== undefined) inputs.push({ target: "booking_rules", key, value });
  for (const x of exceptions ?? []) inputs.push({ target: "day_off", key: x.date, value: { closed: x.closed, start_time: x.start ?? null, end_time: x.end ?? null, note: x.note ?? null } });
  return report(await save(inputs, ctx), rejected);
}

async function setHandoff(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const phone = String(args.phone ?? "");
  if (!ctx.provenance.phone(phone)) return { ok: false, error: "That number wasn't in the owner's message; ask them to type it." };
  return report(await save([{ target: "handoff_phone", value: phone }], ctx));
}

/** Compact schema text for the JSON action protocol (keeps prompt tokens low). */
export function actionSpecText(names: string[]): string {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.type === "object" && o.properties) return Object.fromEntries(Object.entries(o.properties as Record<string, unknown>).map(([k, x]) => [k, strip(x)]));
      if (o.type === "array") return [strip(o.items)];
      const t = String(o.type ?? "");
      return o.enum ? (o.enum as unknown[]).join("|") : o.description ? `${t}: ${o.description}` : t;
    }
    return v;
  };
  return names.map((n) => `- ${n}: ${ORCHESTRATOR_TOOLS[n]!.description}\n  args: ${JSON.stringify(strip(ORCHESTRATOR_TOOLS[n]!.parameters))}`).join("\n");
}
