// Orchestrator tools: declarations (Gemini functionDeclarations) + validated executors.
import { z } from "npm:zod@3.25.76";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { applyChanges, FIELDS, writeField, type Change, type ChangeInput, type LockedChange } from "./agent-changes.ts";
import { SKILLS } from "./skills/registry.ts";
import { cleanPlaybook, type SalesPlaybook } from "./skills/sales/playbook.ts";
import { amount, currencyCode, digestChanges, FILE_PARTS, sameName, type Digest } from "./file-reading.ts";
import { Provenance } from "./provenance.ts";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const str = (description: string) => ({ type: "string", description });
const hoursSchema = {
  type: "object",
  description: "Weekly hours. Keys mon..sun; each value is a list of [\"HH:MM\",\"HH:MM\"] ranges (24h), [] when closed. Send the days that change; the other days stay as they are.",
  properties: Object.fromEntries(DAYS.map((d) => [d, { type: "array", items: { type: "array", items: { type: "string" } } }])),
};

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export const ORCHESTRATOR_TOOLS: Record<string, ToolSpec> = {
  update_blueprint: {
    name: "update_blueprint",
    description: "Save business facts the owner stated. Only include fields you are changing; leave out what you don't know.",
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
        collect_fields: { type: "array", items: { type: "string" }, description: "Details to collect from customers besides name and phone, e.g. address, problem_description, preferred_staff. The whole new list" },
        collect_for: str("Only when those details are for one helping skill: booking or order"),
        goal: { type: "string", enum: ["appointment", "book_visit", "quote", "callback", "order"] },
        tone: { type: "string", enum: ["friendly", "professional", "energetic", "reassuring"] },
        notes: str("Other things the owner wants the agents to know"),
        response_time: str("How fast the team usually replies, e.g. 'within 2 hours'"),
        emergency_rule: str("What she does in an emergency"),
        clear: { type: "array", items: { type: "string" }, description: "Only when the owner wants something removed: its path, e.g. business.address, policies.deposit, hours, notes, sales.proof" },
      },
    },
  },
  upsert_catalog_items: {
    name: "upsert_catalog_items",
    description: "Add, update or remove services, products and packages. Send every one the owner names, all in one action, also without a price. Use match_ref to change or remove an existing item.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              match_ref: str("Existing item ref like s3, to update or remove it"),
              name: str("Item name. For an existing item only when it is renamed"),
              kind: { type: "string", enum: ["service", "product"] },
              description: str("What is included, per month or per person, a normal price beside an offer"),
              price: { type: "number", description: "What the customer pays now, exactly as stated" },
              price_from: { type: "boolean", description: "True if the owner said 'from'/'starting at'" },
              currency: str("ISO currency if different from the workspace currency"),
              duration_minutes: { type: "integer", description: "How long one appointment takes. Never the call minutes or hours a package includes (that is description). 0 removes it" },
              can_book: { type: "boolean", description: "Only if the owner says so" },
              can_order: { type: "boolean", description: "Only if the owner says so" },
              remove: { type: "boolean" },
            },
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
        faqs: { type: "array", items: { type: "object", properties: { match_question: str("Existing question to update/remove"), question: str("Question"), answer: str("Answer"), remove: { type: "boolean" } }, } },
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
        exceptions: { type: "array", items: { type: "object", properties: { date: str("YYYY-MM-DD"), closed: { type: "boolean" }, start: str("HH:MM"), end: str("HH:MM"), note: str("Reason"), remove: { type: "boolean", description: "A normal day again" } }, required: ["date"] } },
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
    parameters: { type: "object", properties: { phone: str("Phone number in international format"), remove: { type: "boolean" } } },
  },
  set_messages: {
    name: "set_messages",
    description: "Change her fixed WhatsApp messages. The owner's exact words are saved unchanged. Only include what you are changing.",
    parameters: {
      type: "object",
      properties: {
        welcome_message: str("First WhatsApp message to a new customer"),
        missed_call_message: str("WhatsApp message after a missed call"),
        off_topic_reply: str("Her answer on calls to questions that have nothing to do with the business"),
        emoji_level: { type: "string", enum: ["none", "light", "expressive"] },
      },
    },
  },
  save_from_file: {
    name: "save_from_file",
    description: "Save what a [FILE] block found, without writing it again. Everything in it is saved when you only send the file number.",
    parameters: {
      type: "object",
      properties: {
        file: { type: "integer", description: "Number of the file" },
        parts: { type: "array", items: { type: "string", enum: [...FILE_PARTS] }, description: "Only these kinds of facts, if the owner asked for that" },
        only: { type: "array", items: { type: "string" }, description: "Only these items (their numbers or names), if the owner asked for that" },
        except: { type: "array", items: { type: "string" }, description: "Not these items" },
        price_label: str("Use this other price printed in the file instead, e.g. 'Normal price'"),
      },
      required: ["file"],
    },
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
  edit_sales_playbook: {
    name: "edit_sales_playbook",
    description: "Add to or remove from the sales playbook that is already there. For the owner's first answers about customers use save_sales_notes.",
    parameters: {
      type: "object",
      properties: {
        customer_type: { type: "object", properties: { name: str("Who they are"), how_to_spot: str("How she notices them"), problems: { type: "array", items: { type: "string" } }, pitch_points: { type: "array", items: { type: "string" }, description: "What to tell them" } } },
        objection: { type: "object", properties: { objection: str("The customer's doubt"), answer: str("Her answer") } },
        discovery_question: str("A question she asks customers"),
        proof: str("A result, review or guarantee"),
        never_say: str("Something she must never say"),
        offer: str("The current offer"),
        remove: { type: "array", items: { type: "string" }, description: "Lines or customer types to take out, by their text" },
      },
    },
  },
  set_calling_greeting: {
    name: "set_calling_greeting",
    description: "Change the first thing the Calling Agent says: its greeting. This is the only place greetings are saved; never put one in notes. There are two. 'The greeting' is the one when she answers. If the owner's text can't be said to someone who calls her (it says that she is the one calling, or follows up), and they didn't say which one they mean, save nothing and ask. If the owner gives the exact words, save them exactly as written, unchanged and complete. If they describe what they want, write it in the language of the current greeting, short and natural. Only include fields you are changing.",
    parameters: {
      type: "object",
      properties: {
        greeting: str("What she says first when she answers a customer's call. This is the one meant by 'the greeting'"),
        callback_greeting: str("What she says first when she calls a customer back; only when the owner says that it is for calling back"),
        from_playbook: { type: "boolean", description: "True: a line copied from the owner's playbook, word for word. False: the owner wants new words" },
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

// "4,999" and "Rs. 4999" are amounts too; "Rs" means the business's own currency.
const number = z.preprocess((v) => (typeof v === "string" ? amount(v) ?? undefined : v), z.number().optional());
const catalogItem = z.object({
  match_ref: z.string().max(10).optional(),
  // Only a new item needs one: "s9 includes landline calls" is enough for one that is there.
  name: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1).max(200).refine((s) => !/^(undefined|null|nan)$/i.test(s))).optional(),
  kind: z.enum(["service", "product"]).optional().catch(undefined),
  description: z.string().transform((s) => s.slice(0, 1000)).optional(),
  price: number.pipe(z.number().min(0).max(1_000_000_000).optional()),
  price_from: z.boolean().optional().catch(undefined),
  currency: z.unknown().transform((c) => currencyCode(c) ?? undefined),
  duration_minutes: number.pipe(z.number().int().min(0).max(1440).optional()).catch(undefined),
  can_book: z.boolean().optional().catch(undefined), can_order: z.boolean().optional().catch(undefined),
  remove: z.boolean().optional().catch(undefined),
});

/** The model writes null or "" for what it doesn't know. That never means "remove". */
export function known(v: unknown): any {
  if (Array.isArray(v)) return v.map(known).filter((x) => x !== undefined);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => { const y = known(x); return y === undefined ? [] : [[k, y]]; }));
  return v === null || (typeof v === "string" && !v.trim()) ? undefined : v;
}

/** What happened in one turn, for the page and the saved message. */
export type ToolEvent = { type: "blueprint_patch"; path: string; source: "ai" | "document" };
/** Something in a file that wasn't clearly readable: saved only when the owner adds it. */
export type Suggestion = { input: ChangeInput; label: string; text: string };

export type ToolContext = {
  db: SupabaseClient;
  agentId: string;
  workspace: { currency: string; timezone: string };
  provenance: Provenance;
  /** Files of this conversation, by the number the assistant uses. */
  files: Map<number, { filename: string; digest: Digest }>;
  /** This chat is about one helping skill. */
  helper?: string | null;
  /** The owner's uploaded playbook, when they just mentioned it, and what they wrote. */
  playbook?: { text: string; said: string } | null;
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
    return !onlySkill || !["set_handoff_phone", "set_calling_greeting", "set_messages"].includes(n);
  });
}

export async function runOrchestratorTool(name: string, raw: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const args = known(raw) as Record<string, unknown>;
  switch (name) {
    case "save_from_file": return saveFromFile(args, ctx);
    case "set_messages": return setMessages(args, ctx);
    case "edit_sales_playbook": return editPlaybook(args, ctx);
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

type Saved = { saved: string[]; suggested: string[]; locked: string[]; invalid: string[] };
/** Saves what the assistant found. One wrong value doesn't stop the others. */
async function save(inputs: ChangeInput[], ctx: ToolContext, source: "ai" | "document" = "ai", locks: "ask" | "skip" = "ask"): Promise<Saved> {
  const out: Saved = { saved: [], suggested: [], locked: [], invalid: [] };
  for (const input of inputs) {
    try {
      const r = await applyChanges(ctx.db, ctx.agentId, [input], source);
      for (const c of r.changes) { ctx.changes.push(c); out.saved.push(c.text); ctx.emit({ type: "blueprint_patch", path: pathOf(c), source }); }
      for (const l of r.locked) { if (locks === "ask") ctx.locked.push(l); out.locked.push(l.label); }
    } catch (e) {
      if ((e as { status?: number }).status !== 400) throw e;
      out.invalid.push((e as Error).message);
    }
  }
  return out;
}
/** Says what would change, for the owner to agree to. */
async function suggest(inputs: ChangeInput[], ctx: ToolContext): Promise<string[]> {
  const out: string[] = [];
  for (const input of inputs) {
    try {
      for (const c of (await applyChanges(ctx.db, ctx.agentId, [input], "document", false, true)).changes) { ctx.suggestions.push({ input, label: c.label, text: c.text }); out.push(c.text); }
    } catch (e) { if ((e as { status?: number }).status !== 400) throw e; }
  }
  return out;
}
const some = (l: string[]) => (l.length > 12 ? [...l.slice(0, 12), `and ${l.length - 12} more`] : l);
const report = (r: Saved, rejected: string[] = []): Result => ({
  ok: r.invalid.length === 0,
  ...(r.saved.length ? { saved: some(r.saved) } : {}),
  ...(r.suggested.length ? { owner_must_check_first: some(r.suggested) } : {}),
  ...(r.locked.length ? { locked_owner_is_asked_to_confirm: r.locked } : {}),
  ...(r.invalid.length ? { error: r.invalid.join(" ") } : {}),
  rejected_not_from_owner: rejected,
});

/** Days that aren't mentioned stay as they are, unless (nearly) the whole week was given. */
export function mergeWeek<T>(now: Record<string, T[]>, next: Record<string, T[] | undefined>): Record<string, T[]> {
  const given = Object.fromEntries(Object.entries(next).filter(([, v]) => v)) as Record<string, T[]>;
  return Object.fromEntries(Object.entries(Object.keys(given).length >= 5 ? given : { ...now, ...given }).filter(([, v]) => v.length));
}

async function saveFromFile(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const list = z.array(z.union([z.string(), z.number()])).optional().catch(undefined), f = ctx.files.get(Number(args.file));
  if (!f) return { ok: false, error: "There is no file with that number. Use the normal actions for what the owner wrote." };
  const pick = z.object({ parts: z.array(z.string()).optional().catch(undefined), only: list, except: list, price_label: z.string().optional().catch(undefined) }).parse(args);
  const [items, faqs, bp] = await Promise.all([
    ctx.db.from("catalog_items").select("id,name").eq("agent_id", ctx.agentId), ctx.db.from("faqs").select("id,question").eq("agent_id", ctx.agentId),
    ctx.db.from("agent_blueprints").select("data").eq("agent_id", ctx.agentId).single(),
  ]);
  const data = (bp.data?.data ?? {}) as Record<string, any>;
  const { sure, check, unknown } = digestChanges(f.digest, pick, { currency: ctx.workspace.currency, items: items.data ?? [], faqs: faqs.data ?? [], notes: data.notes ?? null });
  const now = (key: string) => key.split(".").reduce((o: any, k) => o?.[k], data);
  // A leaflet doesn't silently replace what the owner already told her: that is shown to them first.
  const clash = (c: ChangeInput) => c.target === "field" && c.key !== "notes" && typeof now(c.key!) !== "boolean" && now(c.key!) != null && now(c.key!) !== "";
  const r = await save(sure.filter((c) => c.target === "item" || c.target === "faq"), ctx, "document");
  const more = await save(sure.filter((c) => c.target === "field" && !clash(c)), ctx, "document", "skip");
  const suggested = await suggest([...check, ...sure.filter(clash)], ctx);
  return report({ saved: [...r.saved, ...more.saved], suggested, locked: r.locked, invalid: [...r.invalid, ...more.invalid] }, unknown.map((x) => `${x} (not in the file)`));
}

/** {"policies":{"delivery":{"fee":300}}} → policies.delivery.fee. "hours" is one value. */
function fieldsOf(patch: Record<string, unknown>, prefix = ""): ChangeInput[] {
  return Object.entries(patch).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v) && path !== "hours") return fieldsOf(v as Record<string, unknown>, path);
    return v === undefined ? [] : [{ target: "field" as const, key: path, value: v }];
  });
}

async function updateBlueprint(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const { clear, collect_for, ...patch } = structuredClone(args), rejected: string[] = [], more: ChangeInput[] = [];
  for (const path of Array.isArray(clear) ? clear.map(String) : []) {
    // "policies.delivery" clears everything about delivery.
    const keys = Object.keys(FIELDS).filter((k) => k === path || k.startsWith(`${path}.`));
    if (!keys.length || path === "business") rejected.push(`clear ${path}`);
    more.push(...(path === "business" ? [] : keys).map((key) => ({ target: "field" as const, key, value: null })));
  }
  const helper = collect_for ? String(collect_for) : ctx.helper;
  if (helper && patch.collect_fields) {
    const { data: row } = await ctx.db.from("agent_skills").select("role").eq("agent_id", ctx.agentId).eq("skill_key", helper).maybeSingle();
    if (row?.role === "helper") { more.push({ target: "skill_setting", key: `${helper}.collect_fields`, value: patch.collect_fields }); delete patch.collect_fields; }
  }
  // Numbers must come from the owner.
  const hours = patch.hours as Record<string, [string, string][]> | undefined;
  if (hours) {
    if (!weekly.safeParse(hours).success) { delete patch.hours; rejected.push("hours (invalid format)"); }
    else if (Object.values(hours).flat().some(([a, b]) => !ctx.provenance.time(a) || !ctx.provenance.time(b))) { delete patch.hours; rejected.push("hours (not stated by the owner)"); }
    else {
      const { data: bp } = await ctx.db.from("agent_blueprints").select("data").eq("agent_id", ctx.agentId).single();
      patch.hours = mergeWeek(bp?.data?.hours ?? {}, hours);
    }
  }
  const pol = patch.policies as Record<string, unknown> | undefined;
  const delivery = pol?.delivery as { fee?: number; free_over?: number } | undefined;
  if (delivery) {
    if (delivery.fee != null && !ctx.provenance.price(delivery.fee)) { delete delivery.fee; rejected.push("delivery fee"); }
    if (delivery.free_over != null && !ctx.provenance.price(delivery.free_over)) { delete delivery.free_over; rejected.push("free delivery minimum"); }
  }
  if (pol && typeof pol.payment_instructions === "string" && !ctx.provenance.text(pol.payment_instructions)) { delete pol.payment_instructions; rejected.push("payment_instructions"); }
  return report(await save([...fieldsOf(patch), ...more], ctx), rejected);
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

/** Nearly all words of `text` stand together in `source` (a name may be filled in where it has a placeholder). */
export function quoted(text: string, source: string): boolean {
  const words = (s: string) => s.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}\u200d]+/gu) ?? [], want = words(text), lines = source.split("\n").filter((l) => l.trim());
  return want.length > 0 && lines.some((_, i) => { const has = new Set(words(lines.slice(i, i + 3).join(" "))); return want.filter((w) => has.has(w)).length >= want.length * 0.8; });
}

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
  // "Use the one in my playbook" must be a line that is really in it.
  const pb = ctx.playbook, copied = (text: string) => !pb || quoted(text, pb.text) || quoted(text, pb.said);
  if (args.from_playbook !== false && Object.values(patch).some((v) => !copied(v))) return { ok: false, error: "That line is not in the playbook. Copy the greeting from the PLAYBOOK text word for word. If there is none in it, say so. Only if the owner wants new words: send it again with from_playbook false." };
  if (args.from_playbook === true && !pb) return { ok: false, error: "You can't see the playbook now. Ask the owner to paste the line." };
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

async function setMessages(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const inputs: ChangeInput[] = [], rejected: string[] = [];
  const { data: items } = await ctx.db.from("catalog_items").select("price_minor").eq("agent_id", ctx.agentId);
  const saved = (items ?? []).map((i) => (i.price_minor == null ? "" : String(i.price_minor / 100))).join("\n");
  for (const [name, key] of [["welcome_message", "messaging.welcome_message"], ["missed_call_message", "calling.missed_call_message"], ["off_topic_reply", "calling.off_topic_reply"], ["emoji_level", "messaging.emoji_level"]] as const) {
    if (typeof args[name] !== "string") continue;
    if (unknownNumbers(args[name], saved, ctx.provenance).length) rejected.push(name); else inputs.push({ target: "channel", key, value: args[name] });
  }
  return report(await save(inputs, ctx), rejected);
}

async function editPlaybook(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const { data: bp } = await ctx.db.from("agent_blueprints").select("data").eq("agent_id", ctx.agentId).single(), data = (bp?.data ?? {}) as Record<string, any>;
  if (data.sales_playbook_file) return { ok: false, error: "She follows the owner's own playbook file. The owner replaces or removes that file on the Sales playbook card." };
  if (!data.sales_playbook) return { ok: false, error: "There is no playbook yet; it is written after setup. Save this with save_sales_notes or upsert_faqs instead." };
  const next = structuredClone(data.sales_playbook) as SalesPlaybook, did: string[] = [], rejected: string[] = [];
  const add = (list: string[], v: unknown, what: string) => { if (typeof v === "string") { list.push(v); did.push(`${what} “${v.slice(0, 50)}”`); } };
  for (const text of Array.isArray(args.remove) ? args.remove.map(String) : []) {
    const drop = <T>(l: T[], title: (x: T) => string) => { const at = l.findIndex((x) => sameName(title(x), text)); if (at >= 0) l.splice(at, 1); return at >= 0; };
    if (drop(next.customer_types, (x) => x.name) || drop(next.objections, (x) => x.objection) || [next.discovery_questions, next.proof, next.never_say].some((l) => drop(l, (x) => x))) did.push(`removed “${text.slice(0, 50)}”`);
    else rejected.push(`${text}: not in the playbook`);
  }
  const type = args.customer_type as SalesPlaybook["customer_types"][number] | undefined, doubt = args.objection as { objection: string; answer: string } | undefined;
  if (type?.name) {
    const old = next.customer_types.find((x) => sameName(x.name, type.name));
    if (old) Object.assign(old, type); else next.customer_types.push(type);
    did.push(`${old ? "changed" : "added"} the customer type “${type.name.slice(0, 50)}”`);
  }
  if (doubt?.objection && doubt.answer) {
    const old = next.objections.find((x) => sameName(x.objection, doubt.objection));
    if (old) old.answer = doubt.answer; else next.objections.push(doubt);
    did.push(`${old ? "changed" : "added"} the answer to “${doubt.objection.slice(0, 50)}”`);
  }
  add(next.discovery_questions, args.discovery_question, "added the question"); add(next.proof, args.proof, "added the proof"); add(next.never_say, args.never_say, "never say");
  if (typeof args.offer === "string") { next.offer = args.offer; did.push("changed the offer"); }
  if (!did.length) return { ok: rejected.length === 0, ...(rejected.length ? {} : { error: "Nothing to change was sent." }), rejected_not_from_owner: rejected };
  // Numbers must be the owner's, or already in the playbook or the saved prices.
  const { data: items } = await ctx.db.from("catalog_items").select("price_minor").eq("agent_id", ctx.agentId);
  const saved = `${JSON.stringify(data)}\n${(items ?? []).map((i) => (i.price_minor == null ? "" : i.price_minor / 100)).join("\n")}`;
  const strange = unknownNumbers(JSON.stringify({ ...args, remove: undefined }), saved, ctx.provenance);
  if (strange.length) return { ok: false, error: `Not saved: ${strange.join(", ")} didn't come from the owner. Leave it out or ask.` };
  const { playbook } = cleanPlaybook(next), size = (p: SalesPlaybook) => [p.customer_types, p.objections, p.discovery_questions, p.proof, p.never_say].map((l) => l.length).join();
  if (!playbook) return { ok: false, error: "A playbook needs at least one customer type with something to tell them." };
  if (size(playbook) !== size(next)) return { ok: false, error: "That part of the playbook is full, or the customer type has nothing to tell them. Ask what to take out or add." };
  ctx.changes.push(await writeField(ctx.db, ctx.agentId, "sales_playbook", playbook, "ai", `Sales playbook: ${did.join(", ")}`));
  ctx.emit({ type: "blueprint_patch", path: "sales_playbook", source: "ai" });
  return { ok: true, saved: did, rejected_not_from_owner: rejected };
}

async function upsertCatalog(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const inputs: ChangeInput[] = [], rejected: string[] = [], list: Array<z.infer<typeof catalogItem>> = [];
  if (!Array.isArray(args.items) || !args.items.length) return { ok: false, error: "No items were sent." };
  for (const raw of args.items.slice(0, 200)) {
    const r = catalogItem.safeParse(raw);
    if (r.success) list.push(r.data); else rejected.push(`${raw?.name ?? "an item"}: ${r.error.issues[0]?.path.join(".") || "not valid"}`);
  }
  const { data: existing } = await ctx.db.from("catalog_items").select("id,ref,name").eq("agent_id", ctx.agentId);
  const usual = (it: { duration_minutes?: number }) => (it.duration_minutes ? "service" : "product");
  for (const it of list) {
    const match = (existing ?? []).find((e) => it.match_ref && e.ref === it.match_ref) ?? (it.name ? (existing ?? []).find((e) => sameName(e.name, it.name!)) : undefined);
    const title = it.name ?? match?.name ?? it.match_ref ?? "an item";
    if (!match && !it.name && !it.remove) { rejected.push(`${title}: ${it.match_ref ? "there is no such item" : "its name is missing"}`); continue; }
    if (it.remove) { if (match) inputs.push({ target: "item", key: match.id, value: null }); else rejected.push(`${title}: there is no such item`); continue; }
    const priceOk = ctx.provenance.price(it.price), durOk = !it.duration_minutes || ctx.provenance.duration(it.duration_minutes);
    if (!priceOk) rejected.push(`${title}: price`);
    if (!durOk) rejected.push(`${title}: duration`);
    const price = priceOk && it.price != null ? { price_minor: Math.round(it.price * 100), price_from: it.price_from ?? false } : {};
    const minutes = durOk && it.duration_minutes != null ? { duration_minutes: it.duration_minutes || null } : {};
    const marks = { ...(it.can_book !== undefined ? { bookable: it.can_book } : {}), ...(it.can_order !== undefined ? { orderable: it.can_order } : {}) };
    // An existing item keeps what wasn't mentioned.
    inputs.push(match
      ? { target: "item", key: match.id, value: { ...(it.name ? { name: it.name } : {}), ...(it.description ? { description: it.description } : {}), ...price, ...minutes, ...marks, ...(it.currency ? { currency: it.currency } : {}) } }
      : { target: "item", value: { kind: it.kind ?? usual(it), name: it.name, description: it.description ?? null, price_minor: null, price_from: false, duration_minutes: null, ...price, ...minutes, ...marks, currency: it.currency ?? ctx.workspace.currency } });
  }
  return report(await save(inputs, ctx), rejected);
}

async function upsertFaqs(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const parsed = z.object({ faqs: z.array(z.object({ match_question: z.string().optional(), question: z.string().min(1).max(500).optional(), answer: z.string().min(1).max(3000).optional(), remove: z.boolean().optional() })).max(50) }).safeParse(args);
  if (!parsed.success) return { ok: false, error: "invalid faqs" };
  const { data: existing } = await ctx.db.from("faqs").select("id,question").eq("agent_id", ctx.agentId);
  const inputs: ChangeInput[] = [], rejected: string[] = [];
  for (const f of parsed.data.faqs) {
    const title = f.match_question ?? f.question ?? "", match = (existing ?? []).find((e) => sameName(e.question, title));
    if (f.remove) { if (!match) rejected.push(`${title}: there is no such question`); if (match) inputs.push({ target: "faq", key: match.id, value: null }); continue; }
    if (!match && !(f.question && f.answer)) { rejected.push(`${title}: the answer is missing`); continue; }
    if (!ctx.provenance.text(f.answer)) { rejected.push(title); continue; }
    inputs.push({ target: "faq", key: match?.id, value: { ...(f.question ? { question: f.question } : {}), ...(f.answer ? { answer: f.answer } : {}) } });
  }
  return report(await save(inputs, ctx), rejected);
}

async function setAvailability(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  const p = z.object({
    weekly: weekly.optional(),
    slot_interval_minutes: z.number().optional(), buffer_minutes: z.number().optional(), capacity: z.number().optional(),
    min_notice_minutes: z.number().optional(), max_days_ahead: z.number().optional(), auto_confirm: z.boolean().optional(),
    exceptions: z.array(z.object({ date: z.string(), closed: z.boolean().optional(), remove: z.boolean().optional(), start: z.string().optional(), end: z.string().optional(), note: z.string().max(200).optional() })).max(60).optional(),
  }).safeParse(args);
  if (!p.success) return { ok: false, error: "invalid availability", details: p.error.issues.slice(0, 3) };
  const { weekly: week, exceptions, ...rules } = p.data, inputs: ChangeInput[] = [], rejected: string[] = [];
  if (week) {
    const ranges = Object.values(week).flat() as [string, string][];
    if (ranges.some(([s, e]) => !ctx.provenance.time(s) || !ctx.provenance.time(e))) rejected.push("weekly hours (not stated by the owner)");
    else {
      const { data: rows } = await ctx.db.from("availability_rules").select("weekday,start_time,end_time").eq("agent_id", ctx.agentId), now: Record<string, [string, string][]> = {};
      for (const r of rows ?? []) (now[DAYS[r.weekday]!] ??= []).push([String(r.start_time).slice(0, 5), String(r.end_time).slice(0, 5)]);
      inputs.push({ target: "booking_hours", value: Object.entries(mergeWeek(now, week as Record<string, [string, string][] | undefined>)).flatMap(([day, rs]) => (rs ?? []).map(([s, e]) => ({ weekday: DAYS.indexOf(day as typeof DAYS[number]), start_time: s, end_time: e }))) });
    }
  }
  if (rules.capacity != null && rules.capacity > 1 && !ctx.provenance.hasNumber(rules.capacity)) { rejected.push("capacity"); delete rules.capacity; }
  for (const [key, value] of Object.entries(rules)) if (value !== undefined) inputs.push({ target: "booking_rules", key, value });
  for (const x of exceptions ?? []) inputs.push({ target: "day_off", key: x.date, value: x.remove ? null : { closed: x.closed ?? !x.start, start_time: x.start ?? null, end_time: x.end ?? null, note: x.note ?? null } });
  return report(await save(inputs, ctx), rejected);
}

async function setHandoff(args: Record<string, unknown>, ctx: ToolContext): Promise<Result> {
  if (args.remove === true) return report(await save([{ target: "handoff_phone", value: null }], ctx));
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
