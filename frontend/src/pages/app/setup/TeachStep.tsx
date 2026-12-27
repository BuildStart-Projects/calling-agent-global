// Step 2: the chat and the cards, side by side.
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Check, PartyPopper } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { callFunction } from "@/lib/supabase";
import { SetupShell, setupPath } from "@/features/setup/SetupShell";
import { useOpenCard } from "@/features/knowledge/useOpenCard";
import { OrchestratorWorkspace } from "@/features/orchestrator/OrchestratorWorkspace";
import { refreshAgent, useAgentSetup } from "@/features/agents/useAgentSetup";

export default function TeachStep() {
  const { id = "" } = useParams(), navigate = useNavigate(), qc = useQueryClient();
  const { data } = useAgentSetup(id), [open, setOpen] = useOpenCard();
  const [leaving, setLeaving] = useState(false);
  const missing = data?.setup.missing.length ?? 0;
  const next = () => {
    setLeaving(true);
    // The chat asks nothing more; what is still missing shows as "!" and on the last step.
    void callFunction("agent-control", { agent_id: id, action: "finish_setup" }).then(() => refreshAgent(qc, id)).catch(() => undefined);
    navigate(setupPath(id, "voice"));
  };
  const button = <Button size="lg" onClick={next} disabled={leaving}>Continue<ArrowRight className="ml-1.5 h-4 w-4" /></Button>;
  return (
    <SetupShell agentId={id} step="teach" wide main={button} note={missing ? `${missing} still missing. You can add ${missing === 1 ? "it" : "them"} later.` : data ? "Everything she needs is here" : undefined}>
      <OrchestratorWorkspace key={id} agentId={id} mode="onboarding" open={open} onOpen={setOpen} renderDone={(done) => (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-brand-500/40 bg-card p-5 shadow-glow">
          <p className="flex items-center gap-2 font-semibold text-brand-700 dark:text-brand-300"><PartyPopper className="h-5 w-5" />{missing ? "That's all I'll ask for now" : "She knows what she needs"}</p>
          {done.summary && <p className="mt-2 text-sm text-muted-foreground">{done.summary}</p>}
          {done.defaults_applied.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-medium">I chose these for you</p>
              <ul className="mt-1.5 space-y-1 text-sm">{done.defaults_applied.map((d) => <li key={d} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />{d}</li>)}</ul>
              <p className="mt-2 text-xs text-muted-foreground">You can change them on the cards.</p>
            </div>
          )}
          <Button className="mt-4" onClick={next}>Choose a voice<ArrowRight className="ml-1 h-4 w-4" /></Button>
        </motion.div>
      )} />
    </SetupShell>
  );
}
