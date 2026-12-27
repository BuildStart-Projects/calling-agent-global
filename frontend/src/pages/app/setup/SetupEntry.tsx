// The setup path is for agents that have never been live. For the others each step is a tab of the agent page.
import { useRef, type ReactNode } from "react";
import { Navigate, useParams } from "react-router-dom";
import { ContinueSetup } from "@/features/setup/SetupShell";
import { inSetup, useAgents } from "@/features/agents/useAgents";
import { LoadError } from "@/components/common/LoadError";
import { FullPageSpinner } from "@/components/common/FullPageSpinner";

export default function SetupEntry({ instead, children }: { instead?: string; children?: ReactNode }) {
  const { id = "" } = useParams(), { data: agents, isError, refetch } = useAgents();
  // An agent that goes live on this very screen stays here, so the owner sees that it worked.
  const startedHere = useRef<string | null>(null);
  if (!agents) return isError ? <div className="p-8"><LoadError what="this agent" onRetry={() => void refetch()} /></div> : <FullPageSpinner />;
  const agent = agents.find((a) => a.id === id);
  if (agent && inSetup(agent)) startedHere.current = id;
  if (startedHere.current !== id) return <Navigate to={`/app/agents/${id}${instead ? `/${instead}` : ""}`} replace />;
  return children ?? <ContinueSetup agentId={id} />;
}
