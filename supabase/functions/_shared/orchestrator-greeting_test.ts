import { assert, assertEquals } from "jsr:@std/assert@1";
import { GREETING_MAX, runOrchestratorTool, unknownNumbers, type ToolContext, type ToolEvent } from "./orchestrator-tools.ts";
import { Provenance } from "./provenance.ts";

function setup(owner: string) {
  const events: ToolEvent[] = [], updates: unknown[] = [];
  const rows: Record<string, unknown> = {
    channel_configs: { greeting: "Hi, our offer ends on 31 December", callback_greeting: null },
    catalog_items: [{ price_minor: 799900 }], agent_blueprints: { data: { notes: "Open 24/7" }, field_meta: {}, version: 1 },
  };
  const from = (t: string) => {
    const q: Record<string, unknown> = { data: rows[t], error: null };
    q.select = q.eq = q.single = () => q;
    q.update = (v: unknown) => { updates.push([t, v]); return q; };
    return q;
  };
  const ctx = { db: { from }, agent: { id: "a", type: "sales", wa_phone: null }, workspace: { currency: "LKR", timezone: "UTC" }, provenance: new Provenance(owner), source: "ai", emit: (e: ToolEvent) => events.push(e) } as unknown as ToolContext;
  return { ctx, events, updates };
}

Deno.test("greeting is saved exactly as the owner wrote it", async () => {
  const text = "හෙලෝ, Good morning Sir... මම Hasini.  විනාඩි දෙකක් කතා කරන්න පුළුවන්ද?";
  const { ctx, events, updates } = setup(text);
  const r = await runOrchestratorTool("set_calling_greeting", { greeting: text }, ctx);
  assertEquals(r, { ok: true, saved: { greeting: text } });
  assertEquals(updates, [["channel_configs", { greeting: text }]]);
  assertEquals(events.map((e) => e.path), ["calling.greeting"]);
});

Deno.test("greeting: invented numbers, empty and too long texts are not saved", async () => {
  const { ctx, updates } = setup("mention our offer");
  for (const greeting of ["50% off today!", "  ", "x".repeat(GREETING_MAX + 1)]) assertEquals((await runOrchestratorTool("set_calling_greeting", { greeting }, ctx)).ok, false);
  assertEquals(updates, []);
  assert((await runOrchestratorTool("set_calling_greeting", { greeting: "From Rs 7,999, open 24/7, until 31 December" }, ctx)).ok);
  assertEquals(unknownNumbers("5 and 6", "5", new Provenance("six")), []);
});
