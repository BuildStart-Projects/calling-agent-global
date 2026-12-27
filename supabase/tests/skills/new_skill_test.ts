// Proof that a skill can be added without changing the core: a made-up "Quotes" skill, never shown to users, is added the
// way reports/HOW_TO_ADD_A_SKILL.md says. If this test needs a change outside the new skill, the design was broken.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { buildAll } from "../../../tools/prompt-check/build.ts";
import { agentTables } from "../prompts/agents.ts";
import { world } from "../support/world.ts";
import { baseSettings, defineSkill } from "../../functions/_shared/skills/types.ts";
import { SKILLS, campaignOutcomes, missingCampaignSkill, outcomeFromTools, skillByKey, toAgentSkills } from "../../functions/_shared/skills/registry.ts";
import { addHelpers, checkCombination, skillStatus, turnOff, turnOn } from "../../functions/_shared/agent-skills.ts";
import { loadSetupFacts, setupOf } from "../../functions/_shared/setup.ts";

let added = 0;
const quotes = defineSkill({
  key: "quotes", version: 1, name: "Quotes", description: "Sends a written quote.",
  roles: ["main", "helper"], helpersAllowed: [],
  prompts: { calling: { main: "skill.quotes.calling.main", helper: "skill.quotes.calling.helper" }, messaging: { main: "skill.quotes.messaging.main", helper: "skill.quotes.messaging.helper" }, setup: "skill.quotes.setup" },
  promptVars: () => ({ quote_days: 3 }), catalogHeading: "What we quote for",
  tools: [{ decl: { name: "send_quote", description: "Sends a quote.", parameters: { type: "object", properties: { what: { type: "string" } }, required: ["what"] } }, run: (a) => Promise.resolve({ ok: true, sent: a.what }) }],
  settings: baseSettings.extend({ valid_days: baseSettings.shape.collect_fields }),
  requirements: [{ key: "area", label: "area you quote in", card: "business", required: true, done: (k) => Boolean(k.blueprint.quote_area) }],
  customerWants: "a written quote", outcomes: [{ outcome: "quoted", tool: "send_quote", rank: 3 }], campaignGoals: ["quote_follow_up"],
  onAdd: () => { added++; return Promise.resolve(); },
});
const TEXTS = ["calling", "messaging"].flatMap((ch) => [
  { key: `skill.quotes.${ch}.main`, version: 1, active: true, body: "Send the customer a quote.\n---\nQUOTES\n- Ask what they need." },
  { key: `skill.quotes.${ch}.helper`, version: 1, active: true, body: "QUOTES\nWhen the customer wants a quote, use send_quote. It is valid for {{quote_days}} days." },
]);

/** One line in the registry, and "Sales may have it as a helper". Taken out again afterwards. */
async function withQuotes(run: () => Promise<void>) {
  const sales = skillByKey("sales")!;
  SKILLS.push(quotes); sales.helpersAllowed.push("quotes");
  try { await run(); } finally { SKILLS.pop(); sales.helpersAllowed.pop(); }
}

Deno.test("a new skill: prompt, tools and results in calls and chat", () => withQuotes(async () => {
  for (const market of ["local", "global"] as const) {
    const t = agentTables("sales", market, { skills: { main: "sales", helpers: ["quotes"] } });
    t.prompt_templates!.push(...TEXTS);
    const [b] = await buildAll(t as any), engine = b!.engine as any;
    for (const p of [b!.calling, b!.messaging]) assert(p.includes("use send_quote. It is valid for 3 days."), "its text is in the prompt, with its own variable");
    assert(engine.tools.some((x: any) => x.name === "send_quote"));
    assert((b!.chat_tools as any[]).some((x) => x.name === "send_quote"));
    assert(engine.tools.find((x: any) => x.name === "record_campaign_outcome").parameters.properties.outcome.enum.includes("quoted"));
    // As the main skill too.
    const m = agentTables("sales", market, { skills: { main: "quotes" } });
    m.prompt_templates!.push(...TEXTS);
    const [alone] = await buildAll(m as any);
    assert(alone!.calling.includes("Send the customer a quote.") && alone!.calling.includes("What we quote for"));
  }
}));

Deno.test("a new skill: added, set up, used, switched off", () => withQuotes(async () => {
  checkCombination("sales", ["quotes", "booking"]);
  const w = world("sales");
  added = 0;
  await addHelpers(w.db, w.agent, "UTC", ["quotes"]);
  assertEquals([added, w.states()], [1, { sales: "main on", quotes: "helper setting up" }]);
  const setup = async () => setupOf(w.t.agent_skills, await loadSetupFacts(w.db, "a1"));
  assertEquals((await setup()).missing.map((m) => `${m.group_name}: ${m.label}`), ["Quotes: area you quote in"]);
  await assertRejects(() => turnOn(w.db, w.agent, "UTC", "quotes"), Error, "Quotes still needs area you quote in");
  assertEquals((await w.tool("send_quote", { what: "a roof" })).ok, false);

  w.t.agent_blueprints[0].data.quote_area = "Colombo";
  await turnOn(w.db, w.agent, "UTC", "quotes");
  assertEquals(await w.tool("send_quote", { what: "a roof" }), { ok: true, sent: "a roof" });
  const on = toAgentSkills(w.t.agent_skills);
  assert(campaignOutcomes(on).includes("quoted"));
  assertEquals(outcomeFromTools([{ name: "send_quote", result: { ok: true } }]), "quoted");
  assertEquals(missingCampaignSkill(on, "quote_follow_up"), null);

  w.t.campaigns.push({ id: "c1", agent_id: "a1", goal_type: "quote_follow_up", status: "running" });
  await turnOff(w.db, w.agent, "quotes");
  assertEquals(w.t.campaigns[0].status, "paused");
  assertEquals((await skillStatus(w.db, "a1")).map((s) => `${s.key} ${s.state}`), ["sales on", "quotes off"]);
}));
