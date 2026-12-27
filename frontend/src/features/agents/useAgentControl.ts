import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { callFunction } from "@/lib/supabase";
import { refreshAgent } from "./useAgentSetup";
import type { AgentSummary } from "./useAgents";

/** Pause and resume. `busy`: the agent it is working on. */
export function useAgentControl() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const control = async (a: Pick<AgentSummary, "id">, action: "pause" | "resume") => {
    setBusy(a.id);
    try { await callFunction("agent-control", { agent_id: a.id, action }); toast.success(action === "pause" ? "Agent paused" : "Agent is live again"); refreshAgent(qc, a.id); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  return { busy, control };
}
