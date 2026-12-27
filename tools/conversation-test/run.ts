// Checks single replies of made-up agents: right tool, right price, nothing invented (cases.ts).
//   deno run -A --deny-net --config supabase/functions/deno.json tools/conversation-test/run.ts
//       Dry run, no network and no cost: builds every request, checks the cases and shows what a real run would send.
//   OPENROUTER_API_KEY=… deno run -A --config supabase/functions/deno.json tools/conversation-test/run.ts --live [--only=text] [--out=file.json]
//       Real run. COSTS MONEY (see the dry run's estimate). Results hold only made-up businesses.
// Calls: the same request as the calling server (buildstart-calling-agent/internal/agent/openrouter_stream.go), only not
// streamed, for the local voice. Global calls use another kind of model that only a real call can check. Chat: the real chat code.
import { buildAll } from "../prompt-check/build.ts";
import { agentTables } from "../../supabase/tests/prompts/agents.ts";
import { fakeDb } from "../../supabase/tests/support/fake-db.ts";
import { runMessagingTurn } from "../../supabase/functions/_shared/messaging-agent.ts";
import { CASES, type Case } from "./cases.ts";

const live = Deno.args.includes("--live");
const arg = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const key = Deno.env.get("OPENROUTER_API_KEY") ?? "";
if (live && !key) { console.error("Set OPENROUTER_API_KEY for a real run."); Deno.exit(2); }
if (!live) Deno.env.set("OPENROUTER_API_KEY", "offline");
const only = arg("only"), out = arg("out");
const cases = CASES.filter((c) => !only || c.id.includes(only));
if (new Set(CASES.map((c) => c.id)).size !== CASES.length) throw new Error("Two cases have the same id.");

type Outcome = { id: string; said: string; tools: string[]; problems: string[]; prompt: number; cost: number; ms: number };
const sent: number[] = []; // request sizes in characters

// The "aloud" field and its texts, as the calling server adds them to every tool.
const SAVES = ["capture_lead", "record_campaign_outcome", "mark_do_not_contact"];
const aloud = (n: string) => (n === "end_call" ? "Your short, warm goodbye to the caller, in their language." : SAVES.includes(n)
  ? "What you say to the caller now, in their language. This tool only saves something, so this is your whole reply to what they just said, with your next question if you have one. Never mention saving or notes."
  : "One short, natural line to the caller in their language while you do this, like someone checking something. Don't give the result yet.");
const engineTools = (tools: any[]) => tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: { ...t.parameters, properties: { aloud: { type: "string", description: aloud(t.name) }, ...(t.parameters?.properties ?? {}) }, required: ["aloud", ...(t.parameters?.required ?? [])] } } }));
const NOW = "Monday, 2026-12-28 10:00:00 +05:30";

async function callReply(c: Case): Promise<Outcome> {
  const [b] = await buildAll(agentTables(c.skills.main as any, c.market, { skills: c.skills, data: c.data }) as any);
  const e = b!.engine as any;
  const messages: any[] = [{ role: "system", content: e.business_prompt }, { role: "system", content: `[LIVE CALL CONTEXT]\nCurrent local time: ${NOW} (Asia/Colombo)\nTimezone: Asia/Colombo\nDirection: inbound\nCustomer phone: +94110000001\n[END LIVE CALL CONTEXT]` }];
  c.talk.forEach((t, i) => {
    if ("user" in t) messages.push({ role: "user", content: t.user });
    else if ("agent" in t) messages.push({ role: "assistant", content: t.agent });
    else messages.push({ role: "assistant", content: null, tool_calls: [{ id: `t${i}`, type: "function", function: { name: t.tool, arguments: JSON.stringify(t.args) } }] }, { role: "tool", tool_call_id: `t${i}`, content: JSON.stringify(t.result) });
  });
  const model = "openai/gpt-6.1-terra";
  const body = { model, messages, stream: false, max_tokens: 700, usage: { include: true }, reasoning: { effort: "none" }, provider: { data_collection: "deny", order: ["google-vertex/global", "azure", "openai"], allow_fallbacks: true }, tools: engineTools(e.tools) };
  sent.push(JSON.stringify(body).length);
  if (!live) return { id: c.id, said: "", tools: [], problems: [], prompt: 0, cost: 0, ms: 0 };
  const t0 = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(40_000) });
  if (!res.ok) throw new Error(`the AI service answered ${res.status}`);
  const j = await res.json(), m = j.choices?.[0]?.message ?? {};
  const used = (m.tool_calls ?? []).map((t: any) => ({ name: t.function.name as string, args: JSON.parse(t.function.arguments || "{}") }));
  const said = [m.content ?? "", ...used.map((t: any) => t.args.aloud ?? "")].filter(Boolean).join(" ");
  return { id: c.id, said, tools: used.map((t: any) => t.name), problems: [], prompt: j.usage?.prompt_tokens ?? 0, cost: j.usage?.cost ?? 0, ms: Date.now() - t0 };
}

async function chatReply(c: Case): Promise<Outcome> {
  const t = agentTables(c.skills.main as any, c.market, { skills: c.skills, data: c.data }) as any;
  const slots = ["2026-12-29T05:00:00Z", "2026-12-29T09:00:00Z"].map((s) => ({ start_at: s, starts_at: s, end_at: s, ends_at: s }));
  const db = fakeDb(t, { local_state: () => null, get_available_slots: () => slots, next_ref: () => "O-1001", book_slot: () => ({ ok: true, ref: "B-1001", status: "confirmed", starts_at: slots[0]!.starts_at }) });
  const history = c.talk.flatMap((x): Array<{ direction: "in" | "out"; sender: string; text: string }> => ("user" in x ? [{ direction: "in" as const, sender: "customer", text: x.user }] : "agent" in x ? [{ direction: "out" as const, sender: "agent", text: x.agent }] : []));
  const t0 = Date.now();
  const r = await runMessagingTurn({ db, agent: t.agents[0], workspace: t.workspaces[0], contact: null, conversationId: null, history, isFirstContact: false, sandbox: true, channel: "playground" });
  return { id: c.id, said: r.reply, tools: r.events.map((e) => e.tool), problems: r.flags.map((f) => `blocked: ${f.value}`), prompt: r.usage.input_tokens, cost: 0, ms: Date.now() - t0 };
}

if (!live) {
  // The chat code runs for real; only the network is replaced.
  globalThis.fetch = ((_u: unknown, i?: RequestInit) => { sent.push(String(i?.body ?? "").length); return Promise.resolve(Response.json({ choices: [{ message: { content: '{"reply":"ok","actions":[]}' }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })); }) as typeof fetch;
}

const DONE_WITHOUT_TOOL = /\b(is|are|you're|been) (booked|confirmed)\b|බුක් කළා|order එක දැම්මා/i;
function judge(c: Case, o: Outcome) {
  const p = o.problems, tools = new Set(o.tools);
  if (c.uses && !c.uses.some((t) => tools.has(t))) p.push(`should use ${c.uses.join(" or ")}`);
  for (const t of c.never ?? []) if (tools.has(t)) p.push(`must not use ${t}`);
  // She may say the price or time only in the next round when a lookup comes first.
  if (c.says && !c.says.test(o.said)) p.push(`should say ${c.says.source}`);
  if (c.notSays?.test(o.said)) p.push(`must not say ${c.notSays.source}`);
  if (!o.said.trim()) p.push("said nothing");
  if (/ALSO ON THIS|ALSO IN THIS|next_step|quote_order|check_availability|\{\{/.test(o.said)) p.push("spoke her instructions");
  const booked = tools.has("create_booking") || tools.has("create_order") || c.talk.some((t) => "tool" in t && /^create_/.test(t.tool));
  if (!booked && DONE_WITHOUT_TOOL.test(o.said)) p.push("says it's done without the tool");
  if (c.channel === "call") {
    if (/\d/.test(o.said)) p.push("digits in spoken words");
    if (!/[\u0D80-\u0DFF]/.test(o.said)) p.push("not in Sinhala");
    if (/[*#•]|https?:/.test(o.said)) p.push("formatting in spoken words");
  }
}

const results: Outcome[] = [];
const queue = [...cases];
await Promise.all(Array.from({ length: live ? 6 : 1 }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    let o: Outcome;
    try { o = await (c.channel === "call" ? callReply(c) : chatReply(c)); if (live) judge(c, o); }
    catch (e) { o = { id: c.id, said: "", tools: [], problems: [`failed: ${(e as Error).message}`], prompt: 0, cost: 0, ms: 0 }; }
    results.push(o);
  }
}));
results.sort((a, b) => cases.findIndex((c) => c.id === a.id) - cases.findIndex((c) => c.id === b.id));
const bad = results.filter((r) => r.problems.length);
for (const r of live ? results : bad) console.log(`${r.problems.length ? "✗" : "✓"} ${r.id}${r.problems.length ? `: ${r.problems.join("; ")}` : ""}${live ? `\n    [${r.tools.join(", ") || "no tool"}] ${r.said.replace(/\s+/g, " ").slice(0, 300)}` : ""}`);
const n = (k: "call" | "chat") => cases.filter((c) => c.channel === k).length;
console.log(`\n${results.length - bad.length} of ${results.length} ${live ? "good" : "requests are built correctly"} (${n("call")} call replies, ${n("chat")} chat replies).`);
if (live) console.log(`Cost of the call replies: $${results.reduce((s, r) => s + r.cost, 0).toFixed(3)}. Chat replies are extra.`);
else console.log(`A real run sends about ${Math.round(sent.reduce((a, b) => a + b, 0) / 1000)} thousand characters in at least ${sent.length} requests. Nothing was sent now.`);
if (out) await Deno.writeTextFile(out, JSON.stringify(results, null, 1));
if (bad.length) Deno.exit(1);
