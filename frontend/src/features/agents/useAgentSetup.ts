// What an agent can do and what is still missing (agent-skills "status"), and the calls that change its skills.
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { callFunction } from "@/lib/supabase";

export type SkillState = "on" | "off" | "setting_up";
export type SkillStatus = { key: string; name: string; role: "main" | "helper"; state: SkillState; settings: { collect_fields?: string[] }; missing: string[]; recommended: string[] };
export type SetupItem = { key: string; label: string; card: string; required: boolean; done: boolean };
export type SetupGroup = { key: string; name: string; role: "main" | "helper" | null; state: SkillState | null; items: SetupItem[] };
export type Missing = { group: string; group_name: string; key: string; label: string; card: string };
export type Setup = { groups: SetupGroup[]; score: number; missing: Missing[]; blocking: Missing[] };
/** "now": used from the next call or chat. "soon": saved, live within 5 minutes. "saved": the agent isn't live yet. */
export type Live = "now" | "soon" | "saved" | null;
export type AgentSetup = { skills: SkillStatus[]; setup: Setup };

const key = (id: string | undefined) => ["agent-setup", id];

export function useAgentSetup(agentId: string | undefined) {
  return useQuery({
    queryKey: key(agentId),
    enabled: Boolean(agentId),
    queryFn: () => callFunction<AgentSetup>("agent-skills", { action: "status", agent_id: agentId }),
  });
}

/** Shows what the server just sent, without loading it again. */
export const setSetup = (qc: QueryClient, id: string, setup: Setup) => qc.setQueryData<AgentSetup>(key(id), (old) => (old ? { ...old, setup } : old));

/** Everything on screen about this agent is loaded again. */
export function refreshAgent(qc: QueryClient, id: string) {
  for (const k of ["knowledge", "agent-setup", "channel-configs", "history"]) void qc.invalidateQueries({ queryKey: [k, id] });
  void qc.invalidateQueries({ queryKey: ["booking-setup"] });
  void qc.invalidateQueries({ queryKey: ["agents"] });
}

export type SkillResult = AgentSetup & { live: Live; change_id: string | null };
export type MainPlan = { becomes_helper: string[]; switched_off: string[] };

export function useSkillActions(agentId: string) {
  const qc = useQueryClient();
  const run = async (body: Record<string, unknown>) => {
    const r = await callFunction<SkillResult>("agent-skills", { agent_id: agentId, ...body });
    qc.setQueryData<AgentSetup>(key(agentId), { skills: r.skills, setup: r.setup });
    refreshAgent(qc, agentId);
    return r;
  };
  return {
    add: (skill: string) => run({ action: "add", skill }),
    turnOn: (skill: string) => run({ action: "turn_on", skill }),
    turnOff: (skill: string) => run({ action: "turn_off", skill }),
    setMain: (skill: string) => run({ action: "set_main", skill }),
    previewMain: async (skill: string) => (await callFunction<{ changes: MainPlan }>("agent-skills", { action: "set_main", agent_id: agentId, skill, preview: true })).changes,
  };
}

/** "about 2 min" for what is still missing. */
export const minutesFor = (items: number) => `about ${Math.max(1, items * 2)} min`;
