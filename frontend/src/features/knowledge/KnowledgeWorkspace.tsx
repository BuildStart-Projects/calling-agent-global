// The chat and the cards after setup: the owner says what to change.
import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { UPLOAD_CHIP } from "@/features/orchestrator/OrchestratorChat";
import { OrchestratorWorkspace } from "@/features/orchestrator/OrchestratorWorkspace";
import { useOpenCard } from "./useOpenCard";

const STARTERS = ["Add a service", "Update my prices", "Holiday hours", "Add a common question", UPLOAD_CHIP];
export function KnowledgeWorkspace({ agentId }: { agentId: string }) {
  const [open, setOpen] = useOpenCard(), [params, setParams] = useSearchParams();
  // "+ Add → File or price list" opens this page with ?upload=1.
  const uploadDone = useCallback(() => setParams((p) => { const n = new URLSearchParams(p); n.delete("upload"); return n; }, { replace: true }), [setParams]);
  return <OrchestratorWorkspace askFile={params.get("upload") === "1" ? uploadDone : undefined} agentId={agentId} mode="knowledge" placeholder="Tell me what to add or change…" starterChips={STARTERS} open={open} onOpen={setOpen} />;
}
