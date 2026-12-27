import { assertEquals } from "jsr:@std/assert@1";
import { autoAgentName, keepAutoName } from "./agent-names.ts";
import type { SkillRow } from "./skills/registry.ts";

const rows = (main: string) => [{ skill_key: "order", role: "helper", enabled: true, enabled_at: null, settings: {} }, { skill_key: main, role: "main", enabled: true, enabled_at: null, settings: {} }] as unknown as SkillRow[];
/** Records what is asked of the database. */
const fake = () => { const calls: unknown[] = []; return { calls, db: { rpc: (f: string, a: Record<string, unknown>) => { calls.push([f, a]); return Promise.resolve({ data: a.p_name, error: null }); } } as never }; };

Deno.test("the automatic name is the business and the main skill", () => {
  assertEquals(autoAgentName(" Anna's Salon ", rows("booking")), "Anna's Salon · Bookings");
  assertEquals(autoAgentName("", rows("booking")), null);
  assertEquals(autoAgentName(undefined, rows("sales")), null);
  assertEquals(autoAgentName("x".repeat(200), rows("sales"))!.length, 60 + " · Sales".length);
});

Deno.test("only automatic names are kept up to date, and only when they change", async () => {
  const { db, calls } = fake(), agent = { id: "a", name: "New agent", name_source: "auto" };
  await keepAutoName(db, { ...agent, name_source: "user" }, "Anna's Salon", rows("booking"));
  await keepAutoName(db, { id: "a" }, "Anna's Salon", rows("booking")); // before the database has the column
  await keepAutoName(db, agent, null, rows("booking"));
  assertEquals(calls, []);
  await keepAutoName(db, agent, "Anna's Salon", rows("booking"));
  await keepAutoName(db, agent, "Anna's Salon", rows("booking"));
  assertEquals(calls, [["set_auto_agent_name", { p_agent: "a", p_name: "Anna's Salon · Bookings" }]]);
});
