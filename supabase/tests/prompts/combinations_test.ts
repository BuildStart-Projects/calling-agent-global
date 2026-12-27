// The 8 allowed combinations, local and global: the right parts are there, nothing else is, and the rest of the prompt
// is exactly the main skill's own prompt.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildAll } from "../../../tools/prompt-check/build.ts";
import { agentTables, type Skills } from "./agents.ts";
import { SKILLS, skillByKey } from "../../functions/_shared/skills/registry.ts";
import templates from "./templates.json" with { type: "json" };

export const COMBINATIONS: Skills[] = SKILLS.filter((s) => s.roles.includes("main")).flatMap((s) => {
  const sets = s.helpersAllowed.reduce<string[][]>((acc, h) => [...acc, ...acc.map((x) => [...x, h])], [[]]);
  return sets.map((helpers) => ({ main: s.key, helpers }));
});
const build = async (main: string, market: "local" | "global", o: Parameters<typeof agentTables>[2] = {}) => (await buildAll(agentTables(main as any, market, o) as any))[0]!;
const enumOf = (b: any) => b.engine.tools.find((t: any) => t.name === "record_campaign_outcome").parameters.properties.outcome.enum as string[];

Deno.test("there are 8 combinations", () => assertEquals(COMBINATIONS.length, 8));

for (const market of ["local", "global"] as const) for (const skills of COMBINATIONS) {
  const helpers = skills.helpers ?? [], label = `${[skills.main, ...helpers].join(" + ")}, ${market}`;
  Deno.test(`combination: ${label}`, async () => {
    const b = await build(skills.main, market, { skills, rules: true });
    for (const [prompt, title] of [[b.calling, "ALSO ON THIS CALL"], [b.messaging, "ALSO IN THIS CHAT"]] as const) {
      assertEquals(prompt.split(title + "\n").length - 1, helpers.length ? 1 : 0, "the helper part is there once");
      for (const [k, start] of [["booking", "\nBOOKING"], ["order", "\nORDERS"]] as const) assertEquals(prompt.includes(start), helpers.includes(k), `${k} steps`);
      assert(!prompt.includes("{{"), "a placeholder was left");
      assert(!/PRICE AND DISCOUNTS|lowest with discount/.test(prompt), "no discount without a limit");
      assertEquals(prompt.includes("Products & services:"), helpers.length > 0 || skills.main === "sales");
      assertEquals(prompt.includes("(can be booked)") || prompt.includes("(can be ordered)"), helpers.length > 0);
    }
    // Tools: those of the skills that are on, in the fixed order, the same in calls and chat.
    const on = SKILLS.filter((s) => s.key === skills.main || helpers.includes(s.key));
    const own = on.flatMap((s) => s.tools.map((t) => t.decl.name));
    const all = SKILLS.flatMap((s) => s.tools.map((t) => t.decl.name));
    const names = (b.engine as any).tools.map((t: any) => t.name) as string[];
    assertEquals(names.filter((n) => all.includes(n)), own);
    assertEquals((b.chat_tools as any[]).map((t) => t.name).filter((n) => all.includes(n)), own);
    assertEquals(new Set(names).size, names.length);
    assertEquals(names.at(-1), "end_call");
    assertEquals(enumOf(b).filter((o) => ["booked", "ordered"].includes(o)), [on.some((s) => s.key === "booking") && "booked", on.some((s) => s.key === "order") && "ordered"].filter(Boolean) as string[]);

    // Everything else stays as with the main skill alone: remove what the helpers add and compare.
    const alone = await build(skills.main, market, { skills: { main: skills.main }, rules: true });
    const strip = (p: string) => p.replace(/\n\nALSO (ON THIS CALL|IN THIS CHAT)\n[\s\S]*?(?=\n\n)/, "").replace(/ \(can be (booked|ordered)\)/g, "").replace(/ You can finish this yourself on this call:.*?arrange it\./, "").replace(/ \(you can finish this yourself in this chat:.*?arrange it\)/, "")
      .replace(/^(Opening hours.*)\nHours for appointments: .*$/m, "$1").replace("Products & services:", "X:").replace(/^(Services|Products):$/m, "X:");
    assertEquals(strip(b.calling), strip(alone.calling));
    assertEquals(strip(b.messaging), strip(alone.messaging));
    const { business_prompt: p1, tools: _1, ...rest } = b.engine as any, { business_prompt: p2, tools: _2, ...restAlone } = alone.engine as any;
    assertEquals(rest, restAlone, "voice, speed, greeting and every other setting stay the same");
    // Local: the voice texts after the business prompt are untouched.
    if (market === "local") {
      const voice = (p: string) => p.slice(p.indexOf(templates.find((t) => t.key === "elevenlabs.sinhala_speech")!.body.slice(0, 80)));
      assert(voice(p1).length > 5000);
      assertEquals(voice(p1), voice(p2));
    }
  });
}

Deno.test("Sales with a helper: who finishes the next step", async () => {
  const says = (p: string) => p.includes("You can finish this yourself on this call");
  assert(says((await build("sales", "local", { skills: { main: "sales", helpers: ["booking"] } })).calling), "a visit is booked by Bookings");
  assert(!says((await build("sales", "local", { skills: { main: "sales", helpers: ["order"] } })).calling), "Orders can't book a visit");
  const file = { sales_playbook_file: { filename: "p.md", content: "# Our playbook\nInvite them to order.", uploaded_at: "2026-12-24" } };
  const own = (await build("sales", "local", { skills: { main: "sales", helpers: ["booking", "order"] }, data: file })).calling;
  assert(!says(own) && own.includes("If the next step is a visit, a demo or an appointment, or an order, finish it yourself on this call"));
  assert(!(await build("sales", "local", { data: file })).calling.includes("finish it yourself"));
});

Deno.test("hours: opening and booking hours are separate only when they differ", async () => {
  const sales = (await build("sales", "global", { skills: { main: "sales", helpers: ["booking"] } })).calling;
  assert(/Opening hours[^\n]*Sat 10:00–15:00[^\n]*\nHours for appointments: Mon 10:00–16:00/.test(sales));
  const booking = (await build("booking", "global")).calling; // no opening hours given: exactly as before
  assert(/hours[^\n]*Mon 10:00–16:00/i.test(booking) && !booking.includes("Hours for appointments"));
  const off = agentTables("sales", "global", { skills: { main: "sales", helpers: ["booking"] } }) as any;
  off.agent_skills.find((s: any) => s.skill_key === "booking").enabled = false;
  assert(!(await buildAll(off))[0]!.calling.includes("Hours for appointments"), "switched off: not shown");
});

Deno.test("each skill asks only for its own details", async () => {
  const t = agentTables("sales", "global", { skills: { main: "sales", helpers: ["booking", "order"] } }) as any;
  t.agent_skills.find((s: any) => s.skill_key === "booking").settings = { collect_fields: ["name", "car_model"] };
  const p = (await buildAll(t))[0]!.calling;
  assert(p.includes("3. Collect their name, car model. Read back the service"));
  assertEquals(p.split("car model").length - 1, 1);
  assert(p.includes("Collect name, preferred day only if needed"));
});

Deno.test("discount limit: the exact lowest price, and the order rule only with Orders", async () => {
  const data = { pricing: { discount: { type: "percent", value: 5, when: ["paid_in_full"], refuse_line: "Best I can do." } } };
  const s = await build("sales", "local", { data });
  assert(s.calling.includes("[s1] Hair colour (90 min): 9000 LKR (lowest with discount: 8550 LKR)"));
  assert(s.calling.includes("[s3] Bridal package: from 65000 LKR\n"), "no lowest price for a 'from' price");
  assert(s.calling.includes("asks for a better price and will pay in full today, you may agree"));
  assert(s.calling.includes('"Best I can do."') && !s.calling.includes("quote_order"));
  assert((s.engine as any).business_prompt.includes('(lowest with discount: 8550 LKR (say "'), "the Sinhala words are added");
  const o = await build("order", "local", { data });
  assert(o.calling.includes("give quote_order the discount_reason"));
  const quote = (b: any) => b.engine.tools.find((t: any) => t.name === "quote_order").parameters.properties;
  assert(quote(o).discount_reason && !quote(await build("order", "local")).discount_reason);
});

Deno.test("helper texts stay short", () => {
  for (const s of SKILLS) for (const [channel, max] of [["calling", 700], ["messaging", 400]] as const) {
    const key = skillByKey(s.key)!.prompts[channel].helper;
    if (key) assert(templates.find((t) => t.key === key)!.body.length <= max, key);
  }
});
