// Sales: understand the customer, pitch what fits and take them to the next step.
import { baseSettings, defineSkill, type ToolDecl } from "../types.ts";
import { nextStepAction, playbookFile, salesNextStep, salesPlaybookPrompt } from "./playbook.ts";

/** capture_lead that also records what was learned about the customer. */
const CAPTURE_LEAD: ToolDecl = {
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

export default defineSkill({
  key: "sales", version: 1,
  name: "Sales", description: "Talks to interested people, answers doubts and takes them to the next step.",
  roles: ["main"], // as a helper it would pitch on a booking or order call: not offered yet
  helpersAllowed: ["booking", "order"],
  prompts: { calling: { main: "skill.sales.calling.main" }, messaging: { main: "skill.sales.messaging.main" }, setup: "skill.sales.setup" },
  promptVars: (c) => ({ is_sales: true, next_step_label: salesNextStep(c.blueprint) }),
  catalogHeading: "Products & services",
  tools: [],
  coreTools: { capture_lead: CAPTURE_LEAD },
  playbook: { prompt: salesPlaybookPrompt, ownFile: (b) => playbookFile(b)?.content ?? null },
  persuasive: true,
  settings: baseSettings,
  requirements: [
    { key: "offerings", label: "at least one product or service", card: "items", required: true, done: (k) => k.catalog.length > 0 },
    { key: "next_step", label: "the next step for interested customers", card: "next_step", required: true, done: (k) => Boolean(playbookFile(k.blueprint) || k.blueprint.sales_playbook?.next_step?.action || k.blueprint.sales?.next_step) },
    { key: "customers", label: "who your customers are and why they buy", card: "customers", required: false, done: (k) => Boolean(k.blueprint.sales?.who_buys && k.blueprint.sales?.why_they_buy) },
    { key: "playbook", label: "the sales playbook", card: "playbook", required: false, done: (k) => Boolean(playbookFile(k.blueprint) || k.blueprint.sales_playbook) },
  ],
  setupTools: ["save_sales_notes", "edit_sales_playbook"],
  // The owner's own playbook file gives the next step in its own words, so it isn't known here.
  nextStep: (b) => (playbookFile(b) ? null : nextStepAction(b.sales_playbook, b.sales)),
  outcomes: [],
});
