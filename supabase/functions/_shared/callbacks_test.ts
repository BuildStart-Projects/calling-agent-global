import { assert, assertEquals } from "jsr:@std/assert@1";
import { defaultNight, resolveCallbackTime, speakable, validTz, zonedTime } from "./callbacks.ts";

const TZ = "Asia/Colombo"; // UTC+05:30

Deno.test("zonedTime converts wall clock to UTC", () => {
  assertEquals(zonedTime(2026, 12, 10, 20, 0, TZ).toISOString(), "2026-12-10T14:30:00.000Z");
  assertEquals(zonedTime(2026, 7, 1, 20, 0, "America/New_York").toISOString(), "2026-07-02T00:00:00.000Z");
});

Deno.test("default night: before 7 PM → 8 PM today", () => {
  const now = zonedTime(2026, 12, 10, 10, 15, TZ);
  assertEquals(defaultNight(now, TZ).toISOString(), zonedTime(2026, 12, 10, 20, 0, TZ).toISOString());
});

Deno.test("default night: early evening → about 30 minutes from now", () => {
  const now = zonedTime(2026, 12, 10, 19, 32, TZ);
  const t = defaultNight(now, TZ);
  assert(+t - +now >= 30 * 60_000 && +t - +now < 36 * 60_000);
});

Deno.test("default night: late → tomorrow 8 PM", () => {
  const now = zonedTime(2026, 12, 10, 22, 40, TZ);
  assertEquals(defaultNight(now, TZ).toISOString(), zonedTime(2026, 12, 11, 20, 0, TZ).toISOString());
  const afterMidnight = zonedTime(2026, 12, 11, 0, 30, TZ);
  assertEquals(defaultNight(afterMidnight, TZ).toISOString(), zonedTime(2026, 12, 11, 20, 0, TZ).toISOString());
});

Deno.test("customer time is used when sensible", () => {
  const now = zonedTime(2026, 12, 10, 10, 0, TZ);
  const r = resolveCallbackTime("2026-12-10T15:00:00+05:30", now, TZ);
  assertEquals(r.source, "customer");
  assertEquals(r.due.toISOString(), "2026-12-10T09:30:00.000Z");
  // Just passed → shortly; far past, garbage or none → tonight.
  assertEquals(resolveCallbackTime(new Date(+now - 60_000).toISOString(), now, TZ).source, "customer");
  assertEquals(resolveCallbackTime("2026-12-01T10:00:00+05:30", now, TZ).source, "default_night");
  assertEquals(resolveCallbackTime("tomorrow", now, TZ).source, "default_night");
  assertEquals(resolveCallbackTime(undefined, now, TZ).source, "default_night");
});

Deno.test("speakable and validTz", () => {
  const now = zonedTime(2026, 12, 10, 10, 0, TZ);
  assertEquals(speakable(zonedTime(2026, 12, 10, 20, 0, TZ), TZ, now), "today at 8:00 PM");
  assertEquals(speakable(zonedTime(2026, 12, 11, 20, 0, TZ), TZ, now), "Friday 11 December at 8:00 PM");
  assertEquals(validTz("Not/AZone"), "UTC");
  assertEquals(validTz(null), "UTC");
});
