// The chat beside "What she knows" (desktop and tablet); on a phone the cards are in a drawer.
import { useState, type ReactNode } from "react";
import { LayoutPanelLeft } from "lucide-react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";
import { LoadError } from "@/components/common/LoadError";
import { useAuth } from "@/features/auth/AuthProvider";
import { useAgentSetup } from "@/features/agents/useAgentSetup";
import { useAgentKnowledge } from "@/features/knowledge/useAgentKnowledge";
import { KnowledgePanel } from "@/features/knowledge/KnowledgePanel";
import { CardSheet } from "@/features/knowledge/CardSheet";
import type { OpenCard } from "@/features/knowledge/cards";
import { useDocumentUpload } from "@/features/documents/useDocumentUpload";
import { OrchestratorChat } from "./OrchestratorChat";
import { useOrchestrator, type DoneInfo, type OrchestratorMode } from "./useOrchestrator";

type Props = {
  agentId: string; mode: OrchestratorMode; placeholder?: string; starterChips?: string[]; renderDone?: (info: DoneInfo) => ReactNode;
  /** The form that is open; kept by the page so a link can open one. */
  open: OpenCard | null; onOpen: (o: OpenCard | null) => void;
  /** Ask for a file first; called when that is done or closed. */
  askFile?: () => void;
};

export function OrchestratorWorkspace({ agentId, mode, placeholder, starterChips, renderDone, open, onOpen, askFile }: Props) {
  const { workspace } = useAuth();
  const isMobile = useIsMobile();
  const chat = useOrchestrator(agentId, mode);
  const know = useAgentKnowledge(agentId), setup = useAgentSetup(agentId), k = know.data, s = setup.data;
  const uploads = useDocumentUpload(agentId, workspace?.id);
  const [drawer, setDrawer] = useState(false), [seen, setSeen] = useState(0);
  const changed = Object.keys(chat.patchedPaths).length;

  const talk = (
    <OrchestratorChat agentId={agentId} chat={chat} uploads={uploads} placeholder={placeholder} starterChips={starterChips} guided={mode === "onboarding"} askFile={askFile}
      cardsHint={isMobile ? ' under "What she knows"' : undefined} doneCard={chat.done && renderDone ? renderDone(chat.done) : null} />
  );
  const panel = (know.isError && !k) || (setup.isError && !s)
    ? <LoadError what="what she knows" className="m-5" onRetry={() => { void know.refetch(); void setup.refetch(); }} />
    : <KnowledgePanel k={k} patched={chat.patchedPaths} onOpen={onOpen} />;
  const sheet = <CardSheet k={k} skills={s?.skills ?? []} open={open} onClose={() => onOpen(null)} />;

  if (isMobile) {
    return (
      <div className="relative flex h-full flex-col">
        <button onClick={() => { setDrawer(true); setSeen(changed); }} className="flex items-center gap-2 border-b bg-card px-4 py-2.5 text-sm font-medium">
          <LayoutPanelLeft className="h-4 w-4 text-brand-600" />What she knows
          {changed > seen && <span className="rounded-full bg-brand-500 px-1.5 text-xs text-white">{changed - seen} new</span>}
          <span className="ml-auto text-xs text-muted-foreground">{s ? `${s.setup.score}% ready` : ""}</span>
        </button>
        <div className="min-h-0 flex-1">{talk}</div>
        <Drawer open={drawer} onOpenChange={setDrawer}>
          <DrawerContent className="h-[85dvh]"><DrawerTitle className="sr-only">What she knows</DrawerTitle><div className="min-h-0 flex-1">{panel}</div></DrawerContent>
        </Drawer>
        {sheet}
      </div>
    );
  }
  return (
    <>
      <ResizablePanelGroup direction="horizontal" className="h-full" autoSaveId={`bs-orch-${mode}`}>
        <ResizablePanel defaultSize={52} minSize={36} className="min-w-0">{talk}</ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={48} minSize={32} className="min-w-0 bg-muted/30">{panel}</ResizablePanel>
      </ResizablePanelGroup>
      {sheet}
    </>
  );
}
