// An agent and whole turns of its setup chat against made-up AI replies. The AI itself is never called.
import { fakeDb } from "../support/fake-db.ts";
import { agentTables, type Skills } from "../prompts/agents.ts";
import { openSession, runTurn } from "../../functions/_shared/setup-chat.ts";

const read = (f: string) => Deno.readTextFile(new URL(`../../migrations/${f}`, import.meta.url));
const newest = (await read("20261227000048_greetings_and_playbook_files.sql")).replace("('orchestrator.base', 5,", "('old', 5,") + await read("20261228000049_playbook_or_new.sql");
const sql = (await read("20261224000043_setup_chat_per_skill.sql")).replace("('orchestrator.base', 3,", "('old', 3,") + newest;
export const TEMPLATES = [...sql.matchAll(/\('([a-z_.]+)', (\d+), \$t\$([\s\S]*?)\$t\$/g)].map((m) => ({ id: m[1], key: m[1], version: Number(m[2]), body: m[3], active: true }));
for (const key of ["orchestrator.mode.knowledge", "playbook.generic"]) TEMPLATES.push({ id: key, key, version: 1, body: `(${key})`, active: true });

export type Reply = Record<string, unknown> | "down";
export function world(line: "sales" | "booking" | "order", o: { skills?: Skills; status?: string; data?: Record<string, unknown>; empty?: boolean } = {}) {
  const t = structuredClone(agentTables(line, "global", { id: "a1", ...o })) as any;
  Object.assign(t.agents[0], { status: o.status ?? "draft", created_at: "2026-12-24" });
  Object.assign(t.agent_blueprints[0], { field_meta: {}, version: 1, ...(o.empty ? { data: {} } : {}) });
  if (o.empty) { t.catalog_items = []; t.availability_rules = []; }
  t.prompt_templates.push(...TEMPLATES); t.orchestrator_sessions = []; t.orchestrator_messages = []; t.documents = []; t.availability_exceptions = []; t.industry_playbooks = []; t.usage_events = [];
  const db = fakeDb(t, { charge_usage: () => null, record_usage: () => null }), prompts: string[] = [];
  let seq = 0;
  /** What the pretend AI answers when it compares with the playbook (default: no contradiction), and what it was asked. */
  const compare = { replies: [] as Reply[], asked: [] as string[] };
  const turn = async (mode: string, input: { message?: string | null; docs?: string[]; confirm?: boolean; choices?: Array<"new" | "playbook" | null>; under?: string; skill?: string; failed?: string[] }, ...replies: Reply[]) => {
    const session = await openSession(db, t.agents[0], { mode, skillKey: input.skill, questions: { main: 5, helper: 3 } });
    const events: Array<[string, any]> = [], real = globalThis.fetch;
    Deno.env.set("OPENROUTER_API_KEY", "test");
    globalThis.fetch = ((_u: string, init: RequestInit) => {
      const all = JSON.parse(init.body as string).messages, checking = String(all[0].content).startsWith("You compare new details");
      if (checking) compare.asked.push(all.at(-1).content); else prompts.push(JSON.parse(init.body as string).messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content.map((c: any) => c.text).join(""))).join("\n====\n"));
      const r = checking ? compare.replies.shift() ?? { conflicts: [], adds: [], question: "" } : replies.shift() ?? "down";
      return Promise.resolve(r === "down" ? new Response("{}", { status: 402 }) : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(r) }, finish_reason: "stop" }], usage: { prompt_tokens: 0, completion_tokens: 0 } })));
    }) as any;
    try {
      await runTurn({ send: (e, d) => events.push([e, structuredClone(d)]), db, agent: t.agents[0], workspace: t.workspaces[0], session, message: input.message ?? null, attachmentIds: input.docs ?? [], failedFiles: input.failed, confirm: input.confirm ?? null, choices: input.choices ?? null, choicesFor: input.under ?? null, model: "m", free: true, requestId: "r" });
    } finally { globalThis.fetch = real; Deno.env.delete("OPENROUTER_API_KEY"); }
    for (const m of t.orchestrator_messages) m.created_at = m.seq ??= String(++seq).padStart(6, "0"); // same-millisecond rows keep their order
    return { events, names: events.map((e) => e[0]), get: (n: string) => events.find((e) => e[0] === n)?.[1], session: t.orchestrator_sessions.find((s: any) => s.id === session.id) };
  };
  return { t, db, turn, prompts, compare, bp: () => t.agent_blueprints[0] };
}
export const ask = (text: string, more: Record<string, unknown> = {}) => ({ reply: "", actions: [], question: { text, suggestions: ["A", "B"], why: "So she can answer." }, finish: null, off_topic: false, ...more });
export const act = (tool: string, args: unknown, more: Record<string, unknown> = {}) => ({ reply: "Saved.", actions: [{ tool, args }], question: null, finish: null, off_topic: false, ...more });
