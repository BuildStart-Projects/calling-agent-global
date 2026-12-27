// Tools every agent has, whatever its skills, and the order all tools are sent in.
import type { PromptCtx, ToolDecl } from "./types.ts";
import { campaignOutcomes, type AgentSkills } from "./registry.ts";

const CORE_TOOLS: ToolDecl[] = [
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

/** Calls only. end_call always comes last (the engine handles it itself). */
const CALL_TOOLS: ToolDecl[] = [
  {
    name: "record_campaign_outcome",
    description: "Only on outbound campaign calls: record the result of the call once, just before ending it.",
    parameters: {
      type: "object",
      properties: {
        outcome: { type: "string", enum: [] /* filled per agent, see withOutcomes */ },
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
];
const END_CALL: ToolDecl = { name: "end_call", description: "End the call after saying goodbye.", parameters: { type: "object", properties: {} } };

/** Chat: core tools (the main skill may bring its own version of one), then the tools of every switched-on skill. */
export function chatTools(s: AgentSkills, c: PromptCtx = { blueprint: {} }): ToolDecl[] {
  const own = s.main.skill.coreTools ?? {};
  return [...CORE_TOOLS.map((t) => own[t.name] ?? t), ...s.on.flatMap((x) => x.skill.tools.map((t) => t.declFor?.(c) ?? t.decl))];
}

/** Calls: the engine's agent config `tools`. The tool names are fixed: the engine keeps its own lists of them. */
export function callingTools(s: AgentSkills, c: PromptCtx = { blueprint: {} }): ToolDecl[] {
  return [...chatTools(s, c), ...CALL_TOOLS.map((t) => (t.name === "record_campaign_outcome" ? withOutcomes(t, campaignOutcomes(s)) : t)), END_CALL];
}

/** The results an agent can record on a campaign call are the core ones plus those of its skills. */
function withOutcomes(t: ToolDecl, outcomes: string[]): ToolDecl {
  const p = t.parameters as { properties: Record<string, Record<string, unknown>> };
  return { ...t, parameters: { ...p, properties: { ...p.properties, outcome: { ...p.properties.outcome, enum: outcomes } } } };
}
