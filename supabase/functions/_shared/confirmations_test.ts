import { assert, assertEquals } from "jsr:@std/assert@1";
import { CONFIRM_DEFAULTS, autoConfirmWindow, callingWindow, confirmationContext, inWindow, nextWindowStart } from "./confirmations.ts";
import { zonedTime } from "./callbacks.ts";

const TZ = "Asia/Colombo";
const at = (d: number, h: number, mi = 0) => zonedTime(2026, 12, d, h, mi, TZ);
const quiet = { quiet_start: "21:00", quiet_end: "08:00" };

Deno.test("automatic window: the day before, 09:00–18:00, at least an hour after booking", () => {
  const b = { starts_at: at(12, 10).toISOString(), created_at: at(5, 12).toISOString() };
  assertEquals(autoConfirmWindow(b, at(11, 8, 30), TZ, CONFIRM_DEFAULTS), null);          // before 09:00
  const w = autoConfirmWindow(b, at(11, 9, 5), TZ, CONFIRM_DEFAULTS)!;
  assertEquals(w.notAfter.toISOString(), at(11, 18).toISOString());
  assertEquals(w.notBefore.toISOString(), at(11, 9, 5).toISOString());
  assertEquals(autoConfirmWindow(b, at(11, 18, 0), TZ, CONFIRM_DEFAULTS), null);          // window closed
  assertEquals(autoConfirmWindow(b, at(10, 12), TZ, CONFIRM_DEFAULTS), null);             // two days before
  // Booked at 17:30 the day before: an hour later is past the window → no automatic call.
  const late = { starts_at: at(12, 10).toISOString(), created_at: at(11, 17, 30).toISOString() };
  assertEquals(autoConfirmWindow(late, at(11, 17, 40), TZ, CONFIRM_DEFAULTS), null);
  // Booked at 10:00 the day before: earliest call 11:00.
  const fresh = { starts_at: at(12, 10).toISOString(), created_at: at(11, 10).toISOString() };
  assertEquals(autoConfirmWindow(fresh, at(11, 10, 15), TZ, CONFIRM_DEFAULTS)!.notBefore.toISOString(), at(11, 11).toISOString());
});

Deno.test("calling windows and next opening", () => {
  assertEquals(callingWindow("auto", CONFIRM_DEFAULTS, quiet), ["09:00", "18:00"]);
  assertEquals(callingWindow("manual", CONFIRM_DEFAULTS, quiet), ["08:00", "21:00"]);
  assert(inWindow(at(11, 20, 59), TZ, ["08:00", "21:00"]));
  assert(!inWindow(at(11, 21, 0), TZ, ["08:00", "21:00"]));
  assert(!inWindow(at(11, 7, 59), TZ, ["08:00", "21:00"]));
  assertEquals(nextWindowStart(at(11, 22), TZ, ["08:00", "21:00"]).toISOString(), at(12, 8).toISOString());
  assertEquals(nextWindowStart(at(11, 6), TZ, ["08:00", "21:00"]).toISOString(), at(11, 8).toISOString());
});

Deno.test("context carries the full booking and order details", () => {
  const booking = { ref: "B-1042", service_name: "Haircut", starts_at: at(12, 15).toISOString(), ends_at: at(12, 15, 45).toISOString(), customer_name: "Nimal Perera", customer_phone: "+94771234567", notes: "Short on the sides" };
  const c = confirmationContext({ kind: "booking" }, booking, { business: "Salon A", tz: TZ, price: "2500 LKR" });
  for (const s of ["B-1042", "Haircut", "45 min", "2500 LKR", "Nimal Perera", "Short on the sides", "3:00 PM", "record_confirmation", "rescheduled"]) assert(c.includes(s), s);
  const order = { ref: "O-1001", items: [{ name: "Chicken kottu", qty: 2, options: { spice: "mild" } }], total_minor: 360000, delivery_fee_minor: 30000, currency: "LKR", fulfillment: "delivery", address: "14 Park Road", payment_method: "cash", customer_name: "Ayesha" };
  const o = confirmationContext({ kind: "order" }, order, { business: "Kottu Hut", tz: TZ });
  for (const s of ["O-1001", "2 x Chicken kottu (mild)", "3600 LKR", "delivery 300 LKR", "14 Park Road", "cash", "Ayesha", "changes_requested"]) assert(o.includes(s), s);
});
