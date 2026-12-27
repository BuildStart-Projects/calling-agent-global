// Step 1 of setup, before there is an agent: the skills and a name.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Bot, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callFunction } from "@/lib/supabase";
import { SetupShell, setupPath } from "@/features/setup/SetupShell";
import { DescribeBusiness, SkillPicker, type Picked } from "@/features/skills/SkillPicker";
import { helpersFor } from "@/features/skills/meta";
import { EmptyState } from "@/components/common/EmptyState";
import { useAuth } from "@/features/auth/AuthProvider";
import { useAgents } from "@/features/agents/useAgents";

export default function NewAgentPage() {
  const navigate = useNavigate(), qc = useQueryClient(), { role } = useAuth();
  const [picked, setPicked] = useState<Picked>({ main: null, helpers: [] });
  const [name, setName] = useState(""), [busy, setBusy] = useState(false);
  const { data: agents } = useAgents(), taken = Boolean(name.trim()) && (agents ?? []).some((a) => a.name.toLowerCase() === name.trim().toLowerCase());
  const pickMain = (main: string) => setPicked((p) => ({ main, helpers: p.helpers.filter((h) => helpersFor(main).some((s) => s.key === h)) }));
  const create = async () => {
    if (!picked.main) return;
    setBusy(true);
    try {
      const r = await callFunction<{ agent_id: string }>("agent-skills", { action: "create", main: picked.main, helpers: picked.helpers, name: name.trim() || undefined });
      await qc.invalidateQueries({ queryKey: ["agents"] });
      navigate(setupPath(r.agent_id, "teach"));
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  // Said before the choices, not after them.
  if (role === "member") return <div className="p-8"><EmptyState icon={Bot} title="Only an owner or admin can create agents" description="Ask the person who set up this account to add one for you." action={<Button asChild><Link to="/app/agents">See your agents</Link></Button>} /></div>;
  return (
    <SetupShell agentId={null} step="skills" title="What should your agent mainly do?" description="She answers calls and WhatsApp messages either way. You can change this later."
      note={!picked.main ? "Pick one to continue" : taken ? "Choose a different name" : undefined}
      main={<Button size="lg" onClick={() => void create()} disabled={!picked.main || busy || taken}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Continue<ArrowRight className="ml-1.5 h-4 w-4" /></Button>}>
      <div className="space-y-8">
        <SkillPicker value={picked} busy={busy} onMain={pickMain} onHelper={(k, on) => setPicked((p) => ({ ...p, helpers: on ? [...p.helpers, k] : p.helpers.filter((h) => h !== k) }))} />
        <DescribeBusiness onPick={(p) => setPicked({ main: p.main, helpers: p.helpers })} />
        <div className="max-w-md space-y-1.5 border-t pt-6">
          <Label htmlFor="agent-name">Name this agent <span className="font-normal text-muted-foreground">(optional)</span></Label>
          <Input id="agent-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Colombo branch" aria-invalid={taken} />
          {taken ? <p className="text-xs text-destructive">You already have an agent with this name.</p> : <p className="text-xs text-muted-foreground">Only you see this. Customers never hear it. Leave it empty and we'll name her after your business.</p>}
        </div>
      </div>
    </SetupShell>
  );
}
