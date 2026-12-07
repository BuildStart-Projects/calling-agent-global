import { assertEquals } from "jsr:@std/assert@1";
import { normalizePhone } from "./campaigns.ts";
import { isSriLankan } from "./landline.ts";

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
