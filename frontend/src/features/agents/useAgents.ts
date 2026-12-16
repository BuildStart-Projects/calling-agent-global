import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";
import type { AgentType } from "@/app/nav";

export type AgentSummary = {
  id: string;
  name: string;
  type: AgentType;
  status: "draft" | "ready" | "live" | "paused";
  wa_status: "not_connected" | "qr" | "connected" | "logged_out";
  wa_phone: string | null;
  pause_reason?: "user" | "no_credits" | "admin" | "cycle_ended" | null;
  created_at: string;
};

/** WhatsApp logged this agent's number out (from the phone or by WhatsApp itself). Until the owner reconnects it,
 *  no WhatsApp call or message reaches the agent, even when its status is still "live". */
export const waLoggedOut = (a: Pick<AgentSummary, "wa_status">) => a.wa_status === "logged_out";

export function useAgents() {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: ["agents", workspace?.id],
    enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("agents")
        .select("id,name,type,status,pause_reason,wa_status,wa_phone,created_at")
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
