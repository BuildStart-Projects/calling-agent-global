import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { world } from "../support/world.ts";
import type { Skills } from "../prompts/agents.ts";
import { renderCampaignContext } from "../../functions/_shared/campaigns.ts";
import { discountOf, lowestPrice, type Discount } from "../../functions/_shared/discounts.ts";
import { agentsConfirming, missingCampaignSkill, outcomeFromTools, toAgentSkills } from "../../functions/_shared/skills/registry.ts";
import { addHelpers, checkCombination, saveDiscount, saveSettings, setMain, skillStatus, turnOff, turnOn, turnOnReadyHelpers } from "../../functions/_shared/agent-skills.ts";

const bookingReady: Skills = { main: "sales", helpers: ["booking"] };

// ───────────────────────────── Tools ─────────────────────────────
Deno.test("a tool works only when its skill is on", async () => {
  const off = await world("sales").tool("quote_order", { items: [{ item_ref: "s4", qty: 1 }], fulfillment: "pickup" });
  assertEquals(off.ok, false);
  assert(/team/.test(off.error));
  const on = await world("sales", { skills: { main: "sales", helpers: ["order"] } }).tool("quote_order", { items: [{ item_ref: "s4", qty: 2 }], fulfillment: "pickup" });
  assertEquals([on.ok, on.total], [true, "6400 USD"]);
});

Deno.test("items that can't be ordered or booked are refused by name", async () => {
  const w = world("sales", { skills: { main: "sales", helpers: ["booking", "order"] } });
  assert((await w.tool("quote_order", { items: [{ item_ref: "s1", qty: 1 }], fulfillment: "pickup" })).problems[0].startsWith("Hair colour can't be ordered"));
  assert((await w.tool("check_availability", { service_ref: "s4", date_from: "2026-12-28" })).error.startsWith("Repair shampoo can't be booked"));
});

// ───────────────────────────── Discounts ─────────────────────────────
const pct = (value: number, more: Partial<Discount> = {}): Discount => ({ type: "percent", value, when: [], ...more });
Deno.test("lowest price: rounded up to a whole unit, never below the limit", () => {
  assertEquals(lowestPrice(pct(5), 900_000), 855_000);
  assertEquals(lowestPrice(pct(5), 99_900), 95_000); // 949.05 → 950
  assertEquals(lowestPrice(pct(10), 33_300), 30_000); // 299.7 → 300
  assertEquals(lowestPrice(pct(7), 100_000), 93_000); // binary fractions don't add a unit
  assertEquals(lowestPrice({ type: "amount", value: 500, when: [] }, 250_000), 200_000);
  assertEquals(lowestPrice({ type: "amount", value: 500, when: [] }, 50_000), null, "never free");
  assertEquals(lowestPrice(pct(1), 1_000), null, "rounding leaves no discount");
  for (const none of [lowestPrice(null, 1000), lowestPrice(pct(5), null), lowestPrice(pct(5), 0), lowestPrice(pct(5), 900_000, true)]) assertEquals(none, null);
});
Deno.test("a discount that isn't valid means no discount", () => {
  for (const d of [undefined, {}, { type: "percent", value: 95 }, { type: "percent", value: -5 }, { type: "amount", value: "5" }, { type: "percent", value: 5, when: ["min_qty"] }]) assertEquals(discountOf({ pricing: { discount: d } }), null);
  assertEquals(discountOf({}), null);
});

const PRICED = { policies: { delivery: { enabled: true, fee: 300, free_over: 7000 }, pickup: { enabled: true } } };
const withLimit = (d: unknown) => ({ data: { ...PRICED, pricing: { discount: d } } });
Deno.test("quote_order works the discount out itself and saves it with the order", async () => {
  const w = world("order", withLimit(pct(5, { when: ["paid_in_full"] })));
  const q = await w.tool("quote_order", { items: [{ item_ref: "p1", qty: 3 }], fulfillment: "delivery", address: "Main St", discount_reason: "Asked for a better price, 50% off" });
  // 3 × 2400 = 7200, less 5% = 6840: below the free delivery limit, so delivery is charged.
  assertEquals([q.subtotal, q.discount, q.delivery_fee, q.total], ["7200 USD", "360 USD", "300 USD", "7140 USD"]);
  const o = await w.tool("create_order", { quote_id: q.quote_id, customer_name: "Ann", confirmed: true });
  assertEquals(o.ok, true, JSON.stringify(o));
  const saved = w.t.orders[0];
  assertEquals([saved.subtotal_minor, saved.discount_minor, saved.total_minor], [720_000, 36_000, 714_000]);
  assert(saved.discount_note.includes("will pay in full today"));
});
Deno.test("quote_order: no discount without a reason, a limit or enough items", async () => {
  const ask = { items: [{ item_ref: "p1", qty: 1 }], fulfillment: "pickup" };
  const none = await world("order", withLimit(pct(5))).tool("quote_order", ask);
  assertEquals([none.total, none.discount], ["2400 USD", undefined]);
  const nolimit = await world("order", { data: PRICED }).tool("quote_order", { ...ask, discount_reason: "please" });
  assertEquals([nolimit.total, nolimit.discount], ["2400 USD", undefined]);
  const w = world("order", withLimit(pct(5, { when: ["min_qty"], min_qty: 2 })));
  const few = await w.tool("quote_order", { ...ask, discount_reason: "please" });
  assertEquals([few.total, few.discount], ["2400 USD", undefined]);
  assert(few.discount_note.includes("2 or more"));
  assertEquals((await w.tool("quote_order", { ...ask, items: [{ item_ref: "p1", qty: 2 }], discount_reason: "please" })).total, "4560 USD");
});

// ───────────────────────────── Results ─────────────────────────────
Deno.test("the call result comes from tools that succeeded", () => {
  assertEquals(outcomeFromTools([{ name: "create_booking", result: { ok: true } }, { name: "create_order", result: { ok: true } }]), "ordered");
  assertEquals(outcomeFromTools([{ name: "create_booking", result: { ok: false } }, { name: "capture_lead", result: { ok: true } }]), null);
  assertEquals(outcomeFromTools([{ name: "create_booking" }]), null);
});
Deno.test("campaign calls list the results of the agent's skills", async () => {
  const campaign = { id: "c1", agent_id: "a1", goal_type: "custom", name: "x", script: { purpose: "Tell them about the offer", key_points: [], questions_to_ask: [], success_definition: "They visit", collect_fields: [] } };
  const text = async (o: any) => { const w = world("sales", o); return await renderCampaignContext(w.db, campaign as any, { name: "Ann", phone_e164: "+1" } as any, {} as any); };
  const alone = JSON.stringify(await text({})), both = JSON.stringify(await text({ skills: { main: "sales", helpers: ["booking", "order"] } }));
  assert(alone.includes("interested | not_interested | callback_requested | wrong_number | do_not_call | unknown.") && !alone.includes("booked |") && !alone.includes("They want"));
  assert(both.includes("booked | ordered | interested") && both.includes("They want to book a time or to order something: do it on this call"));
});
Deno.test("booking confirmation campaigns need Bookings", () => {
  const on = (...k: string[]) => toAgentSkills(k.map((skill_key, i) => ({ skill_key, role: i ? "helper" : "main", enabled: true }) as any));
  assertEquals(missingCampaignSkill(on("sales"), "booking_confirmation")?.key, "booking");
  assertEquals(missingCampaignSkill(on("sales", "booking"), "booking_confirmation"), null);
  assertEquals(missingCampaignSkill(on("sales"), "promotion"), null);
});

// ───────────────────────────── Changing skills ─────────────────────────────
Deno.test("only the allowed combinations", () => {
  for (const [m, h] of [["sales", []], ["sales", ["booking"]], ["sales", ["order"]], ["sales", ["booking", "order"]], ["booking", []], ["booking", ["order"]], ["order", []], ["order", ["booking"]]] as Array<[string, string[]]>) checkCombination(m, h);
  for (const [m, h] of [["booking", ["sales"]], ["order", ["sales"]], ["sales", ["sales"]], ["sales", ["booking", "booking"]], ["hacker", []], ["sales", ["hacker"]]] as Array<[string, string[]]>) assertThrows(() => checkCombination(m, h));
});

Deno.test("before the first go-live a helper switches on by itself when it's ready", async () => {
  const w = world("sales", { status: "draft" });
  await addHelpers(w.db, w.agent, "Asia/Colombo", ["booking"]);
  assertEquals(w.states(), { sales: "main on", booking: "helper setting up" });
  assertEquals(w.t.booking_settings, [{ ...w.t.booking_settings[0], agent_id: "a1", timezone: "Asia/Colombo" }]);
  assertEquals(w.t.catalog_items.map((i: any) => i.bookable), [true, true, false, false], "items with a duration are suggested");
  assertEquals(await turnOnReadyHelpers(w.db, w.agent), false, "no booking hours yet");
  w.t.availability_rules.push({ agent_id: "a1", weekday: 1, start_time: "09:00", end_time: "12:00" });
  assertEquals(await turnOnReadyHelpers(w.db, w.agent), true);
  assertEquals(w.states().booking, "helper on");
});

Deno.test("on a live agent the owner switches it on, and only when it's ready", async () => {
  const w = world("sales");
  await addHelpers(w.db, w.agent, "UTC", ["order"], [w.t.catalog_items[3].id]);
  assertEquals(w.t.catalog_items.map((i: any) => i.orderable), [false, false, false, true], "the owner's choice");
  assertEquals(await turnOnReadyHelpers(w.db, w.agent), false);
  await assertRejects(() => turnOn(w.db, w.agent, "UTC", "order"), Error, "Orders still needs delivery or pickup");
  w.t.agent_blueprints[0].data.policies = { pickup: { enabled: true } };
  await turnOn(w.db, w.agent, "UTC", "order");
  assertEquals(w.states(), { sales: "main on", order: "helper on" });
  await assertRejects(() => addHelpers(w.db, w.agent, "UTC", ["order"]), Error, "already added");
  const s = await skillStatus(w.db, "a1");
  assertEquals([s[0]!.key, s[0]!.missing, s[1]!.state], ["sales", [], "on"]);
});

Deno.test("switching a skill off: queued calls and its campaigns stop, everything else is kept", async () => {
  const w = world("sales", { skills: bookingReady });
  w.t.confirmation_calls.push({ id: "k1", agent_id: "a1", kind: "booking", status: "queued", booking_id: "b1" }, { id: "k2", agent_id: "a1", kind: "booking", status: "calling", booking_id: "b2" }, { id: "k3", agent_id: "a1", kind: "order", status: "queued", order_id: "o1" });
  w.t.campaigns.push({ id: "c1", agent_id: "a1", goal_type: "booking_confirmation", status: "running" }, { id: "c2", agent_id: "a1", goal_type: "promotion", status: "running" });
  assertEquals([...(await agentsConfirming(w.db, "booking", ["a1"]))], ["a1"]);
  await turnOff(w.db, w.agent, "booking");
  assertEquals(w.t.confirmation_calls.map((c: any) => c.status), ["skipped", "calling", "queued"]);
  assertEquals(w.t.campaigns.map((c: any) => [c.status, c.pause_reason]), [["paused", "skill_off"], ["running", undefined]]);
  assertEquals([w.states().booking, w.t.availability_rules.length, w.t.booking_settings.length], ["helper off", 5, 1]);
  assertEquals((await agentsConfirming(w.db, "booking", ["a1"])).size, 0);
  assertEquals((await w.tool("find_my_bookings", {})).ok, false);
  await turnOn(w.db, w.agent, "UTC", "booking");
  assertEquals(w.states().booking, "helper on");
  await assertRejects(() => turnOff(w.db, w.agent, "sales"), Error, "can't be switched off");
});

Deno.test("changing the main skill", async () => {
  const w = world("booking", { skills: { main: "booking", helpers: ["order"] }, data: { policies: { pickup: { enabled: true } } } });
  // Orders can have Bookings as a helper: they swap.
  assertEquals(await setMain(w.db, w.agent, "UTC", "order", true), { becomes_helper: ["booking"], switched_off: [] });
  assertEquals(w.states(), { booking: "main on", order: "helper on" }, "a preview changes nothing");
  w.t.catalog_items[0].orderable = true;
  await setMain(w.db, w.agent, "UTC", "order");
  assertEquals(w.states(), { booking: "helper on", order: "main on" });
  // Sales can't be a helper: it is switched off, and kept.
  const s = world("sales", { skills: bookingReady });
  assertEquals(await setMain(s.db, s.agent, "UTC", "booking"), { becomes_helper: [], switched_off: ["sales"] });
  assertEquals(s.states(), { sales: "helper off", booking: "main on" });
  await setMain(s.db, s.agent, "UTC", "sales");
  assertEquals(s.states(), { sales: "main on", booking: "helper on" });
  // A live agent can't get a main skill that isn't set up.
  const n = world("sales");
  await assertRejects(() => setMain(n.db, n.agent, "UTC", "order"), Error, "Orders still needs");
  assertEquals(n.states(), { sales: "main on" });
});

Deno.test("settings and the discount limit are checked", async () => {
  const w = world("sales", { skills: bookingReady });
  await saveSettings(w.db, w.agent, "booking", { collect_fields: ["name", "car_model"] });
  assertEquals(w.t.agent_skills[1].settings, { collect_fields: ["name", "car_model"] });
  await assertRejects(() => saveSettings(w.db, w.agent, "booking", { price: 1 }), Error, "aren't valid");
  await saveDiscount(w.db, w.agent, { type: "percent", value: 5, when: ["paid_in_full"] });
  assertEquals(discountOf(w.t.agent_blueprints[0].data)?.value, 5);
  assert(w.t.agent_blueprints[0].data.sales, "the rest of the blueprint is kept");
  await assertRejects(() => saveDiscount(w.db, w.agent, { type: "percent", value: 99 }), Error, "at most 90");
  await saveDiscount(w.db, w.agent, null);
  assertEquals(discountOf(w.t.agent_blueprints[0].data), null);
});

Deno.test("history can put skills back, with the same rules", async () => {
  const { loadSkillRows } = await import("../../functions/_shared/setup.ts");
  const { restoreSkills, skillChanges } = await import("../../functions/_shared/agent-skills.ts");
  const w = world("sales", { skills: bookingReady }), rows = () => loadSkillRows(w.db, "a1");
  const a = structuredClone(await rows());
  await setMain(w.db, w.agent, "UTC", "booking");
  const b = structuredClone(await rows()), changed = skillChanges(a, b);
  assertEquals(changed.map((c) => c.text), ["Sales is off now", "Bookings is the main skill now"]);
  assertEquals((await restoreSkills(w.db, w.agent, changed)).length, 2);
  assertEquals(w.states(), { sales: "main on", booking: "helper on" });
  // Added, then undone: it is gone again.
  await addHelpers(w.db, w.agent, "UTC", ["order"]);
  const added = skillChanges(a, structuredClone(await rows()));
  assertEquals(added.map((c) => c.text), ["Added Orders"]);
  await restoreSkills(w.db, w.agent, added);
  assertEquals(w.states(), { sales: "main on", booking: "helper on" });
});
