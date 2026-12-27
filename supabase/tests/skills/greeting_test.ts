import { assert, assertEquals } from "jsr:@std/assert@1";
import { fakeDb } from "../support/fake-db.ts";
import { GREETING_MAX, runOrchestratorTool, unknownNumbers, type ToolContext, type ToolEvent } from "../../functions/_shared/orchestrator-tools.ts";
import { Provenance } from "../../functions/_shared/provenance.ts";

function setup(owner: string) {
  const events: ToolEvent[] = [];
  const t = {
    channel_configs: [{ agent_id: "a", channel: "calling", greeting: "Hi, our offer ends on 31 December", callback_greeting: null }],
    catalog_items: [{ agent_id: "a", price_minor: 799900 }], agent_blueprints: [{ agent_id: "a", data: { notes: "Open 24/7" }, field_meta: {}, version: 1 }],
  } as Record<string, any[]>;
  const ctx: ToolContext = { db: fakeDb(t), agentId: "a", workspace: { currency: "LKR", timezone: "UTC" }, provenance: new Provenance(owner), files: new Map(), emit: (e) => events.push(e), changes: [], locked: [], suggestions: [] };
  return { ctx, events, greeting: () => t.channel_configs![0].greeting };
}

Deno.test("greeting is saved exactly as the owner wrote it", async () => {
  const text = "හෙලෝ, Good morning Sir... මම Hasini.  විනාඩි දෙකක් කතා කරන්න පුළුවන්ද?";
  const { ctx, events, greeting } = setup(text);
  const r = await runOrchestratorTool("set_calling_greeting", { greeting: text }, ctx);
  assertEquals([r.ok, greeting()], [true, text]);
  assertEquals([events.map((e) => e.path), ctx.changes[0]!.before], [["calling.greeting"], "Hi, our offer ends on 31 December"]);
});

Deno.test("greeting: invented numbers, empty and too long texts are not saved", async () => {
  const { ctx, greeting } = setup("mention our offer"), before = greeting();
  for (const g of ["50% off today!", "  ", "x".repeat(GREETING_MAX + 1)]) assertEquals((await runOrchestratorTool("set_calling_greeting", { greeting: g }, ctx)).ok, false);
  assertEquals([greeting(), ctx.changes.length], [before, 0]);
  assert((await runOrchestratorTool("set_calling_greeting", { greeting: "From Rs 7,999, open 24/7, until 31 December" }, ctx)).ok);
  assertEquals(unknownNumbers("5 and 6", "5", new Provenance("six")), []);
});
