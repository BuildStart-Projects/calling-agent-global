// The owner's switch "WhatsApp messages": off means no message leaves the agent's number, and calls stay exactly as they are.
import { assertEquals } from "jsr:@std/assert@1";
import { fakeDb } from "../support/fake-db.ts";
import { agentTables } from "../prompts/agents.ts";
import { compileCalling, engineConfig, loadCompileContext } from "../../functions/_shared/compiler.ts";
import { alertOwner } from "../../functions/_shared/runtime-tools.ts";
import { onCampaignCall } from "../../functions/_shared/campaign-results.ts";

/** What was sent, as "session > number". */
async function sends(run: () => Promise<unknown>) {
  const real = globalThis.fetch, out: string[] = [];
  Deno.env.set("ENGINE_BASE_URL", "http://engine.test"); Deno.env.set("GO_API_KEY_GLOBAL", "x");
  globalThis.fetch = ((u: string, init: RequestInit) => {
    out.push(`${String(u).split("/sessions/")[1]?.split("/")[0]} > ${JSON.parse(init.body as string).to}`);
    return Promise.resolve(Response.json({ success: true, message_id: "m" }));
  }) as any;
  try { await run(); } finally { globalThis.fetch = real; Deno.env.delete("ENGINE_BASE_URL"); Deno.env.delete("GO_API_KEY_GLOBAL"); }
  return out;
}

for (const market of ["global", "local"] as const) {
  Deno.test(`messages off (${market}): only the missed-call message goes away for the engine`, async () => {
    const config = async (on?: boolean) => {
      const t = structuredClone(agentTables("sales", market, { id: "a1" })) as any;
      Object.assign(t.agents[0], { status: "live", calling_enabled: true, ...(on === undefined ? {} : { messaging_enabled: on }) });
      t.channel_configs.find((c: any) => c.channel === "calling").missed_call_message = "Sorry we missed you";
      const db = fakeDb(t), ctx = await loadCompileContext(db, "a1");
      return engineConfig(ctx, (await compileCalling(db, ctx)).prompt);
    };
    const [before, on, off] = [await config(), await config(true), await config(false)];
    assertEquals(on, before);
    assertEquals(on.fallback_message, "Sorry we missed you");
    assertEquals(off, { ...on, fallback_message: "" });
    assertEquals([off.voice_enabled, off.auto_callback], [true, true]);
  });
}

const T = "44444444-aaaa-4aaa-8aaa-111111111111";
const agent = (id: string, on: boolean) => ({ id, workspace_id: "w", name: id, status: "live", wa_status: "connected", engine_session_id: `s-${id}`, handoff_phone_e164: "+94770000001", messaging_enabled: on });

Deno.test("messages off: alerts to the owner never leave from this agent", async () => {
  const run = (a: any, ...others: any[]) => sends(() => alertOwner(fakeDb({ agents: [a, ...others], workspaces: [{ id: "w" }] }), "w", a, "hi"));
  assertEquals(await run(agent("a", true)), ["s-a > +94770000001"]);
  assertEquals(await run(agent("a", false)), []);
  assertEquals(await run(agent("a", false), agent("b", true)), ["s-b > +94770000001"]);
  assertEquals(await run(agent("a", false), agent("b", false)), []);
});

Deno.test("messages off: no campaign message after the last unanswered call, the result is still saved", async () => {
  for (const on of [true, false]) {
    const a = agent("a", on), schedule = { retries: { max: 0 }, no_answer_message: { enabled: true, text: "We tried to call you" } };
    const campaign = { id: "c", agent_id: "a", status: "running", channel: "whatsapp", schedule };
    const t = { agents: [a], workspaces: [{ id: "w", market: "global" }], campaigns: [campaign], campaign_targets: [{ id: T, campaign_id: "c", campaign, contact_id: null, phone_e164: "+94770000002", attempts: 1, status: "calling", variables: {} }], agent_blueprints: [{ agent_id: "a", data: {} }] } as any;
    assertEquals([await sends(() => onCampaignCall(fakeDb(t), a, T, "no_answer", "call-1")), t.campaign_targets[0].status], [on ? ["s-a > +94770000002"] : [], "no_answer"]);
  }
});
