// "Ask AI about Sales": the same chat, about one skill only.
import { useEffect } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/features/auth/AuthProvider";
import { useDocumentUpload } from "@/features/documents/useDocumentUpload";
import { OrchestratorChat } from "@/features/orchestrator/OrchestratorChat";
import { useOrchestrator } from "@/features/orchestrator/useOrchestrator";
import { skillMeta } from "./meta";

const STARTERS: Record<string, string[]> = {
  sales: ["If they ask for a discount…", "When they say it's too expensive…", "Who my customers are"], booking: ["Change my booking hours", "I'm closed on…", "Leave a gap between bookings"], order: ["Change the delivery fee", "Add a product", "Ask for the delivery time"],
};

/** The chat about one skill, without a frame. `guided`: it is still being set up, so the chat asks the questions. */
export function SkillChat({ agentId, skill, guided, onPatched, cardsHint }: { agentId: string; skill: string; guided: boolean; onPatched?: (p: Record<string, number>) => void; cardsHint?: string }) {
  const { workspace } = useAuth();
  const chat = useOrchestrator(agentId, "skill", { skillKey: skill, autoStart: guided });
  const uploads = useDocumentUpload(agentId, workspace?.id);
  useEffect(() => { onPatched?.(chat.patchedPaths); }, [chat.patchedPaths, onPatched]);
  return <OrchestratorChat agentId={agentId} chat={chat} uploads={uploads} guided={guided} starterChips={guided ? undefined : STARTERS[skill]} placeholder={guided ? undefined : `Tell me about ${skillMeta(skill).name.toLowerCase()}…`} cardsHint={cardsHint ?? ""} />;
}

export function SkillChatSheet({ agentId, skill, onClose, onPatched }: { agentId: string; skill: string | null; onClose: () => void; onPatched?: (p: Record<string, number>) => void }) {
  return (
    <Sheet open={Boolean(skill)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b px-5 py-4 text-left"><SheetTitle>Ask AI about {skill ? skillMeta(skill).name : ""}</SheetTitle><SheetDescription className="text-xs">Say what to add or change. You see everything it saves.</SheetDescription></SheetHeader>
        <div className="min-h-0 flex-1">{skill && <SkillChat key={skill} agentId={agentId} skill={skill} guided={false} onPatched={onPatched} />}</div>
      </SheetContent>
    </Sheet>
  );
}
