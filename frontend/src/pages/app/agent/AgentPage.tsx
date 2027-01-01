// One agent: overview, what she knows, skills, voice and connection.
import { useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import { Bot, Check, History, Loader2, Pause, Pencil, Play, Smartphone } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/EmptyState";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/AuthProvider";
import { inSetup, useAgents, type AgentSummary } from "@/features/agents/useAgents";
import { useAgentSetup } from "@/features/agents/useAgentSetup";
import { useAgentControl } from "@/features/agents/useAgentControl";
import { AgentStatus } from "@/features/agents/AgentStatus";
import { AgentDot } from "@/features/agents/AgentBadge";
import { LoadError } from "@/components/common/LoadError";
import { useAgentKnowledge } from "@/features/knowledge/useAgentKnowledge";
import { useOpenCard } from "@/features/knowledge/useOpenCard";
import { AddMenu } from "@/features/knowledge/AddMenu";
import { CardSheet } from "@/features/knowledge/CardSheet";
import { HistorySheet } from "@/features/knowledge/HistorySheet";
import { KnowledgeWorkspace } from "@/features/knowledge/KnowledgeWorkspace";
import { AddSkillSheet } from "@/features/skills/AddSkillSheet";
import { VoiceEditor } from "@/features/setup/VoiceEditor";
import { ConnectPanel } from "@/features/setup/ConnectPanel";
import { setupPath } from "@/features/setup/SetupShell";
import { ScheduleTab } from "@/features/schedule/ScheduleTab";
import { OverviewTab } from "./OverviewTab";
import { SkillsTab } from "./SkillsTab";

const TABS = [["", "Overview"], ["knowledge", "What she knows"], ["skills", "Skills"], ["voice", "Voice"], ["connect", "Connect"], ["schedule", "Schedule"]] as const;

export default function AgentPage() {
  const { id = "", tab = "" } = useParams(), navigate = useNavigate();
  const list = useAgents(), setup = useAgentSetup(id), knowledge = useAgentKnowledge(id), { role } = useAuth();
  const agents = list.data, data = setup.data, k = knowledge.data;
  const [open, setOpen] = useOpenCard();
  const [history, setHistory] = useState(false), [adding, setAdding] = useState<string | null>(null), [pausing, setPausing] = useState(false);
  const { busy, control } = useAgentControl();
  const agent = agents?.find((a) => a.id === id), canChange = role === "owner" || role === "admin";
  if (agents && !agent) return <div className="p-8"><EmptyState icon={Bot} title="This agent isn't here" description="It may have been deleted." action={<Button asChild><Link to="/app/agents">See your agents</Link></Button>} /></div>;
  if (!agents && list.isError) return <div className="p-8"><LoadError what="this agent" onRetry={() => void list.refetch()} /></div>;
  if (!agent) return <div className="space-y-4 p-8"><Skeleton className="h-10 w-64" /><Skeleton className="h-72 rounded-2xl" /></div>;
  // The overview and the skills need both; voice and connect load what they need themselves.
  const failed = (tab === "" || tab === "skills") && ((setup.isError && !data) || (knowledge.isError && !k));
  const full = tab === "knowledge";
  return (
    <div className={cn("flex flex-col", full && "-mb-8 h-[calc(100dvh-8rem)] sm:h-[calc(100dvh-4rem)]")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-5 sm:px-6 lg:px-8">
        <AgentDot agent={agent} className="h-8 w-8 text-sm" />
        <AgentName key={agent.name} agent={agent} />
        <AgentStatus agent={agent} />
        {!agent.messaging_enabled && <span title="WhatsApp messages are switched off" className="whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Calls only</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <AddMenu agentId={id} skills={data?.skills ?? []} onCard={setOpen} onSkill={canChange ? () => setAdding("") : undefined} />
          <Button size="sm" variant="outline" onClick={() => setHistory(true)}><History className="mr-1 h-4 w-4" />History</Button>
          {inSetup(agent) && <Button size="sm" variant="outline" asChild><Link to={`/app/agents/${id}/setup`}>Continue setup</Link></Button>}
          {agent.status === "live" && <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setPausing(true)}><Pause className="mr-1 h-3.5 w-3.5" />Pause</Button>}
          {agent.status === "paused" && agent.pause_reason === "disconnected" && <Button size="sm" variant="outline" asChild><Link to={`/app/agents/${id}/connect`}><Smartphone className="mr-1 h-3.5 w-3.5" />Connect WhatsApp</Link></Button>}
          {agent.status === "paused" && agent.pause_reason !== "disconnected" && <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void control(agent, "resume")}>{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1 h-3.5 w-3.5" />}Resume</Button>}
        </div>
      </div>
      <nav className="mt-4 flex shrink-0 gap-1 overflow-x-auto border-b px-4 sm:px-6 lg:px-8" aria-label="Agent">
        {TABS.map(([key, label]) => <NavLink key={key} end to={`/app/agents/${id}${key ? `/${key}` : ""}`} className={({ isActive }) => cn("whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors", isActive ? "border-brand-500 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{label}</NavLink>)}
      </nav>
      {full ? <div className="min-h-0 flex-1"><KnowledgeWorkspace key={id} agentId={id} /></div> : (
        <div className="px-4 py-6 sm:px-6 lg:px-8">
          {failed ? <LoadError what="this agent" onRetry={() => { void setup.refetch(); void knowledge.refetch(); }} />
            : tab === "voice" ? <VoiceEditor key={id} agentId={id} inSetup={false} />
            : tab === "connect" ? <div className="mx-auto max-w-4xl"><ConnectPanel key={id} agentId={id} blocked={inSetup(agent) && data?.setup.blocking.length ? `First add ${data.setup.blocking.map((m) => m.label).join(" and ")}.` : null} /></div>
            : tab === "schedule" ? <ScheduleTab key={id} agent={agent} canChange={canChange} />
            : tab === "skills" ? <SkillsTab agent={agent} data={data} k={k} canChange={canChange} onCard={setOpen} onAdd={setAdding} />
            : <OverviewTab agent={agent} data={data} k={k} canChange={canChange} onCard={setOpen} onAdd={setAdding} onTest={() => navigate(setupPath(id, "test"))} />}
        </div>
      )}
      {/* The knowledge tab opens forms by itself. */}
      {data && <AddSkillSheet agentId={id} live={agent.status === "live"} data={data} skill={adding} onSkill={setAdding} onClose={() => setAdding(null)} onCard={setOpen} />}
      {!full && <CardSheet k={k} skills={data?.skills ?? []} open={open} onClose={() => setOpen(null)} />}
      <HistorySheet agentId={id} open={history} onClose={() => setHistory(false)} />
      <AlertDialog open={pausing} onOpenChange={setPausing}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Pause {agent.name}?</AlertDialogTitle><AlertDialogDescription>Calls ring your phone as usual, and messages get no AI replies until you resume.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep live</AlertDialogCancel><AlertDialogAction onClick={() => void control(agent, "pause")}>Pause</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AgentName({ agent }: { agent: AgentSummary }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false), [name, setName] = useState(agent.name);
  const save = async () => {
    const n = name.trim();
    if (!n || n === agent.name) { setName(agent.name); setEditing(false); return; }
    const { error } = await supabase.from("agents").update({ name: n }).eq("id", agent.id);
    if (error) { toast.error(error.code === "23505" ? "Another agent already has this name. Choose a different one." : "Couldn't change the name. Please try again."); return; }
    setEditing(false);
    toast.success("Name changed");
    void qc.invalidateQueries({ queryKey: ["agents"] });
  };
  if (editing) {
    return (
      <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Input autoFocus value={name} maxLength={80} aria-label="Agent name" className="h-9 w-60" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setName(agent.name); setEditing(false); } }} />
        <Button size="icon" className="h-9 w-9" type="submit" aria-label="Save the name"><Check className="h-4 w-4" /></Button>
      </form>
    );
  }
  return (
    <h1 className="flex min-w-0 items-center gap-1.5 text-2xl font-semibold"><span className="truncate">{agent.name}</span>
      <button onClick={() => setEditing(true)} aria-label="Change the name" title="Only you see this name" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="h-4 w-4" /></button>
    </h1>
  );
}
