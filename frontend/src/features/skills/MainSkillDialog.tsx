// Before another skill becomes the main one: says in plain words what will change.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { savedToast } from "@/features/knowledge/useChanges";
import { useSkillActions, type MainPlan } from "@/features/agents/useAgentSetup";
import { skillMeta } from "./meta";

const list = (keys: string[]) => keys.map((k) => skillMeta(k).name).join(" and ");

export function MainSkillDialog({ agentId, live, to, from, onClose }: { agentId: string; live: boolean; to: string | null; from: string; onClose: () => void }) {
  const qc = useQueryClient(), actions = useSkillActions(agentId);
  const [plan, setPlan] = useState<MainPlan | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    setPlan(null);
    if (!to) return;
    let gone = false;
    actions.previewMain(to).then((p) => { if (!gone) setPlan(p); }).catch((e) => { if (!gone) { toast.error((e as Error).message); onClose(); } });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, agentId]);
  const apply = async () => {
    setBusy(true);
    try { const r = await actions.setMain(to!); savedToast(qc, agentId, `${skillMeta(to!).name} is the main skill now`, r.change_id, r.live); onClose(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <AlertDialog open={Boolean(to)} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Make {to ? skillMeta(to).name : ""} the main skill?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>{to ? skillMeta(to).main?.aim : ""}</p>
              {plan && plan.becomes_helper.length > 0 && <p>{list(plan.becomes_helper)} stays on and helps when a caller asks for it.</p>}
              {plan && plan.switched_off.length > 0 && <p>{list(plan.switched_off)} will be switched off.</p>}
              {from === "sales" && <p>Your sales playbook is kept and used again if you switch back.</p>}
              <p>Nothing is deleted. {live ? "This changes your live agent right away." : ""}</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><Button onClick={() => void apply()} disabled={busy || !plan}>{(busy || !plan) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Change main skill</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
