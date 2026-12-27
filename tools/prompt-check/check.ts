// Shows every difference between what the agents get now and the saved reference.
//   deno run -A --deny-net tools/prompt-check/check.ts save    ../prompt-reference     (writes reference.json)
//   deno run -A --deny-net tools/prompt-check/check.ts compare ../prompt-reference     (exit code 1 when anything differs)
//   deno run -A --deny-net tools/prompt-check/check.ts live    ../prompt-reference     (is the copy equal to the live prompts?)
import { buildAll, type Built } from "./build.ts";

const [mode, dir] = Deno.args;
if (!["save", "compare", "live"].includes(mode ?? "") || !dir) { console.error("usage: check.ts save|compare|live <folder>"); Deno.exit(2); }
const data = JSON.parse(await Deno.readTextFile(`${dir}/data.json`));
const now = await buildAll(data);

/** First differing line of two texts, with a little context. */
function firstDiff(a: string, b: string): string {
  const x = a.split("\n"), y = b.split("\n");
  const i = x.findIndex((l, n) => l !== y[n]);
  const n = i < 0 ? x.length : i;
  return `line ${n + 1}\n      was: ${(x[n] ?? "(end)").slice(0, 200)}\n      now: ${(y[n] ?? "(end)").slice(0, 200)}`;
}
const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 1) ?? "");

if (mode === "save") {
  await Deno.writeTextFile(`${dir}/reference.json`, JSON.stringify(now, null, 1), { mode: 0o600 });
  console.log(`Saved the reference of ${now.length} agents.`);
} else if (mode === "live") {
  let same = 0, other = 0;
  for (const b of now) for (const [channel, text] of [["calling", b.calling], ["messaging", b.messaging]] as const) {
    const live = data.channel_configs.find((c: any) => c.agent_id === b.agent && c.channel === channel)?.compiled_prompt;
    if (live == null) continue;
    if (live === text) same++; else { other++; console.log(`${b.agent.slice(0, 8)} ${b.market} ${b.type} ${channel}: ${firstDiff(live, text)}`); }
  }
  console.log(`${same} live prompts are reproduced exactly, ${other} differ.`);
} else {
  const ref = JSON.parse(await Deno.readTextFile(`${dir}/reference.json`)) as Built[];
  let diffs = 0, renamed = 0;
  for (const saved of ref) {
    // Known change (24 Dec 2026): without a business name customers hear "this business", not the agent's private name.
    const name = data.agent_blueprints.find((x: any) => x.agent_id === saved.agent)?.data?.business?.name ? null : data.agents.find((x: any) => x.id === saved.agent)?.name;
    const plain = <T>(v: T): T => (name && v ? JSON.parse(JSON.stringify(v).replaceAll(JSON.stringify(name).slice(1, -1), "this business")) : v);
    const r = plain(saved), b = plain(now.find((x) => x.agent === saved.agent)); // both: older saved texts may still hold the name
    if (name) renamed++;
    if (!b) { diffs++; console.log(`${r.agent.slice(0, 8)}: missing now`); continue; }
    const parts: Array<[string, unknown, unknown]> = [["calling prompt", r.calling, b.calling], ["chat prompt", r.messaging, b.messaging], ["chat tools", r.chat_tools, b.chat_tools]];
    for (const k of new Set([...Object.keys(r.engine), ...Object.keys(b.engine)])) parts.push([`engine ${k}`, r.engine[k], b.engine[k]]);
    for (const [name, was, is] of parts) if (JSON.stringify(was) !== JSON.stringify(is)) { diffs++; console.log(`${r.agent.slice(0, 8)} ${r.market} ${r.type} · ${name}: ${firstDiff(show(was), show(is))}`); }
  }
  console.log(diffs ? `\n${diffs} differences in ${ref.length} agents.` : `No differences: all ${ref.length} agents get exactly the same prompts, tools and settings.${renamed ? ` (${renamed} without a business name now say "this business".)` : ""}`);
  if (diffs) Deno.exit(1);
}
