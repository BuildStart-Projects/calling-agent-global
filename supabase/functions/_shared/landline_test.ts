import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { normalizePhone } from "./campaigns.ts";
import { isSriLankan, removeLine } from "./landline.ts";
import { fakeDb } from "../../tests/support/fake-db.ts";

Deno.test("landline campaigns keep Sri Lankan fixed lines and mobiles only", () => {
  assertEquals(normalizePhone("0117275373", "LK", { landline: true })?.e164, "+94117275373"); // Colombo fixed line
  assertEquals(normalizePhone("0769652770", "LK", { landline: true })?.e164, "+94769652770");
  assertEquals(normalizePhone("+94 76 965 2770", "US", { landline: true })?.e164, "+94769652770");
  assertEquals(normalizePhone("+447700900123", "LK", { landline: true }), null); // only +94 (D21)
  assertEquals(normalizePhone("12345", "LK", { landline: true }), null);
});

Deno.test("WhatsApp campaigns still skip fixed lines (unchanged)", () => {
  assertEquals(normalizePhone("0117275373", "LK"), null);
  assertEquals(normalizePhone("0769652770", "LK")?.e164, "+94769652770");
});

Deno.test("isSriLankan", () => {
  assertEquals(isSriLankan("+94769652770"), true);
  assertEquals(isSriLankan("+9476965277"), false);
  assertEquals(isSriLankan("0769652770"), false);
});

Deno.test("removing a line deletes only that account's line and never returns the password", async () => {
  const line = (id: string, ws: string) => ({ id, workspace_id: ws, agent_id: "a", extension: "Ext1", password_enc: "v1:secret", caller_id: "0110000000", max_calls: 1, enabled: true });
  const t = { landline_lines: [line("l1", "w1"), line("l2", "w2")] }, db = fakeDb(t), calls = (line_id: string) => () => Promise.resolve({ calls: [{ line_id }] }), free = calls("l2");
  await assertRejects(() => removeLine(db, "w1", calls("l1")), Error, "call on this line");
  assertEquals(t.landline_lines.length, 2);
  const gone = await removeLine(db, "w1", free);
  assertEquals(gone, { id: "l1", agent_id: "a", extension: "Ext1", caller_id: "0110000000", max_calls: 1, enabled: true });
  assertEquals(t.landline_lines.map((l) => l.id), ["l2"]);
  assertEquals(await removeLine(db, "w1", free), null);
  assertEquals(t.landline_lines.length, 1);
  assertEquals((await removeLine(db, "w2", () => Promise.reject(new Error("down"))))?.id, "l2"); // engine unreachable
});
