// Step 1 again, for an agent that exists: changes are saved right away.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SetupShell, setupPath } from "@/features/setup/SetupShell";
import { LoadError } from "@/components/common/LoadError";
import { useAgents } from "@/features/agents/useAgents";
import { useAgentSetup, useSkillActions } from "@/features/agents/useAgentSetup";
import { savedToast } from "@/features/knowledge/useChanges";
import { SkillPicker } from "@/features/skills/SkillPicker";
import { MainSkillDialog } from "@/features/skills/MainSkillDialog";
import { skillMeta } from "@/features/skills/meta";

export default function SkillsStep() {
  const { id = "" } = useParams(), qc = useQueryClient();
  const { data, isError, refetch } = useAgentSetup(id), { data: agents } = useAgents(), actions = useSkillActions(id);
  const [busy, setBusy] = useState(false), [main, setMain] = useState<string | null>(null);
  const used = (data?.skills ?? []).filter((s) => s.state !== "off"), now = used.find((s) => s.role === "main")?.key ?? null;
  const live = agents?.find((a) => a.id === id)?.status === "live";
  const helper = async (key: string, on: boolean) => {
    setBusy(true);
    try {
      const row = data?.skills.find((s) => s.key === key);
      const r = on ? await (row ? actions.turnOn(key) : actions.add(key)) : await actions.turnOff(key);
      savedToast(qc, id, on ? `${skillMeta(key).name} added` : `${skillMeta(key).name} removed`, r.change_id, r.live);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <SetupShell agentId={id} step="skills" title="What should your agent mainly do?" description="She answers calls and WhatsApp messages either way."
      main={<Button size="lg" asChild><Link to={setupPath(id, "teach")}>Continue<ArrowRight className="ml-1.5 h-4 w-4" /></Link></Button>}>
      {!data && isError ? <LoadError what="her skills" onRetry={() => void refetch()} /> : !data ? <Skeleton className="h-64 rounded-2xl" /> : (
        <SkillPicker value={{ main: now, helpers: used.filter((s) => s.role === "helper").map((s) => s.key) }} busy={busy} onMain={(k) => k !== now && setMain(k)} onHelper={(k, on) => void helper(k, on)} />
      )}
      <MainSkillDialog agentId={id} live={live} to={main} from={now ?? ""} onClose={() => setMain(null)} />
    </SetupShell>
  );
}
