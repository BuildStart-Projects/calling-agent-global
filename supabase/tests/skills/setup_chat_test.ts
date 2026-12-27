// Whole turns of the setup chat against made-up AI replies. The AI itself is never called.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeDb } from "../support/fake-db.ts";
import { agentTables, type Skills } from "../prompts/agents.ts";
import { forgotToSave, openSession, runTurn } from "../../functions/_shared/setup-chat.ts";
import { digestText, mergeDigests, parseLines } from "../../functions/_shared/file-reading.ts";

const read = (f: string) => Deno.readTextFile(new URL(`../../migrations/${f}`, import.meta.url));
const newest = await read("20261227000048_greetings_and_playbook_files.sql");
const sql = (await read("20261224000043_setup_chat_per_skill.sql")).replace("('orchestrator.base', 3,", "('old', 3,") + newest;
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
  const turn = async (mode: string, input: { message?: string | null; docs?: string[]; confirm?: boolean; skill?: string; failed?: string[] }, ...replies: Reply[]) => {
    const session = await openSession(db, t.agents[0], { mode, skillKey: input.skill, questions: { main: 5, helper: 3 } });
    const events: Array<[string, any]> = [], real = globalThis.fetch;
    Deno.env.set("OPENROUTER_API_KEY", "test");
    globalThis.fetch = ((_u: string, init: RequestInit) => {
      prompts.push(JSON.parse(init.body as string).messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content.map((c: any) => c.text).join(""))).join("\n====\n"));
      const r = replies.shift() ?? "down";
      return Promise.resolve(r === "down" ? new Response("{}", { status: 402 }) : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(r) }, finish_reason: "stop" }], usage: { prompt_tokens: 0, completion_tokens: 0 } })));
    }) as any;
    try {
      await runTurn({ send: (e, d) => events.push([e, structuredClone(d)]), db, agent: t.agents[0], workspace: t.workspaces[0], session, message: input.message ?? null, attachmentIds: input.docs ?? [], failedFiles: input.failed, confirm: input.confirm ?? null, model: "m", free: true, requestId: "r" });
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
  assert(p.includes("set_handoff_phone, save_sales_notes, edit_sales_playbook, set_availability)") && /^- set_availability/m.test(p), "the tools of the skills"); assert(!/\{\{/.test(p), "every placeholder is filled");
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

const PRICES = `I| Chat Starter | 4999 | LKR | | per month, 500 contacts | Normal price=6999
I| Chat Growth | 10,999 | LKR | | per month
?I| Calls Pro | 1999 | LKR
I| Haircut | 3000
B| website | chat.example
B| name | Other Name
H| mon-fri | 09:00-17:00
Q| Is there a contract? | No, cancel any month.`;
const file = (id: string, lines: string, filename = "prices.jpg") => { const digest = mergeDigests([parseLines(lines).digest]); return { id, agent_id: "a1", filename, status: "ready", digest, digest_summary: digestText(digest), raw_text: null, created_at: id }; };

Deno.test("a file is saved by its number; unclear items and clashes are shown first", async () => {
  const w = world("sales");
  w.t.documents.push(file("d1", PRICES));
  w.bp().data.business = { ...w.bp().data.business, name: "My Salon" };
  const r = await w.turn("knowledge", { docs: ["d1"] }, act("save_from_file", { file: 1 }, { reply: "I saved the list." }));
  assertEquals(w.prompts.length, 1, "one call for the whole list");
  assert(w.prompts[0]!.includes("[FILE 1: prices.jpg]") && w.prompts[0]!.includes("1. Chat Starter 4,999 LKR · Normal price 6,999"));
  const item = (n: string) => w.t.catalog_items.find((c: any) => c.name === n);
  assertEquals([item("Chat Starter").price_minor, item("Chat Starter").description, item("Chat Starter").source], [499_900, "per month, 500 contacts · Normal price: 6,999 LKR", "document"]);
  assertEquals([item("Chat Growth").price_minor, item("Haircut").price_minor, item("Calls Pro")], [1_099_900, 300_000, undefined], "an item that was there gets its new price");
  assertEquals([w.bp().data.business.name, w.bp().data.business.website], ["My Salon", "chat.example"]);
  assertEquals(r.get("suggestions").items.map((i: any) => i.text), ["Added Calls Pro · 1,999 LKR", "Business name: My Salon → Other Name", "Opening hours: Mon–Fri 09:00–18:00; Sat 10:00–15:00 → Mon–Fri 09:00–17:00"]);
  assertEquals(w.t.agent_blueprint_versions.length, 1, "one entry to undo");
});

Deno.test("only a part of a file, or its other price, also later in the chat", async () => {
  const w = world("sales");
  w.t.documents.push(file("d1", PRICES));
  await w.turn("knowledge", { message: "Only the starter", docs: ["d1"] }, act("save_from_file", { file: 1, only: ["Starter"] }));
  assertEquals(w.t.catalog_items.some((c: any) => c.name === "Chat Growth"), false);
  await w.turn("knowledge", { message: "Use the normal price, and add number 2" }, act("save_from_file", { file: "1", only: [1, 2], price_label: "normal price" }));
  assert(w.prompts.at(-1)!.includes("file 1 = prices.jpg, 4 items"));
  assertEquals(w.t.catalog_items.filter((c: any) => /^Chat/.test(c.name)).map((c: any) => c.price_minor), [699_900, 1_099_900]);
});

Deno.test("a pasted list is saved by the chat itself, whatever small mistakes the AI makes in it", async () => {
  const w = world("sales", { empty: true });
  const r = await w.turn("onboarding", { message: '{"name":"Chat Starter","price":4999},{"name":"Land plot","price":"25,000,000"},{"name":"Demo"}' }, act("upsert_catalog_items", { items: [
    { name: "Chat Starter", kind: "package", price: "4,999", currency: "Rs.", description: null, duration_minutes: null }, { name: "Land plot", price: 25_000_000, kind: null }, { name: "Demo", kind: "service", price: null }] }));
  assertEquals(w.t.catalog_items.map((c: any) => [c.name, c.price_minor]), [["Chat Starter", 499_900], ["Land plot", 2_500_000_000], ["Demo", null]]);
  assertEquals(r.get("saved").lines.length, 3);
});

Deno.test("saying it is saved without saving it is corrected before the owner sees it", async () => {
  const w = world("sales", { empty: true });
  const r = await w.turn("onboarding", { message: "Starter is 4999 and Growth is 10999" }, { reply: "I found 2 packages. You can add them below.", actions: [] }, act("upsert_catalog_items", { items: [{ name: "Starter", price: 4999 }, { name: "Growth", price: 10999 }] }));
  assertEquals([w.t.catalog_items.length, r.get("token").text, w.prompts.length], [2, "Saved.", 2]);
  await w.turn("onboarding", { message: "Thanks" }, { reply: "You're welcome.", actions: [] });
  assertEquals(w.prompts.length, 3, "small talk costs one call");
  assert(forgotToSave("මම ඒවා එකතු කළා", "ok", "", 0) && !forgotToSave("Which one?", "The one for 4999", "Starter 4999", 0));
});

Deno.test("changing something about an item never touches its name", async () => {
  const w = world("sales"), it = w.t.catalog_items[0], name = it.name;
  const r = await w.turn("knowledge", { message: "that one includes landline calls" }, act("upsert_catalog_items", { items: [{ match_ref: it.ref, description: "Includes landline calls" }] }));
  assertEquals([it.name, it.description, r.get("saved").lines[0].text], [name, "Includes landline calls", `${name}: description changed`]);
  it.duration_minutes = 600;
  await w.turn("knowledge", { message: "it has no duration" }, act("upsert_catalog_items", { items: [{ match_ref: it.ref, duration_minutes: 0 }] }));
  assertEquals([it.duration_minutes, it.name], [null, name]);
  const n = w.t.catalog_items.length, wrong = [{ description: "x" }, { match_ref: "s99", description: "x" }, { name: "undefined", price: null }];
  await w.turn("knowledge", { message: "and this" }, act("upsert_catalog_items", { items: wrong }), { reply: "Which one?", actions: [] });
  assertEquals([w.t.catalog_items.length, w.t.catalog_items.some((c: any) => !c.name || c.name === "undefined")], [n, false]);
  await w.turn("knowledge", { message: "remove it" }, act("upsert_catalog_items", { items: [{ match_ref: it.ref, remove: true }] }));
  assertEquals(w.t.catalog_items.length, n - 1);
});

const SCRIPT = `# Playbook\nSTAGE 1: Greeting\n  > "Hello Sir, this is Hasini from {business_name}. Do you have two minutes to talk?"\nRULE 01: Never argue.`;
Deno.test("a playbook file is never saved as products", async () => {
  const w = world("sales"), before = w.t.catalog_items.length, faqs = w.t.faqs.length, doc = { ...file("d1", "S| playbook\nI| STAGE 1\nI| RULE 01\nI| DEMO 04 | 4\nI| Starter Plan | 7999\nQ| Too expensive? | Say it pays back.\nN| Speak warmly", "playbook.md"), raw_text: SCRIPT };
  w.t.documents.push(doc);
  const r = await w.turn("knowledge", { message: "take this as the sales playbook", docs: ["d1"] }, act("save_from_file", { file: 1 }));
  assertEquals([w.t.catalog_items.length, w.t.faqs.length, r.get("saved")], [before, faqs, undefined]);
  assertEquals(r.get("suggestions").items.map((i: any) => i.text), ["Added Starter Plan · 7,999 USD"], "a price in it is shown to the owner");
  assert(w.prompts[0]!.includes("a script or playbook. She doesn't follow it yet") && w.prompts[0]!.includes("Sales playbook card") && !w.prompts[0]!.includes("[PLAYBOOK:"));
  w.bp().data.sales_playbook_file = { filename: "playbook.md", content: SCRIPT.replace(/\n/g, "\n\n"), uploaded_at: "" };
  const calls = w.prompts.length;
  await w.turn("knowledge", { message: "do you follow this?", docs: ["d1"] }, { reply: "Yes, she follows it.", actions: [] });
  assert(w.prompts.at(-1)!.includes("already follows this playbook") && w.prompts.length === calls + 1);
});

Deno.test("two greetings: the right one is named, and a line from the playbook is really in it", async () => {
  const w = world("sales"), calling = () => w.t.channel_configs.find((c: any) => c.channel === "calling");
  w.bp().data.sales_playbook_file = { filename: "p.md", content: SCRIPT, uploaded_at: "" };
  const r = await w.turn("knowledge", { message: "Change the greeting to: Hi, Salon here!" }, act("set_calling_greeting", { greeting: "Hi, Salon here!" }));
  assert(r.get("saved").lines[0].text.startsWith("Greeting when answering: "));
  assert(!w.prompts[0]!.includes("Never argue"), "the playbook isn't paid for with every message");
  const made = { greeting: "Hi, I am Hasini. How can I help you today?" }, line = "Hello Sir, this is Hasini from My Salon. Do you have two minutes to talk?";
  await w.turn("knowledge", { message: "use the greeting in the sales playbook" }, act("set_calling_greeting", made), act("set_calling_greeting", { greeting: line, from_playbook: true }));
  assert(w.prompts[1]!.includes("[PLAYBOOK: p.md]") && w.prompts[1]!.includes("Never argue") && w.prompts[2]!.includes("not in the playbook"));
  assertEquals(calling().greeting, line, "its own words were refused, the real line was saved");
  await w.turn("knowledge", { message: "make a new one that fits the playbook" }, act("set_calling_greeting", { ...made, from_playbook: false }));
  assertEquals(calling().greeting, made.greeting);
  await w.turn("knowledge", { message: "forget the playbook, say: Good morning, Lotus here" }, act("set_calling_greeting", { greeting: "Good morning, Lotus here" }));
  assertEquals(calling().greeting, "Good morning, Lotus here", "the owner's own words are always fine");
  const cb = await w.turn("knowledge", { message: "when she calls back: Hi, you called us?" }, act("set_calling_greeting", { callback_greeting: "Hi, you called us?" }));
  assert(cb.get("saved").lines[0].text.startsWith("Greeting when calling back: ") && calling().greeting === "Good morning, Lotus here");
});

Deno.test("a file that couldn't be read is never described", async () => {
  const w = world("sales");
  await w.turn("knowledge", { message: "these are the prices", failed: ["photo.jpg"] }, { reply: "I couldn't open photo.jpg.", actions: [] });
  assert(w.prompts[0]!.includes("tried to attach photo.jpg, but it could not be read") && !w.prompts[0]!.includes("- save_from_file:"));
});

Deno.test("everything on the cards can be changed by asking", async () => {
  const w = world("sales", { skills: { main: "sales", helpers: ["booking"] } });
  const all = async (message: string, ...actions: Array<[string, unknown]>) => { const r = await w.turn("knowledge", { message }, { reply: "Done.", actions: actions.map(([tool, args]) => ({ tool, args })) }, { reply: "Not everything.", actions: [] }, { reply: "Not everything.", actions: [] }); return r.get("saved")?.lines.map((l: any) => l.text) ?? []; };
  w.t.availability_rules = [1, 2, 6].map((weekday) => ({ agent_id: "a1", weekday, start_time: "09:00:00", end_time: "17:00:00", source: "ai" }));
  assertEquals(await all("Saturday 10 to 2", ["set_availability", { weekly: { sat: [["10:00", "14:00"]] } }]), ["Booking hours: Mon–Tue 09:00–17:00; Sat 09:00–17:00 → Mon–Tue 09:00–17:00; Sat 10:00–14:00"], "the other days stay");
  await all("Closed on Saturday", ["set_availability", { weekly: { sat: [] } }]);
  assertEquals(w.t.availability_rules.map((r: any) => r.weekday), [1, 2]);
  assertEquals(await all("Closed on 31 Dec 2026", ["set_availability", { exceptions: [{ date: "2026-12-31", closed: true }] }]), ["Closed on 2026-12-31"]);
  assertEquals(await all("Open on the 31st after all", ["set_availability", { exceptions: [{ date: "2026-12-31", remove: true }] }]), ["2026-12-31 is a normal day again"]);
  await all("Address is 5 Main St", ["update_blueprint", { business: { address: "5 Main St", website: null } }]);
  assertEquals(await all("Remove the address", ["update_blueprint", { clear: ["business.address"] }]), ["Address: 5 Main St → empty"]);
  assertEquals(await all("Ask for the address when booking", ["update_blueprint", { collect_fields: ["address"], collect_for: "booking" }]), ["Bookings: details to collect: address"]);
  assertEquals((await all("Say welcome!", ["set_messages", { welcome_message: "Welcome!", emoji_level: "none" }])).length, 2);
  w.t.faqs = [{ id: "q1", agent_id: "a1", question: "Do you deliver?", answer: "No", locked: false }];
  assertEquals(await all("We deliver now", ["upsert_faqs", { faqs: [{ match_question: "do you deliver", answer: "Yes" }] }]), ["Changed the question “Do you deliver?”"]);
  assertEquals(await all("remove that question", ["upsert_faqs", { faqs: [{ match_question: "Do you deliver?", remove: true }] }]), ["Removed the question “Do you deliver?”"]);
  w.bp().data.sales_playbook = { customer_types: [{ name: "Parents", how_to_spot: "", problems: [], pitch_points: ["Safe"] }], discovery_questions: [], objections: [], proof: [], offer: null, next_step: { action: "demo", how: "" }, never_say: [] };
  assertEquals(await all("Too expensive? Say monthly is fine", ["edit_sales_playbook", { objection: { objection: "Too expensive", answer: "You can pay monthly" }, never_say: "Cheap" }]), ["Sales playbook: added the answer to “Too expensive”, never say “Cheap”"]);
  assertEquals(w.bp().data.sales_playbook.objections.length, 1);
  assertEquals(await all("Remove parents", ["edit_sales_playbook", { remove: ["Parents"] }]), [], "a playbook keeps at least one customer type");
  assertEquals(await all("Remove hair colour", ["upsert_catalog_items", { items: [{ match_ref: w.t.catalog_items[0].ref, name: "Hair colour", remove: true }] }]), ["Removed Hair colour"]);
});

Deno.test("the AI is down: the message is kept, and trying again uses it with its files", async () => {
  const w = world("sales");
  w.t.documents.push({ id: "d1", agent_id: "a1", filename: "menu.pdf", status: "ready", digest_summary: "Facial 4000", raw_text: "" });
  const r = await w.turn("onboarding", { message: "Here", docs: ["d1"] }, "down");
  assertEquals([r.names, w.t.orchestrator_messages.length, r.session.questions_asked], [["ai_unavailable", "readiness"], 1, 0]);
  const again = await w.turn("onboarding", {}, ask("Next?"));
  assertEquals([again.names, w.t.orchestrator_messages.length], [["question", "readiness"], 2]);
  assert(w.prompts.at(-1)!.includes("[FILE TEXT: menu.pdf]"));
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
