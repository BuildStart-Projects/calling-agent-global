import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";
import { skillMeta } from "@/features/skills/meta";

export type AgentSkillRow = { skill_key: string; role: "main" | "helper"; enabled: boolean; enabled_at: string | null };
export type AgentSummary = {
  id: string;
  /** Only the owner sees it. */
  name: string;
  /** A place in the list of colours (AgentBadge.tsx). */
  color: number;
  skills: AgentSkillRow[];
  status: "draft" | "ready" | "live" | "paused";
  wa_status: "not_connected" | "qr" | "connected" | "logged_out";
  wa_phone: string | null;
  /** Off: calls only, no WhatsApp message goes out. */
  messaging_enabled: boolean;
  pause_reason?: "user" | "no_credits" | "admin" | "cycle_ended" | "disconnected" | null;
  created_at: string;
};

type WithSkills = Pick<AgentSummary, "skills">;
export const mainSkill = (a: WithSkills) => a.skills.find((s) => s.role === "main" && s.enabled)?.skill_key ?? "";
export const hasSkill = (a: WithSkills, key: string) => a.skills.some((s) => s.skill_key === key && s.enabled);
/** On now, or was on before: there can be bookings or orders. */
export const everHadSkill = (a: WithSkills, key: string) => a.skills.some((s) => s.skill_key === key && (s.enabled || s.enabled_at));
/** "Sales + Bookings" */
export const skillNames = (a: WithSkills) => [...a.skills].filter((s) => s.enabled).sort((x, y) => Number(y.role === "main") - Number(x.role === "main")).map((s) => skillMeta(s.skill_key).name).join(" + ") || "Agent";

/** WhatsApp logged this agent's number out (from the phone or by WhatsApp itself). Until the owner reconnects it,
 *  no WhatsApp call or message reaches the agent, even when its status is still "live". */
export const waLoggedOut = (a: Pick<AgentSummary, "wa_status">) => a.wa_status === "logged_out";
/** Never been live: setup isn't finished. */
export const inSetup = (a: Pick<AgentSummary, "status">) => a.status === "draft" || a.status === "ready";

export function useAgents() {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: ["agents", workspace?.id],
    enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("agents")
        .select("id,name,color,status,pause_reason,wa_status,wa_phone,messaging_enabled,created_at,skills:agent_skills(skill_key,role,enabled,enabled_at)")
        .eq("workspace_id", workspace!.id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as AgentSummary[];
    },
    // A WhatsApp logout can happen at any time: keep the status on screen fresh without a page reload.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}
