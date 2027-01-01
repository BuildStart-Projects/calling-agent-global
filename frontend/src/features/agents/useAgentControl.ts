import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { callFunction } from "@/lib/supabase";
import { refreshAgent } from "./useAgentSetup";
import type { AgentSummary } from "./useAgents";

const DONE = { pause: "Agent paused", resume: "Agent is live again", messages_on: "WhatsApp messages are on", messages_off: "WhatsApp messages are off. Calls work as usual." };

/** Pause, resume, and WhatsApp messages on or off. `busy`: the agent it is working on. */
export function useAgentControl() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const control = async (a: Pick<AgentSummary, "id">, action: keyof typeof DONE) => {
    setBusy(a.id);
    try { await callFunction("agent-control", { agent_id: a.id, action }); toast.success(DONE[action]); refreshAgent(qc, a.id); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  return { busy, control };
}
