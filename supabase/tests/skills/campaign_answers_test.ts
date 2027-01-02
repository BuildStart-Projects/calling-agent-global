// The results table of a campaign: its columns, what the calling agent is told, and the answers saved after each call.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { world } from "../support/world.ts";
import { fakeDb } from "../support/fake-db.ts";
import { renderCampaignContext } from "../../functions/_shared/campaigns.ts";
import { answersPrompt, cleanAnswer, collectFields } from "../../functions/_shared/campaign-fields.ts";
import { saveAnswers } from "../../functions/_shared/campaign-results.ts";

const FIELDS = [{ key: "a", label: "Agreed to meeting", type: "yes_no" }, { key: "b", label: "Meeting time", type: "date_time" }];

Deno.test("columns: old lists of words still work, bad and repeated ones are cleaned", () => {
  assertEquals(collectFields(["Vehicle number", " ", "Pickup  date"]), [{ key: "f1", label: "Vehicle number", type: "text" }, { key: "f3", label: "Pickup date", type: "text" }]);
  assertEquals(collectFields(FIELDS), FIELDS);
  const odd = collectFields([{ label: "A", type: "toString" }, { key: "x y", label: "B", type: "date" }, { key: "k", label: "C" }, { key: "k", label: "D" }, { type: "text" }, null, 5]);
  assertEquals(odd.map((f) => [f.label, f.type]), [["A", "text"], ["B", "date"], ["C", "text"], ["D", "text"]]);
  assertEquals(new Set(odd.map((f) => f.key)).size, 4);
  assertEquals(collectFields(Array(20).fill("x")).length, 8);
  for (const nothing of [undefined, null, "x", {}]) assertEquals(collectFields(nothing), []);
});

Deno.test("answers are saved in one form per type", () => {
  assertEquals([true, "Yes", "no, too busy", "maybe", null, "N/A"].map((v) => cleanAnswer("yes_no", v)), ["yes", "yes", "no", "maybe", null, null]);
  assertEquals(["2027-01-05T10:00", "2027-01-05 10:00:00", "2027-01-05T10:00:00+05:30", "2027-01-05", "next week"].map((v) => cleanAnswer("date_time", v)), ["2027-01-05T10:00", "2027-01-05T10:00", "2027-01-05T10:00", "2027-01-05", "next week"]);
  assertEquals(cleanAnswer("date", "2027-01-05T00:00"), "2027-01-05");
  assertEquals([cleanAnswer("number", 3), cleanAnswer("text", ["x"]), cleanAnswer("text", "not mentioned")], ["3", null, null]);
});

Deno.test("the calling agent is told what to find out, and only when there is something", async () => {
  const w = world("sales"), text = (collect_fields: unknown) => renderCampaignContext(w.db, { agent_id: "a1", script: { purpose: "Set up a meeting", collect_fields } }, { name: "Ann" }, "Shop");
  const on = await text(FIELDS), off = await text([]);
  assert(on.includes("FIND OUT ON THIS CALL") && on.includes("- Agreed to meeting (yes or no)\n- Meeting time (exact date and time)") && on.includes("In its summary say what they answered"));
  assert(!off.includes("FIND OUT") && !off.includes("In its summary") && !off.includes("Collect:"));
  assert((await text(["Vehicle number"])).includes("- Vehicle number\n"));
});

const T = "44444444-aaaa-4aaa-8aaa-111111111111";
const agent = { id: "a", workspace_id: "w" };
const talk = [{ role: "assistant", text: "Can we meet?" }, { role: "user", text: "Yes, Tuesday at 10" }];
function setup(target: Record<string, unknown> = {}, script: unknown = { purpose: "Meetings", collect_fields: FIELDS }) {
  const t: any = { campaign_targets: [{ id: T, status: "completed", outcome: "interested", outcome_summary: "Agreed", collected: {}, campaign: { id: "c", agent_id: "a", script }, ...target }], workspaces: [{ id: "w", timezone: "Asia/Colombo" }], scheduled_calls: [{ id: "s", agent_id: "a", last_engine_call_id: "back-1", campaign_target_id: T }] };
  const asked: any[] = [], charged: any[] = [];
  const db = fakeDb(t, { consume_credits: (a) => { charged.push(a); return { credits: 1, balance_after: 100 }; } });
  const run = (d: Record<string, unknown>, reply: string, a: any = agent) => saveAnswers(db, a, { call_id: "call-1", duration_seconds: 40, started_at: Date.parse("2027-01-02T08:16:00Z"), direction: "outbound", transcripts: talk, ...d }, ((p: any) => { asked.push(p); return Promise.resolve({ text: reply, usage: { input_tokens: 1, output_tokens: 1, estimated: false }, finishReason: "stop" }); }) as any);
  return { row: t.campaign_targets[0], asked, charged, run };
}

Deno.test("after a campaign call the customer's answers are saved under their columns", async () => {
  const s = setup();
  await s.run({ client_ref: T }, '{"1": "yes", "2": "2027-01-05T10:00", "3": "extra"}');
  assertEquals(s.row.collected, { a: "yes", b: "2027-01-05T10:00" });
  assertEquals([s.row.outcome, s.row.status, s.charged.length], ["interested", "completed", 1]);
  assert(s.asked[0].messages[0].content.includes("Saturday") && s.asked[0].messages[0].content.includes("13:46"));
});

Deno.test("a later call keeps earlier answers it doesn't change; an unreadable reply changes nothing", async () => {
  const s = setup({ collected: { a: "yes", b: "2027-01-05" } });
  await s.run({ client_ref: T }, '{"1": null, "2": "2027-01-06T14:00"}');
  assertEquals(s.row.collected, { a: "yes", b: "2027-01-06T14:00" });
  await s.run({ client_ref: T }, "sorry");
  assertEquals(s.row.collected, { a: "yes", b: "2027-01-06T14:00" });
});

Deno.test("nothing is asked or paid for when there is nothing to read", async () => {
  const silent = setup({ outcome: "unknown", outcome_summary: null });
  await silent.run({ client_ref: T, transcripts: [talk[0]] }, "{}");
  assertEquals([silent.asked.length, silent.row.outcome_summary], [0, "Picked up but didn't say anything."]);
  const noColumns = setup({}, { purpose: "Tell them" }); await noColumns.run({ client_ref: T }, "{}");
  const other = setup(); await other.run({ client_ref: T }, '{"1":"yes"}', { id: "b", workspace_id: "w" });
  const normal = setup(); await normal.run({}, '{"1":"yes"}'); await normal.run({ direction: "inbound", call_id: "back-1" }, '{"1":"yes"}');
  assertEquals([noColumns, other, normal].map((s) => [s.asked.length, s.charged.length, s.row.collected]), [[0, 0, {}], [0, 0, {}], [0, 0, {}]]);
});

Deno.test("the callback a customer asked for updates their row", async () => {
  const s = setup({ outcome: "callback_requested", outcome_summary: "Call at 2:30" });
  await s.run({ call_id: "back-1", tool_invocations: [{ name: "record_campaign_outcome", args: { outcome: "interested", summary: "Agreed to Tuesday 10 AM" }, result: { ok: true } }] }, '{"1":"yes","2":"2027-01-05T10:00"}');
  assertEquals([s.row.outcome, s.row.outcome_summary, s.row.last_call_id, s.row.collected], ["interested", "Agreed to Tuesday 10 AM", "back-1", { a: "yes", b: "2027-01-05T10:00" }]);
  const none = setup({ outcome: "callback_requested" }); await none.run({ call_id: "back-1" }, "{}");
  assertEquals(none.row.outcome, "callback_requested");
});

Deno.test("the request lists the columns in order and keeps the end of a very long call", () => {
  const p = answersPrompt(collectFields(FIELDS), { at: new Date("2027-01-02T08:16:00Z"), tz: "Asia/Colombo", transcript: [{ role: "user", text: "x".repeat(20_000) }, { role: "user", text: "the end" }] });
  assert(p.system.includes("1. Agreed to meeting [yes_no]\n2. Meeting time [date_time]") && p.user.length < 16_100 && p.user.endsWith("the end"));
});
