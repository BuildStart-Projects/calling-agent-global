// Connecting a number switches the agent on, unless the owner or BuildStart paused her, she can't be paid for, or she isn't ready.
import { assertEquals } from "jsr:@std/assert@1";
import { fakeDb } from "../support/fake-db.ts";
import { agentTables } from "../prompts/agents.ts";
import { liveOnConnect, retryLive } from "../../functions/_shared/live-on-connect.ts";

type O = { market?: "global" | "local"; status?: string; reason?: string | null; credits?: number; active?: boolean; empty?: boolean; down?: number; wa?: string; ws?: string };
function world(o: O = {}) {
  const t = structuredClone(agentTables("sales", o.market ?? "global", { id: "a1" })) as any;
  Object.assign(t.agents[0], { status: o.status ?? "paused", pause_reason: o.reason === undefined ? "disconnected" : o.reason, wa_status: o.wa ?? "connected", calling_enabled: true });
  t.workspaces[0].status = o.ws ?? "active";

  t.orchestrator_sessions = [{ id: "o", agent_id: "a1", mode: "onboarding", status: "active" }]; t.landline_lines = [];
  Object.assign(t.agent_blueprints[0], { field_meta: {}, ...(o.empty ? { data: {} } : {}) });
  const db = fakeDb(t, { has_credits: (a: any) => (o.credits ?? 5) >= a.min_credits, local_state: () => ({ market: "local", active: o.active ?? true, call_seconds_remaining: 600 }), charge_usage: () => null, record_usage: () => null });
  const pushed: any[] = []; let down = o.down ?? 0;
  const run = async <T>(f: () => Promise<T>) => {
    const real = globalThis.fetch;
    Deno.env.set("ENGINE_BASE_URL", "http://engine.test"); Deno.env.set("GO_API_KEY_GLOBAL", "x");
    globalThis.fetch = ((_u: string, init: RequestInit) => {
      if (init?.method === "PUT" && down-- > 0) return Promise.resolve(Response.json({ error: "down" }, { status: 400 }));
      if (init?.method === "PUT") pushed.push(JSON.parse(init.body as string));
      return Promise.resolve(Response.json({}));
    }) as any;
    try { return await f(); } finally { globalThis.fetch = real; Deno.env.delete("ENGINE_BASE_URL"); Deno.env.delete("GO_API_KEY_GLOBAL"); }
  };
  return { t, db, pushed, connect: () => run(() => liveOnConnect(db, "a1")), sweep: () => run(() => retryLive(db)), now: () => [t.agents[0].status, t.agents[0].pause_reason ?? null] };
}

for (const market of ["global", "local"] as const) {
  Deno.test(`connecting a number switches her on (${market})`, async () => {
    for (const o of [{}, { status: "ready", reason: null }, { status: "draft", reason: null }, { reason: market === "local" ? "cycle_ended" : "no_credits" }]) {
      const w = world({ market, ...o }), r = await w.connect();
      assertEquals([r, w.now(), w.pushed.map((c) => [c.voice_enabled, c.auto_callback])], [{ live: true }, ["live", null], [[true, true]]]);
    }
  });
}

Deno.test("a pause by the owner or BuildStart stays", async () => {
  for (const reason of ["user", "admin", null]) {
    const w = world({ reason }), r = await w.connect();
    assertEquals([r.live, Boolean(r.why), w.now(), w.pushed.length], [false, true, ["paused", reason], 0]);
  }
});

Deno.test("already live, not ready yet, or the account is closed: nothing changes", async () => {
  const live = world({ status: "live", reason: null }); assertEquals([(await live.connect()).live, live.pushed.length], [true, 0]);
  const empty = world({ status: "draft", reason: null, empty: true }); assertEquals([(await empty.connect()).live, empty.now()], [false, ["draft", null]]);
  const closed = world({ ws: "pending_deletion" }); assertEquals([(await closed.connect()).live, closed.now()], [false, ["paused", "disconnected"]]);
});

Deno.test("no credits or package: she waits for the top-up or renewal", async () => {
  const g = world({ credits: 0 }); assertEquals([(await g.connect()).live, g.now()], [false, ["paused", "no_credits"]]);
  const l = world({ market: "local", active: false }); assertEquals([(await l.connect()).live, l.now()], [false, ["paused", "cycle_ended"]]);
});

Deno.test("the engine can't be reached: tried twice, never shown as live, and the sweep switches her on later", async () => {
  const once = world({ down: 1 }); assertEquals([(await once.connect()).live, once.now()], [true, ["live", null]]);
  const w = world({ down: 2 }); assertEquals([(await w.connect()).live, w.now()], [false, ["paused", "disconnected"]]);
  assertEquals([await w.sweep(), w.now()], [1, ["live", null]]);
  const off = world({ wa: "not_connected" }); assertEquals([await off.sweep(), off.now()], [0, ["paused", "disconnected"]]);
  const user = world({ reason: "user" }); assertEquals([await user.sweep(), user.now()], [0, ["paused", "user"]]);
});
