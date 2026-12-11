// Runtime tools used by the Messaging Agent (JSON actions) and the Calling Agent (Gemini Live tool.invoke).
// Business rules are enforced here, server-side; tools are always scoped to the agent.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { engine } from "./engine.ts";
import { FIXED, fill } from "./fixed-messages.ts";
import { BOOKING_TOOLS, ORDER_TOOLS, COMMERCE_TOOL_NAMES, runCommerceTool } from "./commerce-tools.ts";
import { scheduleCallback } from "./callbacks.ts";
import { recordConfirmation } from "./confirmations.ts";

export type RuntimeCtx = {
  db: SupabaseClient;
  agent: Record<string, any>;
  workspaceId: string;
  contact: { id: string; phone_e164: string | null; name: string | null; wa_jid: string | null } | null;
  conversationId?: string | null;
  channel: "call" | "whatsapp" | "playground";
  /** On calls: which line the call came over (engine tool.invoke `channel`). */
  callLine?: "whatsapp" | "landline";
  /** On calls: the engine call id (links a scheduled callback to the call where it was promised). */
  callId?: string | null;
  sandbox?: boolean;
  clientRef?: string | null; // campaign_target id on campaign calls
};

type ToolDecl = { name: string; description: string; parameters: Record<string, unknown> };

const BASE_TOOLS: ToolDecl[] = [
  {
    name: "search_knowledge",
    description: "Search the business's services, products, FAQs and notes for something not in your instructions.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  {
    name: "capture_lead",
    description: "Record what the customer wants so the team can follow up (questions you can't answer, booking or order requests, quote requests).",
    parameters: {
      type: "object",
      properties: {
        intent: { type: "string", description: "e.g. booking_request, order_request, quote, callback, question" },
        summary: { type: "string", description: "One or two sentences" },
        details: { type: "object", description: "Key details such as preferred time, items, address" },
        urgency: { type: "string", enum: ["low", "normal", "high"] },
      },
      required: ["intent", "summary"],
    },
  },
  {
    name: "handoff_to_human",
    description: "The customer asked to talk to a real person (a human, the owner, a manager, staff), or is upset and needs one. " +
      "Sends the business owner a WhatsApp alert with the customer's name, number and a short summary so a person can contact them. " +
      "Call it once, then tell the customer a member of the team will contact them shortly.",
    parameters: {
      type: "object",
      properties: {
        reason: { type: "string", description: "Why they want a person, a few words" },
        summary: { type: "string", description: "Very brief summary of the conversation so far: what the customer wants and anything already agreed. One or two short sentences in English." },
        customer_name: { type: "string", description: "The customer's name, if they said it" },
        details: { type: "string", description: "Other important info for the owner, if any: preferred time to be contacted, booking or order details, amounts, address, urgency. English." },
        urgency: { type: "string", enum: ["normal", "high"] },
      },
      required: ["reason", "summary"],
    },
  },
  {
    name: "mark_do_not_contact",
    description: "The customer asked not to be contacted or called again.",
    parameters: { type: "object", properties: { reason: { type: "string" } } },
  },
];

/** Sales agents: capture_lead also records what was learned about the customer (other types are unchanged). */
const SALES_CAPTURE_LEAD: ToolDecl = {
  name: "capture_lead",
  description: "Record the customer for the team to follow up: when they agree to the next step, when they are interested but not ready, " +
    "or when they ask something you can't answer. Call it once you know what they need (update it if things change).",
  parameters: {
    type: "object",
    properties: {
      intent: { type: "string", enum: ["ready_to_buy", "interested", "not_now", "question", "callback"], description: "ready_to_buy: agreed to the next step; interested: wants it but not yet; not_now: not interested now; question: something you couldn't answer; callback: wants a call back" },
      summary: { type: "string", description: "One or two sentences in English: who they are, what they need and what was agreed" },
      details: {
        type: "object",
        description: "What you learned, in English",
        properties: {
          customer_type: { type: "string", description: "Which customer type from the playbook they match, if any" },
          main_problem: { type: "string", description: "Their main need or problem, in a few words" },
          objection: { type: "string", description: "Their main doubt, if any" },
          stage_reached: { type: "string", enum: ["understanding", "pitched", "handling_doubts", "agreed_next_step", "not_interested"] },
          next_step: { type: "string", description: "The next step agreed and when, if any" },
          preferred_time: { type: "string", description: "When they want to be contacted, if they said" },
        },
      },
      urgency: { type: "string", enum: ["low", "normal", "high"] },
    },
    required: ["intent", "summary"],
  },
};

function baseToolsFor(type: string): ToolDecl[] {
  return type === "sales" ? BASE_TOOLS.map((t) => (t.name === "capture_lead" ? SALES_CAPTURE_LEAD : t)) : BASE_TOOLS;
}

/** Gemini Live functionDeclarations sent to the engine (agent config `tools`). end_call is engine built-in. */
export function toolsForType(type: string): ToolDecl[] {
  return [...baseToolsFor(type), ...(type === "booking" ? BOOKING_TOOLS : type === "order" ? ORDER_TOOLS : [])];
}

export function CALLING_TOOL_DECLARATIONS(type: string): ToolDecl[] {
  return [
    ...toolsForType(type),
    {
      name: "record_campaign_outcome",
      description: "Only on outbound campaign calls: record the result of the call once, just before ending it.",
      parameters: {
        type: "object",
        properties: {
          outcome: { type: "string", enum: ["booked", "ordered", "interested", "not_interested", "callback_requested", "wrong_number", "do_not_call", "unknown"] },
          summary: { type: "string", description: "One sentence" },
          callback_at_iso: { type: "string", description: "When the customer asked to be called back, ISO 8601 with offset. Leave out if they gave no time (we then call them tonight)." },
        },
        required: ["outcome"],
      },
    },
    {
      name: "schedule_callback",
      description: "The customer asks you to call them later / call back another time, or says now is not a good time. " +
        "First ask what time suits them. Then call this once with that time (or without when_iso if they give no time; we then call them tonight). " +
        "Read the confirmed time from the result back to the customer exactly, promise we will call then, and end the call politely. " +
        "On campaign calls use record_campaign_outcome with outcome callback_requested instead (it schedules the callback too).",
      parameters: {
        type: "object",
        properties: {
          when_iso: { type: "string", description: "The time they asked for, ISO 8601 with offset, worked out from the current local time. Leave out if they gave no time." },
          requested_text: { type: "string", description: "What they said about the time, in their words (e.g. 'after 6 pm', 'tomorrow morning')" },
          note: { type: "string", description: "What to talk about when we call back. One short sentence in English." },
        },
      },
    },
    {
      name: "record_confirmation",
      description: "Only on confirmation calls (your call context starts with CONFIRMATION CALL): record the customer's answer about their booking or order, once.",
      parameters: {
        type: "object",
        properties: {
          result: { type: "string", enum: ["confirmed", "cancelled", "rescheduled", "changes_requested", "wrong_number", "call_later"] },
          note: { type: "string", description: "Short reason or the changes they asked for, in English" },
          new_start_iso: { type: "string", description: "Bookings, result rescheduled: the exact start_iso from check_availability" },
          call_back_iso: { type: "string", description: "Result call_later: when to call back, ISO 8601 with offset (leave out if no time given)" },
        },
        required: ["result"],
      },
    },
    { name: "end_call", description: "End the call after saying goodbye.", parameters: { type: "object", properties: {} } },
  ];
}

export const MESSAGING_TOOLS = BASE_TOOLS;

export async function runRuntimeTool(name: string, args: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  if (COMMERCE_TOOL_NAMES.has(name)) {
    const allowed = toolsForType(ctx.agent.type).some((t) => t.name === name);
    return allowed ? runCommerceTool(name, args, ctx) : { ok: false, error: "tool not available for this agent" };
  }
  switch (name) {
    case "search_knowledge": return searchKnowledge(String(args.query ?? ""), ctx);
    case "capture_lead": return captureLead(args, ctx);
    case "handoff_to_human": return handoff(args, ctx);
    case "mark_do_not_contact": return markDnc(args, ctx);
    case "record_campaign_outcome": return recordOutcome(args, ctx);
    case "schedule_callback": return scheduleCallbackTool(args, ctx);
    case "record_confirmation": return recordConfirmation(args, ctx);
    default: return { ok: false, error: "unknown tool" };
  }
}

async function searchKnowledge(q: string, ctx: RuntimeCtx) {
  const term = q.trim().slice(0, 80);
  if (!term) return { ok: true, results: [] };
  const like = `%${term.replace(/[%_]/g, "")}%`;
  const [items, faqs] = await Promise.all([
    ctx.db.from("catalog_items").select("ref,name,description,price_minor,price_from,currency,duration_minutes").eq("agent_id", ctx.agent.id).eq("active", true).or(`name.ilike.${like},description.ilike.${like}`).limit(5),
    ctx.db.from("faqs").select("question,answer").eq("agent_id", ctx.agent.id).eq("active", true).or(`question.ilike.${like},answer.ilike.${like}`).limit(5),
  ]);
  return {
    ok: true,
    results: [
      ...(items.data ?? []).map((i) => ({ type: "item", ref: i.ref, name: i.name, price: i.price_minor != null ? `${i.price_from ? "from " : ""}${(i.price_minor / 100).toFixed(i.price_minor % 100 ? 2 : 0)} ${i.currency}` : null, duration_minutes: i.duration_minutes, description: i.description })),
      ...(faqs.data ?? []).map((f) => ({ type: "faq", question: f.question, answer: f.answer })),
    ],
  };
}

async function captureLead(args: Record<string, any>, ctx: RuntimeCtx) {
  const row = {
    agent_id: ctx.agent.id, workspace_id: ctx.workspaceId, contact_id: ctx.contact?.id ?? null,
    intent: String(args.intent ?? "question").slice(0, 60), summary: String(args.summary ?? "").slice(0, 1000),
    details: typeof args.details === "object" && args.details ? args.details : {},
    urgency: ["low", "normal", "high"].includes(args.urgency) ? args.urgency : "normal",
    source: ctx.channel === "call" ? "call" : ctx.channel === "playground" ? "playground" : "whatsapp",
    is_test: Boolean(ctx.sandbox),
  };
  // One open lead per contact + intent: update instead of duplicating.
  const { data: existing } = ctx.contact
    ? await ctx.db.from("leads").select("id").eq("agent_id", ctx.agent.id).eq("contact_id", ctx.contact.id).eq("intent", row.intent).in("status", ["new", "contacted"]).maybeSingle()
    : { data: null };
  if (existing) await ctx.db.from("leads").update({ summary: row.summary, details: row.details, urgency: row.urgency }).eq("id", existing.id);
  else await ctx.db.from("leads").insert(row);
  if (!ctx.sandbox) await notify(ctx.db, ctx.workspaceId, "lead", `New ${row.intent.replace(/_/g, " ")}`, `${ctx.contact?.name ?? ctx.contact?.phone_e164 ?? "A customer"}: ${row.summary}`, "/app/leads");
  return { ok: true, recorded: true };
}

const OUTCOMES = ["booked", "ordered", "interested", "not_interested", "callback_requested", "wrong_number", "do_not_call", "unknown"];
async function recordOutcome(args: Record<string, any>, ctx: RuntimeCtx) {
  if (!ctx.clientRef || ctx.sandbox) return { ok: true, note: "not a campaign call" };
  const outcome = OUTCOMES.includes(args.outcome) ? args.outcome : "unknown";
  const cb = args.callback_at_iso ? new Date(String(args.callback_at_iso)) : null;
  const callback = cb && !isNaN(+cb) && +cb > Date.now() && +cb < Date.now() + 60 * 86_400_000 ? cb.toISOString() : null;
  if (outcome === "callback_requested") {
    // The callback is placed by callback-dispatcher at the agreed time (tonight if no time was given), whatever the
    // campaign's state; the target itself completes.
    const r = await scheduleCallback({
      db: ctx.db, agent: ctx.agent, workspaceId: ctx.workspaceId, contact: ctx.contact, channel: ctx.callLine ?? "whatsapp",
      whenIso: args.callback_at_iso, note: args.summary, originCallId: ctx.callId ?? null, campaignTargetId: ctx.clientRef,
    });
    await ctx.db.from("campaign_targets").update({ outcome, outcome_summary: args.summary ? String(args.summary).slice(0, 500) : null, callback_at: r.ok ? null : callback }).eq("id", ctx.clientRef);
    return r;
  }
  await ctx.db.from("campaign_targets").update({ outcome, outcome_summary: args.summary ? String(args.summary).slice(0, 500) : null, callback_at: callback }).eq("id", ctx.clientRef);
  if (outcome === "do_not_call") await markDnc({ reason: "requested_on_campaign_call" }, ctx);
  return { ok: true };
}

async function scheduleCallbackTool(args: Record<string, any>, ctx: RuntimeCtx) {
  if (ctx.sandbox || ctx.channel !== "call") return { ok: true, test: true, say: "Say we will call them back at the time they asked." };
  return scheduleCallback({
    db: ctx.db, agent: ctx.agent, workspaceId: ctx.workspaceId, contact: ctx.contact, channel: ctx.callLine ?? "whatsapp",
    whenIso: args.when_iso, requestedText: args.requested_text, note: args.note, originCallId: ctx.callId ?? null, campaignTargetId: ctx.clientRef ?? null,
  });
}

async function markDnc(args: Record<string, any>, ctx: RuntimeCtx) {
  if (!ctx.contact || ctx.sandbox) return { ok: true };
  await ctx.db.from("contacts").update({ do_not_contact: true, dnc_reason: String(args.reason ?? "requested"), dnc_at: new Date().toISOString() }).eq("id", ctx.contact.id);
  if (ctx.contact.phone_e164) {
    await ctx.db.from("dnc_list").upsert({ workspace_id: ctx.workspaceId, phone_e164: ctx.contact.phone_e164, reason: ctx.channel === "call" ? "requested_on_call" : "replied_stop" });
  }
  return { ok: true };
}

/** Human handoff: WhatsApp alert to the owner's number (agent's handoff number, else the account's owner contact number),
 *  sent from the agent's connected WhatsApp, or another connected WhatsApp number on the account (landline-only agents). */
export async function handoff(args: Record<string, any>, ctx: RuntimeCtx) {
  const reason = clip(args.reason, 300) || "Wants to talk to a person";
  if (ctx.sandbox) return { ok: true, test: true };

  // Merge duplicate alerts for the same contact within 10 minutes.
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: recent } = ctx.contact
    ? await ctx.db.from("handoff_alerts").select("id").eq("agent_id", ctx.agent.id).eq("contact_id", ctx.contact.id).gte("created_at", since).limit(1)
    : { data: [] };
  if (ctx.conversationId) {
    await ctx.db.from("conversations").update({ needs_attention: true, ...(ctx.channel === "whatsapp" ? { ai_paused: true, paused_by: "handoff", paused_until: new Date(Date.now() + 24 * 3600_000).toISOString() } : {}) }).eq("id", ctx.conversationId);
  }
  if (recent?.length) return { ok: true, merged: true };

  const givenName = clip(args.customer_name, 80);
  // Keep the name the caller gave us if we didn't have one.
  if (givenName && ctx.contact && !ctx.contact.name) {
    await ctx.db.from("contacts").update({ name: givenName }).eq("id", ctx.contact.id).is("name", null);
  }

  let delivered = false;
  const to = (ctx.agent.handoff_phone_e164 as string | null) ?? (await ownerContact(ctx.db, ctx.workspaceId));
  const sender = to ? await alertSender(ctx.db, ctx.workspaceId, ctx.agent) : null;
  if (to && sender) {
    const number = ctx.contact?.phone_e164 ?? null;
    const digits = (number ?? "").replace(/\D/g, "");
    const summary = clip(args.summary, 400);
    const details = clip(args.details, 400);
    const text = fill(FIXED.handoff_owner_alert, {
      customer_name: givenName || ctx.contact?.name || "Not given",
      customer_number: number ?? "Unknown",
      channel: channelLabel(ctx),
      agent_name: ctx.agent.name,
      reason,
      summary_line: summary ? `Summary: ${summary}\n` : "",
      details_line: details ? `Details: ${details}\n` : "",
      reply_line: digits && waReachable(digits) ? `Reply on WhatsApp: https://wa.me/${digits}\n` : "",
    });
    try { await engine.sendText(sender, to, text); delivered = true; } catch (e) { console.error(JSON.stringify({ where: "handoff", error: String(e) })); }
  }
  await ctx.db.from("handoff_alerts").insert({ agent_id: ctx.agent.id, contact_id: ctx.contact?.id ?? null, channel: ctx.channel, reason, delivered });
  await notify(ctx.db, ctx.workspaceId, "handoff", "A customer wants a person", `${givenName || ctx.contact?.name || ctx.contact?.phone_e164 || "A customer"}: ${reason}`, ctx.channel === "call" ? "/app/calls" : "/app/inbox?filter=attention");
  return { ok: true, delivered };
}

function clip(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

async function ownerContact(db: SupabaseClient, workspaceId: string): Promise<string | null> {
  const { data } = await db.from("workspaces").select("owner_phone_e164").eq("id", workspaceId).maybeSingle();
  return (data?.owner_phone_e164 as string | null) ?? null;
}

/** The agent's own WhatsApp session, else another connected one on the account (live agents first). */
async function alertSender(db: SupabaseClient, workspaceId: string, agent: Record<string, any>): Promise<string | null> {
  if (agent.engine_session_id && agent.wa_status === "connected") return agent.engine_session_id as string;
  const { data } = await db.from("agents").select("engine_session_id,status").eq("workspace_id", workspaceId)
    .eq("wa_status", "connected").not("engine_session_id", "is", null);
  const rows = (data ?? []).sort((a, b) => Number(b.status === "live") - Number(a.status === "live"));
  return (rows[0]?.engine_session_id as string | undefined) ?? null;
}

/** A WhatsApp message to the owner's contact number (best effort). Returns whether it was sent. */
export async function alertOwner(db: SupabaseClient, workspaceId: string, agent: Record<string, any>, text: string): Promise<boolean> {
  const to = (agent.handoff_phone_e164 as string | null) ?? (await ownerContact(db, workspaceId));
  const sender = to ? await alertSender(db, workspaceId, agent) : null;
  if (!to || !sender) return false;
  try { await engine.sendText(sender, to, text); return true; } catch (e) { console.error(JSON.stringify({ where: "alertOwner", error: String(e) })); return false; }
}

function channelLabel(ctx: RuntimeCtx): string {
  if (ctx.channel !== "call") return "WhatsApp chat";
  const line = ctx.callLine === "landline" ? "Landline call" : "WhatsApp call";
  return ctx.clientRef ? `${line} (campaign)` : line;
}

/** Sri Lankan fixed lines (+94 not followed by 7) can't have WhatsApp; everything else gets a wa.me link. */
function waReachable(digits: string): boolean {
  return !(digits.startsWith("94") && digits.length === 11 && digits[2] !== "7");
}

export async function notify(db: SupabaseClient, workspaceId: string, type: string, title: string, body: string, link?: string) {
  await db.from("notifications").insert({ workspace_id: workspaceId, type, title, body: body.slice(0, 500), link: link ?? null });
}
