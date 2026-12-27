// The skill contract. A skill is one folder with everything about it: prompt texts, tools, settings, setup requirements
// and results. The core (compiler, tool runner, campaigns, webhook) only talks to the registry and never names a skill.
// A skill may use the core, never another skill.
import { z, type ZodTypeAny } from "npm:zod@3.25.76";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { RuntimeCtx } from "../runtime-tools.ts";
import type { Discount } from "../discounts.ts";

export type SkillRole = "main" | "helper";
export type ToolDecl = { name: string; description: string; parameters: Record<string, unknown> };
export type SkillTool = {
  decl: ToolDecl;
  /** When the declaration depends on the agent (e.g. a discount is set). */
  declFor?: (c: PromptCtx) => ToolDecl;
  run: (args: Record<string, any>, ctx: RuntimeCtx) => Promise<Record<string, unknown>>;
};
/** What a skill may use to fill its prompt texts. */
export type PromptCtx = { blueprint: Record<string, any>; discount?: Discount | null };

/** What setup is checked against. */
export type SetupFacts = {
  blueprint: Record<string, any>;
  catalog: Array<{ price_minor: number | null; duration_minutes: number | null; bookable: boolean; orderable: boolean }>;
  /** Weekdays with booking hours. */
  bookingDays: number;
  /** Where alerts go when a customer wants a person. */
  handoffPhone?: string | null;
};
/** Something setup needs. `card`: the card in the dashboard where it is filled in. */
export type Requirement = { key: string; label: string; card: string; required: boolean; done: (k: SetupFacts, settings: Record<string, any>) => boolean };

/** Settings every skill has. `collect_fields`: the details this skill asks for (the main skill falls back to the agent's list). */
export const baseSettings = z.object({ collect_fields: z.array(z.string().trim().min(1).max(60)).max(10).optional() }).strict();

export type Skill = {
  key: string;
  name: string;
  description: string;
  version: number;
  roles: SkillRole[];
  /** As the main skill: which helpers it can have. The allowed combinations come from here. */
  helpersAllowed: string[];
  /** Keys in prompt_templates (editable in the admin dashboard). A main text is "objective\n---\nsteps"; a helper text is
   *  one short block: when the customer wants it, what to do, then back to the main job. Never style, length or numbers. */
  prompts: { calling: { main: string; helper?: string }; messaging: { main: string; helper?: string }; /** What the setup chat finds out. */ setup: string };
  /** Only this skill's own prompt variables. */
  promptVars: (c: PromptCtx) => Record<string, unknown>;
  /** Heading of the catalogue when this is the only skill. */
  catalogHeading: string;
  tools: SkillTool[];
  /** Its own version of core tools, used only as the main skill (e.g. Sales' capture_lead). */
  coreTools?: Record<string, ToolDecl>;
  /** Main skill only: a playbook written for this agent, part of its prompts. */
  playbook?: {
    prompt: (blueprint: Record<string, any>, maxChars: number) => string;
    /** The owner's own file, used word for word (null = none). */
    ownFile: (blueprint: Record<string, any>) => string | null;
  };
  /** Main skill only: persuades the customer, so the speaking style includes the sales examples. */
  persuasive?: boolean;
  settings: ZodTypeAny;
  requirements: Requirement[];
  /** Actions of the setup chat (orchestrator-tools.ts) that only make sense with this skill. */
  setupTools?: string[];
  /** Main skill only: the next step it leads to ("visit", "order"…); null when it isn't known. */
  nextStep?: (blueprint: Record<string, any>) => string | null;
  /** As a helper: the next steps it can finish on the call, and how to say them. */
  completesNextSteps?: { actions: string[]; phrase: string };
  /** As a helper: what the customer wants when it's needed ("to book a time"). */
  customerWants?: string;
  /** Results it adds to calls and campaigns, each proven by a tool that succeeded. The highest rank wins. */
  outcomes: Array<{ outcome: string; tool: string; rank: number }>;
  /** Its bookings' hours (availability_rules) are shown in the prompt. */
  usesBookingHours?: boolean;
  /** How catalogue items it covers are marked, and which column says so. */
  covers?: { column: "bookable" | "orderable"; mark: string; preselect: (i: { duration_minutes: number | null }) => boolean };
  /** Its tools apply the discount themselves. */
  appliesDiscount?: boolean;
  /** Confirmation calls that belong to it (confirmation_calls.kind), and campaigns that need it. */
  confirmationKind?: "booking" | "order";
  campaignGoals?: string[];
  /** Runs when the skill is added to an agent (e.g. create its settings row). Must be safe to run twice. */
  onAdd?: (db: SupabaseClient, agentId: string, timezone: string) => Promise<void>;
};

const isList = (v: unknown) => Array.isArray(v) && v.length > 0;
/** "Details to collect": the skill's own list, or the agent's. */
export const collectsDetails = (k: SetupFacts, settings: Record<string, any>) => isList(settings.collect_fields) || isList(k.blueprint.collect_fields);

/** Checks the parts that would otherwise fail quietly. */
export function defineSkill(s: Skill): Skill {
  if (!/^[a-z_]{2,40}$/.test(s.key)) throw new Error(`Invalid skill key ${s.key}`);
  if (s.roles.includes("helper") && !(s.prompts.calling.helper && s.prompts.messaging.helper)) throw new Error(`Skill ${s.key} has no helper texts`);
  return s;
}
