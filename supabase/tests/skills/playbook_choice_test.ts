// New details against the playbook: the owner chooses, then both say the same, and both agents get it.
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { act, world } from "../support/chat-world.ts";
import { applyChanges, revertChanges } from "../../functions/_shared/agent-changes.ts";
import { compactBlueprint } from "../../functions/_shared/blueprint.ts";
import { compileCalling, compileMessaging, loadCompileContext } from "../../functions/_shared/compiler.ts";
import { editPlaybook, playbookDoc } from "../../functions/_shared/playbook-check.ts";

const FILE = `# Playbook
- Greet warmly.
- Hair colour costs Rs. 9,000/- and takes two hours.

## Offer
Colour is 9,000 this month. 9,000 is our best price.
- Next step: visit the salon.
`;
type W = ReturnType<typeof world>;
const withFile = (o = {}) => { const w = world("sales", { status: "live", ...o }); w.bp().data.sales_playbook_file = { filename: "p.md", content: FILE, uploaded_at: "2026-12-01" }; return w; };
const content = (w: W) => w.bp().data.sales_playbook_file.content as string;
const PRICE = act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500, description: "With wash" }] });
const CONFLICT = { conflicts: [{ detail: 1, playbook_says: "Hair colour is 9,000", new_says: "Hair colour is 9,500", edits: [{ line: 3, old: "9,000", new: "9,500" }, { line: 6, old: "Colour is 9,000", new: "Colour is 9,500" }, { line: 6, old: "month. 9,000", new: "month. 9,500" }] }], adds: [], question: "Your playbook says 9,000. Which one should she use?" };
const prompts = async (w: W) => { const c = await loadCompileContext(w.db, "a1"); return [(await compileCalling(w.db, c)).prompt, (await compileMessaging(w.db, c)).prompt]; };
const both = async (w: W, text: string) => (await prompts(w)).every((p) => p.includes(text));

Deno.test("a detail that contradicts the playbook: nothing of it is saved, the owner is asked", async () => {
  const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = [CONFLICT];
  const r = await w.turn("knowledge", { message: "Hair colour is 9500 now, with wash" }, PRICE);
  assertEquals([w.t.catalog_items[0].price_minor, w.t.catalog_items[0].description, content(w)], [900_000, "With wash", FILE], "only what doesn't contradict is saved");
  assertEquals(r.get("token").text, "Your playbook says 9,000. Which one should she use?", "its own “Saved.” isn't shown");
  const items = r.get("playbook_choice").items;
  assertEquals([items.length, items[0].label, items[0].input.value], [1, "Hair colour", { price_minor: 950_000, price_from: false }]);
  assertEquals(items[0].places[0], { from: "- Hair colour costs Rs. 9,000/- and takes two hours.", to: "- Hair colour costs Rs. 9,500/- and takes two hours." });
  assert(w.compare.asked[0]!.includes("3| - Hair colour costs Rs. 9,000/-") && w.compare.asked[0]!.includes(`"Hair colour" costs 9,500 USD (saved until now: 9,000 USD) [named in line 3]`) && w.compare.asked[0]!.includes("Hair colour is 9500 now"));

  // "Use the new one"
  const yes = await w.turn("knowledge", { choices: ["new"] });
  assertEquals([w.prompts.length, w.compare.asked.length], [1, 1], "a button needs no AI");
  assertEquals(w.t.catalog_items[0].price_minor, 950_000);
  assertEquals(content(w), FILE.replaceAll("9,000", "9,500"), "only those words changed");
  assert(await both(w, "Hair colour costs Rs. 9,500/-") && !(await both(w, "9,000")), "calls and chats have the new text");
  assert((await prompts(w))[0]!.includes("9500 USD"));
  assertEquals([yes.get("token").text, yes.get("saved").lines.length, yes.names.includes("live")], ["Done. She uses the new details, and the playbook says the same now.", 2, true]);
  assertEquals((await w.turn("knowledge", { choices: ["new"] })).get("token").text, "That was already settled.");
  // One undo puts back both.
  await revertChanges(w.db, "a1", w.t.agent_blueprint_versions.at(-1).changes);
  assertEquals([w.t.catalog_items[0].price_minor, content(w)], [900_000, FILE]);
});

Deno.test("keep the playbook: the new detail is dropped", async () => {
  for (const by of ["button", "words"]) {
    const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = [CONFLICT];
    await w.turn("knowledge", { message: "Hair colour is 9500" }, act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500 }] }));
    const r = by === "button" ? await w.turn("knowledge", { choices: ["playbook"] }) : await w.turn("knowledge", { message: "keep the old one" }, { reply: "Okay, she keeps the playbook's price.", actions: [], playbook_choices: ["playbook"] });
    assertEquals([w.t.catalog_items[0].price_minor, content(w), r.get("saved"), w.t.agent_blueprint_versions], [900_000, FILE, undefined, undefined]);
    assertEquals(w.t.orchestrator_messages.find((m: any) => m.events?.some((e: any) => e.type === "playbook_choice")).events.at(-1).items[0].answer, "playbook");
  }
});

Deno.test("answered in words: the same as the button; another topic leaves the question open", async () => {
  const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = [CONFLICT];
  await w.turn("knowledge", { message: "Hair colour is 9500" }, act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500 }] }));
  await w.turn("knowledge", { message: "what are my hours?" }, { reply: "9 to 6.", actions: [], playbook_choices: [null] });
  assert(w.prompts.at(-1)!.includes("1) playbook: Hair colour is 9,000 / new: Hair colour is 9,500"));
  await w.turn("knowledge", { message: "the new one" }, { reply: "Changed, also in the playbook.", actions: [], playbook_choices: ["new"] });
  assertEquals([w.t.catalog_items[0].price_minor, content(w)], [950_000, FILE.replaceAll("9,000", "9,500")]);
});

Deno.test("several at once: one answer for each", async () => {
  const w = withFile(); w.t.catalog_items[0].ref = "s1";
  w.compare.replies = [{ ...CONFLICT, conflicts: [...CONFLICT.conflicts, { detail: 2, playbook_says: "They visit the salon", new_says: "They pay online", edits: [{ line: 7, old: "visit the salon", new: "pay online" }] }] }];
  const r = await w.turn("knowledge", { message: "Colour is 9500 and the next step is to pay" }, { reply: "Saved.", actions: [...PRICE.actions.map((a) => ({ ...a, args: { items: [{ match_ref: "s1", price: 9500 }] } })), { tool: "save_sales_notes", args: { next_step: "pay" } }] });
  assertEquals(r.get("playbook_choice").items.length, 2);
  await w.turn("knowledge", { choices: ["playbook", "new"] });
  assertEquals([w.t.catalog_items[0].price_minor, w.bp().data.sales.next_step, content(w)], [900_000, "pay", FILE.replace("visit the salon", "pay online")]);
  assertEquals(w.t.orchestrator_messages.filter((m: any) => m.role === "user").at(-1).content, "Use the new one for: What an interested customer should do next. Keep the playbook for: Hair colour.");
});

Deno.test("a button answers the card it is on; the same question again replaces the older one", async () => {
  const w = withFile(); w.t.catalog_items[0].ref = "s1";
  const price = (p: number) => act("upsert_catalog_items", { items: [{ match_ref: "s1", price: p }] }), cards = () => w.t.orchestrator_messages.filter((m: any) => m.events?.some((e: any) => e.type === "playbook_choice"));
  const next = { conflicts: [{ detail: 1, playbook_says: "They visit the salon", new_says: "They pay online", edits: [{ line: 7, old: "visit the salon", new: "pay online" }] }], adds: [], question: "?" };
  w.compare.replies = [CONFLICT, next];
  await w.turn("knowledge", { message: "Hair colour is 9500" }, price(9500));
  await w.turn("knowledge", { message: "next step is to pay" }, act("save_sales_notes", { next_step: "pay" }));
  const r = await w.turn("knowledge", { choices: ["new"], under: cards()[0].id });
  assertEquals([w.t.catalog_items[0].price_minor, w.bp().data.sales.next_step, r.get("playbook_answers")], [950_000, "visit", { message_id: cards()[0].id, answers: ["new"] }]);
  await w.turn("knowledge", { choices: ["new"], under: cards()[1].id });
  assertEquals([w.bp().data.sales.next_step, content(w)], ["pay", FILE.replaceAll("9,000", "9,500").replace("visit the salon", "pay online")]);

  const x = withFile(); x.t.catalog_items[0].ref = "s1"; x.compare.replies = [CONFLICT, JSON.parse(JSON.stringify(CONFLICT).replaceAll("9,500", "9,800"))];
  await x.turn("knowledge", { message: "Hair colour is 9500" }, price(9500));
  const again = await x.turn("knowledge", { message: "no, 9800" }, price(9800));
  assertEquals([again.get("playbook_answers").answers, again.get("playbook_choice").items[0].input.value.price_minor], [["replaced"], 980_000]);
  await x.turn("knowledge", { choices: ["new"] });
  assertEquals([x.t.catalog_items[0].price_minor, content(x)], [980_000, FILE.replaceAll("9,000", "9,800")]);

  // Sent again in the correction round: still one question.
  const y = withFile(); y.t.catalog_items[0].ref = "s1"; y.compare.replies = [CONFLICT, CONFLICT];
  const both = { ...price(9500), actions: [...price(9500).actions, { tool: "set_discount", args: { type: "percent", value: 33 } }] };
  assertEquals((await y.turn("knowledge", { message: "Hair colour is 9500, small discount" }, both, price(9500), { reply: "ok", actions: [] })).get("playbook_choice").items.length, 1);
});

Deno.test("wrong edits are sent back once; then nothing is saved at all", async () => {
  const bad = (edit: unknown) => ({ ...CONFLICT, conflicts: [{ ...CONFLICT.conflicts[0], edits: [edit] }] });
  const say = "Hair colour is 9500", change = act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500, description: "With wash" }] });
  for (const [edit, why] of [[{ line: 6, old: "9,000", new: "9,500" }, "more than once"], [{ line: 3, old: "Rs 9,000", new: "9,500" }, "doesn't contain"], [{ line: 3, old: "9,000/- and", new: "9,500/- (yearly 114,000) and" }, "Never calculate"]] as const) {
    const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = [bad(edit), CONFLICT];
    const r = await w.turn("knowledge", { message: say }, change);
    assert(w.compare.asked[1]!.includes(why), w.compare.asked[1]); assert(r.names.includes("playbook_choice"));
  }
  const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = [bad({ line: 3, old: "x y", new: "" }), bad({ line: 3, old: "x y", new: "" })];
  let error = ""; try { await w.turn("knowledge", { message: say }, change); } catch (e) { error = (e as Error).message; }
  assert(error.includes("nothing was saved"));
  assertEquals([w.t.catalog_items[0].price_minor, content(w), w.t.agent_blueprint_versions], [900_000, FILE, undefined]);
});

Deno.test("the comparison can't be reached: nothing is saved, and it is tried again", async () => {
  const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = ["down", "down", "down"];
  const change = act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500 }] });
  assert((await w.turn("knowledge", { message: "Hair colour is 9500" }, change)).names.includes("ai_unavailable"));
  assertEquals(w.t.catalog_items[0].price_minor, 900_000);
  await w.turn("knowledge", {}, change);
  assertEquals(w.t.catalog_items[0].price_minor, 950_000);
});

Deno.test("the playbook was changed meanwhile: nothing is saved, and it says so", async () => {
  const w = withFile(); w.t.catalog_items[0].ref = "s1"; w.compare.replies = [CONFLICT];
  await w.turn("knowledge", { message: "Hair colour is 9500" }, act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500 }] }));
  w.bp().data.sales_playbook_file.content = "# New playbook";
  const r = await w.turn("knowledge", { choices: ["new"] });
  assert(r.get("token").text.includes("nothing was saved"));
  assertEquals([w.t.catalog_items[0].price_minor, content(w)], [900_000, "# New playbook"]);
});

Deno.test("a value the owner set by hand and the playbook: one question, not two", async () => {
  const w = withFile(); Object.assign(w.t.catalog_items[0], { ref: "s1", locked: true, source: "user" }); w.compare.replies = [CONFLICT];
  const r = await w.turn("knowledge", { message: "Hair colour is 9500" }, act("upsert_catalog_items", { items: [{ match_ref: "s1", price: 9500 }] }));
  assertEquals([r.names.includes("confirm"), r.names.includes("playbook_choice")], [false, true]);
  await w.turn("knowledge", { choices: ["new"] });
  assertEquals([w.t.catalog_items[0].price_minor, w.t.catalog_items[0].locked], [950_000, true]);
});

Deno.test("both cards under one message can be answered, in any order", async () => {
  const w = withFile(); Object.assign(w.t.catalog_items[0], { ref: "s1" }); w.bp().field_meta["business.address"] = { locked: true }; w.bp().data.business.address = "Old Road";
  w.compare.replies = [CONFLICT];
  const r = await w.turn("knowledge", { message: "Hair colour is 9500, we moved to New Road" }, { reply: "Saved.", actions: [{ tool: "upsert_catalog_items", args: { items: [{ match_ref: "s1", price: 9500 }] } }, { tool: "update_blueprint", args: { business: { address: "New Road" } } }] });
  assert(r.names.includes("confirm") && r.names.includes("playbook_choice"));
  await w.turn("knowledge", { choices: ["new"] }); await w.turn("knowledge", { confirm: true });
  assertEquals([w.t.catalog_items[0].price_minor, w.bp().data.business.address], [950_000, "New Road"]);
});

Deno.test("a drafted playbook: the next step she uses follows the owner, also when the AI misses it", async () => {
  const w = world("sales", { status: "live" });
  const r = await w.turn("knowledge", { message: "They should pay now" }, act("save_sales_notes", { next_step: "pay" }));
  assertEquals([r.get("playbook_choice").items[0].playbook_says, r.get("playbook_choice").items[0].new_says], ["visit us", "make the payment"]);
  assertEquals(w.bp().data.sales.next_step, "visit");
  await w.turn("knowledge", { choices: ["new"] });
  assertEquals([w.bp().data.sales.next_step, w.bp().data.sales_playbook.next_step], ["pay", { action: "pay", how: "" }], "“Come to the salon” went with it");
  assert(await both(w, "make the payment") && !(await both(w, "Come to the salon")));
});

Deno.test("who buys: it gets into the playbook, because that is what she follows", async () => {
  const w = world("sales", { status: "live" }), say = { message: "Brides buy from us too" }, note = act("save_sales_notes", { who_buys: "Brides" });
  w.compare.replies = [{ conflicts: [], adds: [{ detail: 1, edits: [{ add: { customer_type: { name: "Bride", how_to_spot: "", problems: [], pitch_points: ["a calm fitting before the big day"] } } }] }], question: "" }];
  const r = await w.turn("knowledge", say, note);
  assert(w.compare.asked[0]!.includes("Who usually buys: Brides [ONLY IN PLAYBOOK]"));
  assertEquals(r.get("saved").lines.map((l: any) => l.text), ["Sales playbook: added “Bride: a calm fitting before the big day”", "Who usually buys: Women getting ready for an event → Brides"]);
  assert(await both(w, "a calm fitting before the big day"));
  const f = withFile();
  f.compare.replies = [{ conflicts: [], adds: [{ detail: 1, edits: [{ after: 2, text: "- Brides also buy: talk about the big day." }] }], question: "" }];
  await f.turn("knowledge", say, note);
  assertEquals(content(f), FILE.replace("- Greet warmly.\n", "- Greet warmly.\n- Brides also buy: talk about the big day.\n"));
  assert(await both(f, "- Brides also buy"));
});

Deno.test("adding to the owner's own playbook file; a playbook without room says so", async () => {
  const w = withFile();
  w.compare.replies = [{ conflicts: [], adds: [{ detail: 1, edits: [{ after: 7, text: "- Never say: cheap." }] }], question: "" }];
  await w.turn("knowledge", { message: "Add to the playbook: never say cheap" }, act("edit_sales_playbook", { never_say: "cheap" }));
  assert(content(w).includes("visit the salon.\n- Never say: cheap.\n") && await both(w, "- Never say: cheap."));
  const full = world("sales", { status: "live" });
  full.bp().data.sales_playbook.objections = Array.from({ length: 8 }, (_, i) => ({ objection: `Doubt ${i}`, answer: `${i} ${"long answer ".repeat(33)}`.trim().slice(0, 390) }));
  full.compare.replies = [{ conflicts: [], adds: [{ detail: 1, edits: [{ add: { proof: "Ten years" } }, { add: { objection: { objection: "Late", answer: "We open early" } } }] }], question: "" }];
  await full.turn("knowledge", { message: "People doubt we open early" }, act("save_sales_notes", { hesitations: "They think we open late" }), { reply: "The playbook is full.", actions: [] });
  assertEquals([full.bp().data.sales.hesitations, full.bp().data.sales_playbook.objections.length], ["Price", 8]);
  assert(full.prompts[1]!.includes("full"));
});

Deno.test("no playbook, or another main skill: no comparison", async () => {
  const plain = world("booking", { status: "live" }), fresh = world("sales");
  delete fresh.bp().data.sales_playbook;
  for (const w of [plain, fresh]) { await w.turn("knowledge", { message: "Address is 5 Main St" }, act("update_blueprint", { business: { address: "5 Main St" } })); assertEquals([w.compare.asked.length, w.bp().data.business.address], [0, "5 Main St"]); }
  const w = withFile(); // things a playbook never speaks about cost nothing either
  await w.turn("knowledge", { message: "no emojis, alerts to +94771234567" }, { reply: "Done.", actions: [{ tool: "set_messages", args: { emoji_level: "none" } }, { tool: "set_handoff_phone", args: { phone: "+94771234567" } }] });
  assertEquals([w.compare.asked.length, w.t.agents[0].handoff_phone_e164], [0, "+94771234567"]);
});

Deno.test("a file with prices: only the contradicting one waits; the same item twice in one reply is one item", async () => {
  const w = withFile();
  w.compare.replies = [{ ...CONFLICT, conflicts: [{ ...CONFLICT.conflicts[0], detail: 1 }] }];
  await w.turn("knowledge", { message: "Hair colour 9500, facial 4000, facial takes 60 min" }, { reply: "Saved.", actions: [{ tool: "upsert_catalog_items", args: { items: [{ name: "Hair colour", price: 9500 }, { name: "Facial", price: 4000 }] } }, { tool: "upsert_catalog_items", args: { items: [{ name: "Facial", duration_minutes: 60 }] } }] });
  const facial = w.t.catalog_items.filter((i: any) => i.name === "Facial");
  assertEquals([w.t.catalog_items[0].price_minor, facial.length, facial[0].price_minor, facial[0].duration_minutes], [900_000, 1, 400_000, 60]);
});

Deno.test("edits: spaces, deleted lines, a miscounted line, limits", () => {
  const doc = playbookDoc({ sales_playbook_file: { filename: "p.md", content: FILE, uploaded_at: "" } })!, text = (edits: any[]) => (editPlaybook(doc, edits).value as any).content;
  assertEquals(text([{ line: 5, old: "Hair  colour costs", new: "Colour costs" }]), FILE.replace("Hair colour costs", "Colour costs"), "found in the only line that has it");
  assertEquals(text([{ line: 2, old: "Greet warmly.", new: "" }]), FILE.replace("- Greet warmly.\n", ""), "no empty bullet is left");
  assertEquals(text([{ after: 0, text: "First" }, { line: 3, old: "two hours", new: "one hour" }, { line: 3, old: "two hours", new: "one hour" }]), "First\n" + FILE.replace("two hours", "one hour"));
  assertThrows(() => text([{ after: 1, text: "x".repeat(35_000) }]), Error, "too long");
  assertThrows(() => text([{ line: 3, old: "", new: "x" }])); assertThrows(() => text([{ line: 6, old: "nothing", new: "x" }]));
  const draft = playbookDoc({ sales_playbook: { customer_types: [{ name: "A", how_to_spot: "", problems: ["p"], pitch_points: ["x"] }], discovery_questions: ["q"], objections: [{ objection: "o", answer: "a" }], proof: [], offer: "10% off", next_step: { action: "pay", how: "" }, never_say: [], meta: { status: "approved" } } })!;
  const line = (t: string) => draft.lines.findIndex((l) => l.text === t) + 1, next = editPlaybook(draft, [{ line: line("10% off"), old: "10% off", new: "" }, { line: line("a"), old: "a", new: "" }, { line: line("q"), old: "q", new: "Why?" }]).value as any;
  assertEquals([next.offer, next.objections, next.discovery_questions, next.meta.status], [null, [], ["Why?"], "approved"]);
  assertThrows(() => editPlaybook(draft, [{ line: line("x"), old: "x", new: "" }]), Error, "nothing left");
  assertThrows(() => editPlaybook(draft, [{ line: line("pay"), old: "pay", new: "call us" }]), Error, "must be one of");
});

// ───────────────────────────── What is saved reaches her ─────────────────────────────
Deno.test("what the chat saves is in the instructions for calls and chats", async () => {
  const w = world("sales", { status: "live", skills: { main: "sales", helpers: ["booking", "order"] } });
  delete w.bp().data.sales_playbook;
  const say = async (message: string, tool: string, args: unknown) => { const r = await w.turn("knowledge", { message }, act(tool, args), { reply: "No.", actions: [] }, { reply: "No.", actions: [] }); assert(r.get("saved"), `${message}: not saved`); return r; };
  const check = async (text: string) => { const [a, b] = await prompts(w); assert(a!.includes(text), `calls: ${text}`); assert(b!.includes(text), `chats: ${text}`); };
  for (const [message, tool, args, text] of [
    ["name", "update_blueprint", { business: { name: "Zeta One" } }, "Zeta One"], ["type", "update_blueprint", { business: { industry: "zeta trade" } }, "zeta trade"], ["about", "update_blueprint", { business: { description: "zeta about" } }, "zeta about"],
    ["address", "update_blueprint", { business: { address: "zeta road" } }, "zeta road"], ["area", "update_blueprint", { business: { service_area: "zeta area" } }, "zeta area"], ["web", "update_blueprint", { business: { website: "zeta.lk" } }, "zeta.lk"],
    ["open monday 7 to 8", "update_blueprint", { hours: { mon: [["07:00", "08:00"]] } }, "Mon 07:00–08:00"], ["cancel", "update_blueprint", { policies: { cancellation: "zeta cancel" } }, "zeta cancel"], ["deposit", "update_blueprint", { policies: { deposit: "zeta deposit" } }, "zeta deposit"],
    ["returns", "update_blueprint", { policies: { returns: "zeta returns" } }, "zeta returns"], ["other", "update_blueprint", { policies: { other: "zeta other" } }, "zeta other"], 
    ["delivery 350", "update_blueprint", { policies: { delivery: { enabled: true, areas: "zeta towns", fee: 350 } } }, "zeta towns"], ["pickup", "update_blueprint", { policies: { pickup: { enabled: true, address: "zeta shop" } } }, "zeta shop"],
    ["collect", "update_blueprint", { collect_fields: ["zeta size"] }, "zeta size"], ["notes", "update_blueprint", { notes: "zeta note" }, "zeta note"], ["reply", "update_blueprint", { response_time: "within zeta" }, "within zeta"], ["emergency", "update_blueprint", { emergency_rule: "zeta urgent" }, "zeta urgent"],
    ["be calm", "update_blueprint", { speaking_style: "professional" }, "professional and calm"], ["product 77", "upsert_catalog_items", { items: [{ name: "Zeta box", price: 77, description: "zeta inside" }] }, "zeta inside"], ["faq", "upsert_faqs", { faqs: [{ question: "Zeta?", answer: "zeta yes" }] }, "zeta yes"],
    ["next is a demo", "save_sales_notes", { next_step: "demo", next_step_how: "zeta video" }, "book a demo (zeta video)"], ["5 percent", "set_discount", { type: "percent", value: 5, refuse_line: "zeta best" }, "zeta best"], ["booking saturday 9 to 12", "set_availability", { weekly: { sat: [["09:00", "12:00"]] } }, "Sat 09:00–12:00"],
  ] as Array<[string, string, unknown, string]>) { await say(message, tool, args); await check(text); }
  // How to pay is written in chats only: account numbers are never read out on a call.
  await say("pay", "update_blueprint", { policies: { payment_instructions: "zeta bank", payment_methods: ["mobile_wallet"] } });
  assert((await prompts(w))[1]!.includes("zeta bank") && (await prompts(w))[1]!.includes("mobile wallet"));
  // Prices, bookings and the chat's own style have a second place that must follow.
  await say("our prices are in EUR", "update_blueprint", { business: { currency: "EUR" } });
  assert(w.t.catalog_items.every((i: any) => i.currency === "EUR")); await check("77 EUR");
  await say("we are in Dubai", "update_blueprint", { business: { timezone: "Asia/Dubai" } });
  assertEquals(w.t.booking_settings[0].timezone, "Asia/Dubai"); await check("Asia/Dubai");
  w.t.channel_configs.find((c: any) => c.channel === "messaging").synced_from_calling = false;
  await say("be upbeat", "update_blueprint", { tone: "energetic" }); await check("upbeat and energetic");
  await say("sales are off", "update_blueprint", { clear: ["policies.returns", "notes"] });
  assert(!(await prompts(w)).some((p) => p.includes("zeta returns") || p.includes("zeta note")));
});

Deno.test("currency: undo puts every price back, prices in another currency stay", async () => {
  const w = world("sales"), before = structuredClone(w.t.catalog_items);
  w.t.catalog_items.at(-1).currency = "GBP"; w.t.catalog_items[0].locked = true;
  const { changes } = await applyChanges(w.db, "a1", [{ target: "item", key: w.t.catalog_items[0].id, value: { price_minor: 100 } }, { target: "field", key: "business.currency", value: "LKR" }], "user");
  assertEquals([w.t.catalog_items[0].currency, w.t.catalog_items.at(-1).currency], ["LKR", "GBP"]);
  const r = await revertChanges(w.db, "a1", changes);
  assertEquals([r.conflicts, w.t.catalog_items[0].currency, w.t.catalog_items[0].price_minor], [[], before[0].currency, before[0].price_minor], "the same item changed twice is no conflict");
});

// ───────────────────────────── Full editing ─────────────────────────────
Deno.test("items, messages and discounts can be emptied and partly changed", async () => {
  const w = world("sales"), it = () => w.t.catalog_items[0], calling = () => w.t.channel_configs.find((c: any) => c.channel === "calling");
  Object.assign(it(), { ref: "s1", description: "With wash" });
  const edit = async (message: string, change: unknown) => (await w.turn("knowledge", { message }, act("upsert_catalog_items", { items: [{ match_ref: "s1", ...change as object }] }))).get("saved")?.lines[0].text;
  assertEquals(await edit("it starts from that price", { price_from: true }), "Hair colour: price 9,000 → from 9,000 USD"); assertEquals(it().price_minor, 900_000);
  assertEquals([await edit("it's a product", { kind: "product" }), it().kind], ["Hair colour: changed", "product"]);
  assertEquals([await edit("remove the description", { clear: ["description"] }), it().description], ["Hair colour: description changed", null]);
  assertEquals([await edit("remove the price and time", { clear: ["price", "duration"] }), it().price_minor, it().duration_minutes, it().name], ["Hair colour: price from 9,000 → no price, 90 min → no duration", null, null, "Hair colour"]);
  calling().greeting = "Mine"; calling().missed_call_message = "Mine too";
  await w.turn("knowledge", { message: "write the greeting yourself again" }, act("set_calling_greeting", { reset: ["greeting"] }));
  await w.turn("knowledge", { message: "also the missed call text" }, act("set_messages", { reset: ["missed_call_message"] }));
  assertEquals([calling().greeting, calling().missed_call_message], [null, null]);
  w.bp().data.pricing = { discount: { type: "percent", value: 5, when: [], min_qty: null, refuse_line: null } };
  const d = async (message: string, args: unknown) => { await w.turn("knowledge", { message }, act("set_discount", args), { reply: "How much?", actions: [] }); return w.bp().data.pricing.discount; };
  assertEquals((await d("only when they pay in full", { when: ["paid_in_full"] })).when, ["paid_in_full"]);
  assertEquals([(await d("or 3 pieces", { min_qty: 3 })).min_qty, (await d("make it 90", { value: 45 })).value], [3, 5], "a number that isn't the owner's is still refused");
  assertEquals((await d("an amount instead", { type: "amount" })).type, "percent", "5 percent doesn't become 5 rupees");
});

Deno.test("a long text is never written over unseen", async () => {
  const w = world("sales"), answer = `Yes. ${"There is room for many cars behind the shop. ".repeat(5)}Ask the guard.`;
  w.t.faqs = [{ id: "q1", agent_id: "a1", question: "Is there parking?", answer, locked: false }];
  await w.turn("knowledge", { message: "vans can come as well" }, act("upsert_faqs", { faqs: [{ match_question: "Is there parking?", answer: "Yes, vans too." }] }), act("upsert_faqs", { faqs: [{ match_question: "Is there parking?", answer: `${answer} Vans too.` }] }));
  assert(!w.prompts[0]!.includes("Ask the guard.") && w.prompts[1]!.includes("Ask the guard."));
  assertEquals(w.t.faqs[0].answer, `${answer} Vans too.`);
  await w.turn("knowledge", { message: "parking: vans only" }, act("upsert_faqs", { faqs: [{ match_question: "Is there parking?", answer: "Vans only." }] }));
  assert(w.prompts[2]!.includes("Ask the guard."), "the owner talks about it: seen whole at once"); assertEquals(w.t.faqs[0].answer, "Vans only.");
});

Deno.test("what the assistant sees: what can be booked, the playbook, descriptions", async () => {
  const w = world("sales", { skills: { main: "sales", helpers: ["booking"] } });
  w.t.catalog_items[0].bookable = true;
  await w.turn("knowledge", { message: "hello" }, { reply: "Hi", actions: [] });
  const p = w.prompts[0]!;
  for (const x of ["can be booked", "colour and wash in one visit", "The wash is included", "speaking style: friendly", "Yes, behind the salon."]) assert(p.includes(x), x);
  assert(!/\ntone:|\ngoal:/.test(p));
  const cut = new Map<string, string>(), many = compactBlueprint({ blueprint: {}, catalog: Array.from({ length: 100 }, (_, i) => ({ ref: `s${i}`, kind: "product", name: `Item ${i}`, price_minor: 100, price_from: false, currency: "LKR", duration_minutes: null, description: "d".repeat(300), locked: false })), faqs: [], bookingHours: "", handoffPhone: null, lockedFields: [] }, { cut });
  assert(many.length < 25_000 && many.includes("[s99] Item 99") && cut.size === 100);
});
