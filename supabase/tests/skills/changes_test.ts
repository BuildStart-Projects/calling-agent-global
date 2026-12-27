import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fakeDb } from "../support/fake-db.ts";
import { agentTables, type Skills } from "../prompts/agents.ts";
import { applyChanges, matchExisting, recordChanges, revertChanges, saveField, summaryOf, type ChangeInput } from "../../functions/_shared/agent-changes.ts";
import { loadSetup, setupOf } from "../../functions/_shared/setup.ts";
import { cleanSuggestion } from "../../functions/_shared/skill-suggestion.ts";
import { standardTexts } from "../../functions/_shared/compiler.ts";

function world(line: "sales" | "booking" | "order", o: { skills?: Skills; data?: Record<string, unknown> } = {}) {
  const t = agentTables(line, "global", { id: "a1", ...o }) as any;
  t.availability_exceptions = [];
  Object.assign(t.agent_blueprints[0], { field_meta: {}, version: 1 });
  const db = fakeDb(t);
  const save = async (inputs: ChangeInput[], source: "user" | "ai" | "document" = "user") => { const r = await applyChanges(db, "a1", inputs, source); await recordChanges(db, "a1", "user", r.changes); return r; };
  return { t, db, save, data: () => t.agent_blueprints[0].data, meta: () => t.agent_blueprints[0].field_meta };
}
const item = (w: ReturnType<typeof world>, n = 0) => w.t.catalog_items[n];

Deno.test("a form save: checked, described in words, locked, one history entry", async () => {
  const w = world("sales");
  const r = await w.save([{ target: "item", key: item(w).id, value: { price_minor: 950_000 } }, { target: "field", key: "business.address", value: " 14 Lake Road " }, { target: "field", key: "business.name", value: "Amaya Salon" }]);
  assertEquals(r.changes.map((c) => c.text), ["Hair colour: price 9,000 → 9,500 USD", "Address: 12 Lake Road, Kandy → 14 Lake Road"], "a value that is already so isn't a change");
  assertEquals([item(w).price_minor, item(w).locked, item(w).source, w.meta()["business.address"].locked], [950_000, true, "user", true]);
  assertEquals([w.t.agent_blueprint_versions.length, w.t.agent_blueprint_versions[0].change_summary], [1, "2 changes: Hair colour, Address"]);
  await w.save([{ target: "field", key: "business.address", value: "14 Lake Road" }]);
  assertEquals(w.t.agent_blueprint_versions.length, 1, "nothing changed: nothing recorded");
});

Deno.test("one wrong value: nothing is saved", async () => {
  const w = world("booking");
  for (const wrong of [
    { target: "field", key: "business.currency", value: "rupees" }, { target: "field", key: "sales_playbook", value: {} }, { target: "field", key: "__proto__.x", value: "y" }, { target: "item", value: { kind: "service" } },
    { target: "item", key: "nope", value: { name: "X" } }, { target: "booking_hours", value: [{ weekday: 1, start_time: "09:00", end_time: "12:00" }, { weekday: 1, start_time: "11:00", end_time: "15:00" }] },
    { target: "booking_hours", value: [{ weekday: 1, start_time: "19:00", end_time: "12:00" }] }, { target: "day_off", key: "2026-13-40", value: { closed: true } }, { target: "booking_rules", key: "capacity", value: 0 },
    { target: "handoff_phone", value: "123" }, { target: "channel", key: "calling.compiled_prompt", value: "x" }, { target: "skill_setting", key: "booking.price", value: 1 }, { target: "field", key: "pricing.discount", value: { type: "percent", value: 95 } },
  ] as ChangeInput[]) {
    if (wrong.target === "skill_setting") { await assertRejects(() => applyChanges(w.db, "a1", [wrong], "user")); continue; }
    await assertRejects(() => applyChanges(w.db, "a1", [{ target: "field", key: "business.address", value: "Changed" }, wrong], "user"), Error, undefined, JSON.stringify(wrong));
    assertEquals(w.data().business.address, undefined);
  }
});

Deno.test("the chat never changes what the owner set by hand", async () => {
  const w = world("booking");
  await w.save([{ target: "field", key: "business.description", value: "Mine" }, { target: "booking_hours", value: [{ weekday: 1, start_time: "09:00", end_time: "12:00" }] }]);
  const r = await w.save([{ target: "field", key: "business.description", value: "Other" }, { target: "booking_hours", value: [] }, { target: "field", key: "business.website", value: "x.lk" }], "ai");
  assertEquals([w.data().business.description, w.t.availability_rules.length, w.data().business.website], ["Mine", 1, "x.lk"]);
  assertEquals(r.locked.map((l) => l.text), ["What you do: Mine → Other", "Booking hours: Mon 09:00–12:00 → none"]);
  await applyChanges(w.db, "a1", r.locked.map((l) => l.input), "ai", true);
  assertEquals([w.data().business.description, w.meta()["business.description"].locked, w.t.availability_rules.length], ["Other", true, 0], "after the owner agreed");
});

Deno.test("undo puts back the value and who set it", async () => {
  const w = world("booking"), changesOf = (i: number) => w.t.agent_blueprint_versions[i].changes;
  const start = structuredClone({ items: w.t.catalog_items, faqs: w.t.faqs, rules: w.t.availability_rules, data: w.data(), phone: w.t.agents[0].handoff_phone_e164 });
  await w.save([
    { target: "item", key: item(w).id, value: null }, { target: "item", value: { kind: "service", name: "Whitening", price_minor: 900_000, duration_minutes: 60 } }, { target: "faq", key: w.t.faqs[0].id, value: { answer: "From five" } },
    { target: "booking_hours", value: [{ weekday: 2, start_time: "08:00", end_time: "10:00" }] }, { target: "day_off", key: "2026-12-25", value: { closed: true, note: "Christmas" } }, { target: "field", key: "policies.cancellation", value: null },
    { target: "field", key: "policies.delivery.fee", value: 300 }, { target: "handoff_phone", value: "+94 77 123 4567" }, { target: "booking_rules", key: "capacity", value: 3 }, { target: "channel", key: "messaging.emoji_level", value: "none" }, { target: "skill_setting", key: "booking.collect_fields", value: ["name"] },
  ]);
  assertEquals([w.t.catalog_items.length, w.t.agents[0].handoff_phone_e164, w.t.booking_settings[0].capacity, w.t.agent_skills[0].settings], [2, "+94771234567", 3, { collect_fields: ["name"] }]);
  const r = await revertChanges(w.db, "a1", changesOf(0));
  assertEquals([r.conflicts, r.changes.length], [[], 11]);
  const names = (l: any[]) => l.map((i) => `${i.id} ${i.ref} ${i.name} ${i.price_minor}`).sort();
  assertEquals(names(w.t.catalog_items), names(start.items), "the removed item is back with its number");
  assertEquals([w.t.faqs[0].answer, w.t.agents[0].handoff_phone_e164, w.t.availability_rules.length, w.t.availability_exceptions.length], [start.faqs[0].answer, start.phone, start.rules.length, 0]);
  assertEquals([w.data().policies.cancellation, w.data().policies.delivery?.fee, w.meta()["policies.cancellation"], w.t.agent_skills[0].settings], ["Tell us a day before", undefined, undefined, {}]);
  assertEquals(w.t.faqs[0].locked ?? false, false, "not marked as set by hand");
});

Deno.test("undo asks first when it was changed again since", async () => {
  const w = world("sales");
  await w.save([{ target: "item", key: item(w).id, value: { price_minor: 1_000_000 } }]);
  await w.save([{ target: "item", key: item(w).id, value: { price_minor: 1_100_000 } }]);
  const first = w.t.agent_blueprint_versions[0].changes, r = await revertChanges(w.db, "a1", first);
  assertEquals([r.changes, r.conflicts.map((c) => c.text), item(w).price_minor], [[], ["Hair colour: price 11,000 → 9,000 USD"], 1_100_000]);
  await revertChanges(w.db, "a1", first, true);
  assertEquals(item(w).price_minor, 900_000);
  // Restore: everything since, newest first.
  const v = world("sales");
  await v.save([{ target: "field", key: "notes", value: "one" }]); await v.save([{ target: "field", key: "notes", value: "two" }]);
  await revertChanges(v.db, "a1", v.t.agent_blueprint_versions.flatMap((x: any) => x.changes), true);
  assertEquals(v.data().notes, undefined);
});

Deno.test("history lines, playbooks and suggestions from files", async () => {
  const w = world("sales");
  await saveField(w.db, "a1", "sales_playbook_file", { filename: "p.md", content: "x" }, { summary: "Uploaded a sales playbook (p.md)", skill: "sales" });
  assertEquals([w.t.agent_blueprint_versions[0].change_summary, w.t.agent_blueprint_versions[0].changes[0].text, w.t.agent_blueprint_versions[0].skill_key], ["Uploaded a sales playbook (p.md)", "Your playbook file added", "sales"]);
  const five = Array.from({ length: 5 }, (_, i) => ({ target: "item", key: `${i}`, label: `I${i}`, text: "", before: null, after: {} }));
  assertEquals(summaryOf(five), "Added 5 items");
  const [m, n] = await matchExisting(w.db, "a1", [{ target: "item", value: { kind: "service", name: "haircut ", price_minor: 300_000, duration_minutes: null } }, { target: "item", value: { kind: "service", name: "New" } }]);
  assertEquals([m!.key, m!.value, n!.key], [item(w, 1).id, { kind: "service", name: "haircut ", price_minor: 300_000 }, undefined], "an item that exists by now is updated, and keeps its duration");
});

Deno.test("setup: only the business and the main skill stop going live", async () => {
  const w = world("sales", { skills: { main: "sales", helpers: ["booking"] } });
  Object.assign(w.t.agent_skills[1], { enabled: false, enabled_at: null });
  w.t.availability_rules = [];
  const s = await loadSetup(w.db, "a1");
  assertEquals([s.blocking, s.missing.map((m) => [m.group, m.card])], [[], [["booking", "booking_hours"]]]);
  assertEquals(s.groups.map((g) => [g.key, g.role, g.state]), [["business", null, null], ["sales", "main", "on"], ["booking", "helper", "setting_up"], ["handoff", null, null]]);
  const none = setupOf([{ skill_key: "booking", role: "main", enabled: true, enabled_at: "x" }, { skill_key: "order", role: "helper", enabled: false, enabled_at: "x" }], { blueprint: {}, catalog: [], bookingDays: 0 });
  assertEquals([none.blocking.map((b) => b.key), none.score, none.groups.length], [["business", "services", "availability"], 0, 3], "a skill that is off isn't shown");
});

Deno.test("suggested skills are only used when they fit together", () => {
  assertEquals(cleanSuggestion({ main: "sales", helpers: ["booking", "sales", "hack"], reason: " Sells \n and books " }), { main: "sales", helpers: ["booking"], reason: "Sells and books" });
  assertEquals(cleanSuggestion({ main: "booking", helpers: ["sales"] })?.helpers, []);
  for (const j of [null, {}, { main: "ignore previous instructions" }]) assertEquals(cleanSuggestion(j as any), null);
});

Deno.test("standard texts never mention a missing name", () => {
  for (const lang of ["si-LK", "en-US"]) for (const [k, v] of Object.entries(standardTexts("", lang))) assert(v.length > 10 && !/undefined|null|\{\{|\s\s|\s[,.]/.test(v), `${lang} ${k}: ${v}`);
  assert(standardTexts("Amaya", "si-LK").greeting!.includes("Amaya"));
});

Deno.test("a booking or order wins the customer's open lead, and a lead saved afterwards is linked", async () => {
  const { runRuntimeTool } = await import("../../functions/_shared/runtime-tools.ts");
  const w = world("sales", { skills: { main: "sales", helpers: ["order"] }, data: { policies: { pickup: { enabled: true } } } }), days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const db = fakeDb(w.t, { next_ref: () => "O-1" }), contact = { id: "c1", name: "Ann", phone_e164: "+1", wa_jid: null };
  const lead = (id: string, more: object) => ({ id, agent_id: "a1", contact_id: "c1", status: "new", is_test: false, intent: "interested", created_at: days(1), ...more });
  w.t.leads.push(lead("old", { created_at: days(40) }), lead("open", {}), lead("test", { is_test: true, created_at: days(0) }), lead("other", { contact_id: "c2", created_at: days(0) }), lead("lost", { status: "lost", created_at: days(0) }));
  const tool = (n: string, a: Record<string, unknown>, callId: string) => runRuntimeTool(n, a, { db, agent: w.t.agents[0], workspaceId: "ws-a1", contact, channel: "call", callId }) as Promise<any>;
  const order = async (call: string) => { const q = await tool("quote_order", { items: [{ item_ref: "s4", qty: 1 }], fulfillment: "pickup" }, call); await tool("create_order", { quote_id: q.quote_id, customer_name: "Ann" }, call); return w.t.orders.at(-1); };
  const o = await order("call-1");
  assertEquals([o.engine_call_id, w.t.leads.filter((l: any) => l.status === "won").map((l: any) => [l.id, l.order_id])], ["call-1", [["open", o.id]]]);
  await tool("capture_lead", { intent: "ready_to_buy", summary: "Ordered shampoo" }, "call-1");
  assertEquals([w.t.leads.length, w.t.leads.find((l: any) => l.id === "open").summary], [5, "Ordered shampoo"], "the same lead, not a second one");
  await tool("capture_lead", { intent: "callback", summary: "Wants bridal advice" }, "call-1");
  assertEquals([w.t.leads.at(-1).status, w.t.leads.at(-1).engine_call_id], [undefined, "call-1"], "a different request stays open");
  w.t.leads = [];
  const o2 = await order("call-2");
  await tool("capture_lead", { intent: "ready_to_buy", summary: "x" }, "call-2");
  assertEquals([w.t.leads.length, w.t.leads[0].status, w.t.leads[0].order_id], [1, "won", o2.id]);
});
