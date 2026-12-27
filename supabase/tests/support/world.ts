// One made-up agent in a pretend database, with its skills and tools.
import { assertEquals } from "jsr:@std/assert@1";
import { fakeDb } from "./fake-db.ts";
import { agentTables } from "../prompts/agents.ts";
import { runRuntimeTool } from "../../functions/_shared/runtime-tools.ts";

/** Same behaviour as the database function (which has its own tests in supabase/tests/database/skills.test.sql). */
export function world(line: "sales" | "booking" | "order", o: Parameters<typeof agentTables>[2] & { status?: string } = {}) {
  const t = agentTables(line, "global", { id: "a1", ...o }) as any;
  t.agents[0].status = o.status ?? "live";
  t.campaigns = []; t.confirmation_calls = []; t.agent_blueprint_versions = [];
  let refs = 1000;
  const db = fakeDb(t, {
    set_agent_skills: ({ p_agent, p_skills }) => {
      for (const s of p_skills) {
        const row = t.agent_skills.find((r: any) => r.agent_id === p_agent && r.skill_key === s.skill_key);
        if (row) Object.assign(row, { ...s, enabled_at: row.enabled_at ?? (s.enabled ? "now" : null) });
        else t.agent_skills.push({ agent_id: p_agent, ...s, enabled_at: s.enabled ? "now" : null });
      }
      const mains = t.agent_skills.filter((r: any) => r.role === "main" && r.enabled);
      assertEquals(mains.length, 1, "exactly one main skill");
    },
    next_ref: () => `O-${++refs}`,
  });
  const ctx = { db, agent: t.agents[0], workspaceId: "ws-a1", contact: null, channel: "call" as const } as any;
  const states = () => Object.fromEntries(t.agent_skills.map((r: any) => [r.skill_key, `${r.role} ${r.enabled ? "on" : r.enabled_at ? "off" : "setting up"}`]));
  return { t, db, ctx, agent: t.agents[0], states, tool: (n: string, a: Record<string, unknown>) => runRuntimeTool(n, a, ctx) as Promise<any> };
}
