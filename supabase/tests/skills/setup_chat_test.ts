// Whole turns of the setup chat against made-up AI replies. The AI itself is never called.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeDb } from "../support/fake-db.ts";
import { agentTables, type Skills } from "../prompts/agents.ts";
import { openSession, runTurn } from "../../functions/_shared/setup-chat.ts";

const sql = await Deno.readTextFile(new URL("../../migrations/20261224000043_setup_chat_per_skill.sql", import.meta.url));
const TEMPLATES = [...sql.matchAll(/\('([a-z_.]+)', (\d+), \$t\$([\s\S]*?)\$t\$/g)].map((m) => ({ id: m[1], key: m[1], version: Number(m[2]), body: m[3], active: true }));
for (const key of ["orchestrator.mode.knowledge", "playbook.generic"]) TEMPLATES.push({ id: key, key, version: 1, body: `(${key})`, active: true });

type Reply = Record<string, unknown> | "down";
function world(line: "sales" | "booking" | "order", o: { skills?: Skills; status?: string; data?: Record<string, unknown>; empty?: boolean } = {}) {
  const t = agentTables(line, "global", { id: "a1", ...o }) as any;
  Object.assign(t.agents[0], { status: o.status ?? "draft", created_at: "2026-12-24" });
  Object.assign(t.agent_blueprints[0], { field_meta: {}, version: 1, ...(o.empty ? { data: {} } : {}) });
  if (o.empty) { t.catalog_items = []; t.availability_rules = []; }
  t.prompt_templates.push(...TEMPLATES); t.orchestrator_sessions = []; t.orchestrator_messages = []; t.documents = []; t.availability_exceptions = []; t.industry_playbooks = []; t.usage_events = [];
  const db = fakeDb(t, { charge_usage: () => null, record_usage: () => null }), prompts: string[] = [];
  let seq = 0;
  const turn = async (mode: string, input: { message?: string | null; docs?: string[]; confirm?: boolean; skill?: string }, ...replies: Reply[]) => {
    const session = await openSession(db, t.agents[0], { mode, skillKey: input.skill, questions: { main: 5, helper: 3 } });
    const events: Array<[string, any]> = [], real = globalThis.fetch;
    Deno.env.set("OPENROUTER_API_KEY", "test");
    globalThis.fetch = ((_u: string, init: RequestInit) => {
      prompts.push(JSON.parse(init.body as string).messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content.map((c: any) => c.text).join(""))).join("\n====\n"));
      const r = replies.shift() ?? "down";
      return Promise.resolve(r === "down" ? new Response("{}", { status: 402 }) : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(r) }, finish_reason: "stop" }], usage: { prompt_tokens: 0, completion_tokens: 0 } })));
    }) as any;
    try {
      await runTurn({ send: (e, d) => events.push([e, structuredClone(d)]), db, agent: t.agents[0], workspace: t.workspaces[0], session, message: input.message ?? null, attachmentIds: input.docs ?? [], confirm: input.confirm ?? null, model: "m", free: true, requestId: "r" });
    } finally { globalThis.fetch = real; Deno.env.delete("OPENROUTER_API_KEY"); }
    for (const m of t.orchestrator_messages) m.created_at = m.seq ??= String(++seq).padStart(6, "0"); // same-millisecond rows keep their order
    return { events, names: events.map((e) => e[0]), get: (n: string) => events.find((e) => e[0] === n)?.[1], session: t.orchestrator_sessions.find((s: any) => s.id === session.id) };
  };
  return { t, db, turn, prompts, bp: () => t.agent_blueprints[0] };
}
const ask = (text: string, more: Record<string, unknown> = {}) => ({ reply: "", actions: [], question: { text, suggestions: ["A", "B"], why: "So she can answer." }, finish: null, off_topic: false, ...more });
const act = (tool: string, args: unknown, more: Record<string, unknown> = {}) => ({ reply: "Saved.", actions: [{ tool, args }], question: null, finish: null, off_topic: false, ...more });

Deno.test("first setup: 5 questions and 3 for each helper, only about the chosen skills", async () => {
  const w = world("sales", { skills: { main: "sales", helpers: ["booking"] }, empty: true });
  Object.assign(w.t.agent_skills[1], { enabled: false, enabled_at: null });
  const r = await w.turn("onboarding", {}, ask("What does your business do?"));
  assertEquals([r.session.max_questions, r.session.questions_asked, r.get("question").why], [8, 1, "So she can answer."]);
  assertEquals(r.names, ["question", "readiness"]);
  const p = w.prompts[0]!;
  assert(p.includes("SALES: she") && p.includes("BOOKINGS: she") && !p.includes("ORDERS: she") && p.includes("Sales (main skill), Bookings (helps)"));
  assert(p.includes("set_handoff_phone, save_sales_notes, set_availability)") && /^- set_availability/m.test(p), "the tools of the skills"); assert(!/\{\{/.test(p), "every placeholder is filled");
  assert(p.includes("weekly booking hours (Bookings)"));
  // Adding a skill while setup is going on adds questions.
  w.t.agent_skills.push({ agent_id: "a1", skill_key: "order", role: "helper", enabled: false, enabled_at: null, settings: {} });
  assertEquals((await w.turn("onboarding", { message: "A salon" }, ask("Next?"))).session.max_questions, 11);
});

Deno.test("setup ends by itself after the last question, and says what is missing", async () => {
  const w = world("booking", { empty: true });
  for (let i = 0; i < 5; i++) await w.turn("onboarding", { message: `m${i}` }, ask(`q${i}`));
  const r = await w.turn("onboarding", { message: "bye" }, { reply: "Thanks.", actions: [], question: null });
  assert(r.names.includes("done"));
  assertEquals([r.session.status, w.t.agents[0].status, r.get("readiness").setup.blocking.length], ["completed", "draft", 3], "still a draft: something required is missing");
  const full = world("booking");
  await full.turn("onboarding", { message: "That's all" }, { reply: "Done.", actions: [], question: null, finish: { summary: "ok" } });
  assertEquals(full.t.agents[0].status, "ready");
});

Deno.test("a turn is one history entry with a receipt", async () => {
  const w = world("sales");
  const r = await w.turn("knowledge", { message: "Colour is 9500 now, and give 5% off if they pay in full" }, { reply: "Done.", actions: [{ tool: "upsert_catalog_items", args: { items: [{ kind: "service", name: "hair colour", price: 9500 }] } }, { tool: "set_discount", args: { type: "percent", value: 5, when: ["paid_in_full"] } }], question: null });
  assertEquals(w.t.agent_blueprint_versions.length, 1);
  assertEquals(r.get("saved").lines.map((l: any) => l.text), ["hair colour: renamed from Hair colour, price 9,000 → 9,500 USD", "Discount: up to 5% when the customer will pay in full today"]);
  assertEquals(w.t.catalog_items[0].duration_minutes, 90, "what wasn't mentioned stays");
  assertEquals(w.t.orchestrator_messages.at(-1).events.find((e: any) => e.type === "saved").change_id, "v-2");
  assertEquals([r.names.at(-2), r.names.at(-1), r.get("live").live], ["readiness", "live", "saved"]);
});

Deno.test("an invented number is never saved", async () => {
  const w = world("sales");
  await w.turn("knowledge", { message: "Give a small discount" }, act("set_discount", { type: "percent", value: 10 }), { reply: "How much?", actions: [], question: null });
  assertEquals([w.bp().data.pricing, w.t.agent_blueprint_versions], [undefined, undefined]);
});

Deno.test("a value the owner set by hand: asked first, then changed", async () => {
  const locked = () => { const w = world("sales"); Object.assign(w.t.catalog_items[0], { locked: true, source: "user" }); return w; };
  const change = act("upsert_catalog_items", { items: [{ kind: "service", name: "Hair colour", price: 9500 }] });
  let w = locked();
  const r = await w.turn("onboarding", { message: "Colour is 9500" }, { ...change, question: { text: "Next?" } });
  assertEquals([w.t.catalog_items[0].price_minor, r.names, r.session.questions_asked], [900_000, ["confirm", "readiness"], 0], "no other question at the same time");
  const yes = await w.turn("onboarding", { confirm: true }, ask("Next?"));
  assertEquals([w.t.catalog_items[0].price_minor, w.t.catalog_items[0].locked], [950_000, true]);
  assert(w.prompts.at(-1)!.includes("Already saved by the system") && yes.names.includes("question") && yes.names.includes("saved"));
  // By words, and only what the AI understood as a yes.
  w = locked(); await w.turn("knowledge", { message: "Colour is 9500" }, change);
  await w.turn("knowledge", { message: "yes please" }, { reply: "Changed.", actions: [], question: null, confirm_locked: true });
  assertEquals(w.t.catalog_items[0].price_minor, 950_000);
  w = locked(); await w.turn("knowledge", { message: "Colour is 9500" }, change);
  await w.turn("knowledge", { message: "what are my hours?" }, { reply: "9 to 6.", actions: [], question: null, confirm_locked: null });
  await w.turn("knowledge", { confirm: true });
  assertEquals(w.t.catalog_items[0].price_minor, 900_000, "an old question can't be answered later");
  w = locked(); await w.turn("knowledge", { message: "Colour is 9500" }, change);
  const no = await w.turn("knowledge", { confirm: false });
  assertEquals([w.t.catalog_items[0].price_minor, no.get("token").text, w.prompts.length], [900_000, "Kept as it was.", 1], "a button needs no AI");
});

Deno.test("facts from a file are suggestions", async () => {
  const w = world("sales");
  w.t.documents.push({ id: "d1", agent_id: "a1", filename: "menu.pdf", status: "ready", digest_summary: "Facial 4000, 45 minutes. Haircut 3000", raw_text: "" });
  const r = await w.turn("knowledge", { docs: ["d1"] }, act("upsert_catalog_items", { items: [{ kind: "service", name: "Facial", price: 4000, duration_minutes: 45 }, { kind: "service", name: "Haircut", price: 3000 }] }, { reply: "Found 2." }));
  assertEquals([w.t.catalog_items.length, w.t.catalog_items[1].price_minor, r.names.includes("saved")], [4, 250_000, false]);
  assertEquals([r.get("suggestions").source, r.get("suggestions").items.map((i: any) => i.text)], ["menu.pdf", ["Added Facial · 45 min · 4,000 USD", "Haircut: price 2,500 → 3,000 USD"]]);
});

Deno.test("the AI is down: the message is kept, and trying again uses it with its files", async () => {
  const w = world("sales");
  w.t.documents.push({ id: "d1", agent_id: "a1", filename: "menu.pdf", status: "ready", digest_summary: "Facial 4000", raw_text: "" });
  const r = await w.turn("onboarding", { message: "Here", docs: ["d1"] }, "down");
  assertEquals([r.names, w.t.orchestrator_messages.length, r.session.questions_asked], [["ai_unavailable", "readiness"], 1, 0]);
  const again = await w.turn("onboarding", {}, ask("Next?"));
  assertEquals([again.names, w.t.orchestrator_messages.length], [["question", "readiness"], 2]);
  assert(w.prompts.at(-1)!.includes("[DOCUMENT menu.pdf]"));
  assertEquals((await w.turn("onboarding", {})).names, ["readiness"], "opening the page again starts nothing");
});

Deno.test("one skill: its own questions while it is set up, an editor afterwards", async () => {
  const w = world("sales", { status: "live", skills: { main: "sales", helpers: ["booking"] } });
  Object.assign(w.t.agent_skills[1], { enabled: false, enabled_at: null }); w.t.availability_rules = [];
  const r = await w.turn("skill", { skill: "booking" }, ask("When can they book?"));
  assertEquals([r.session.max_questions, r.session.skill_key, r.get("question").index], [3, "booking", 1]);
  const p = w.prompts[0]!;
  assert(p.includes("MODE: ONE SKILL (Bookings)") && p.includes("Budget") && p.includes("BOOKINGS: she") && !p.includes("SALES: she") && !p.includes("set_calling_greeting"));
  Object.assign(w.t.agent_skills[1], { enabled: true, enabled_at: "x" });
  await w.turn("skill", { skill: "booking", message: "Hi" }, { reply: "What should change?", actions: [], question: null });
  assert(!w.prompts[1]!.includes("Budget") && w.prompts[1]!.includes("wants to add or change"));
  await assertRejects(() => w.turn("skill", { skill: "order" }), Error, "isn't added");
});
