// The chat and the cards after setup: the owner says what to change.
import { OrchestratorWorkspace } from "@/features/orchestrator/OrchestratorWorkspace";
import { useOpenCard } from "./useOpenCard";

const STARTERS = ["Add a service", "Update my prices", "Holiday hours", "Add a common question", "Upload a price list"];
export function KnowledgeWorkspace({ agentId }: { agentId: string }) {
  const [open, setOpen] = useOpenCard();
  return <OrchestratorWorkspace agentId={agentId} mode="knowledge" placeholder="Tell me what to add or change…" starterChips={STARTERS} open={open} onOpen={setOpen} />;
}
