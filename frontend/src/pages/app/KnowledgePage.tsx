import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { PageBody } from "@/components/common/PageHeader";
import { useAgents } from "@/features/agents/useAgents";
import { KnowledgeWorkspace } from "@/features/knowledge/KnowledgeWorkspace";

export default function KnowledgePage() {
  const { data: agents, isError, refetch } = useAgents();
  const [params, setParams] = useSearchParams();
  const agentId = agents?.find((a) => a.id === params.get("agent"))?.id ?? agents?.[0]?.id;
  const choose = (id: string) => setParams({ agent: id }, { replace: true });
  // The address always says whose knowledge this is.
  useEffect(() => { if (agentId && agents!.length > 1 && !params.get("agent")) setParams((p) => { p.set("agent", agentId); return p; }, { replace: true }); }, [agentId, agents, params, setParams]);

  if (!agents && isError) return <PageBody className="pt-8"><LoadError what="your agents" onRetry={() => void refetch()} /></PageBody>;
  if (!agents) return <PageBody className="pt-8"><Skeleton className="h-96 rounded-2xl" /></PageBody>;
  if (!agents?.length || !agentId) {
    return (
      <PageBody className="pt-8">
        <EmptyState icon={BookOpen} title="No agents yet" description="Create an agent first, then teach it about your business here." action={<Button asChild><Link to="/app/new">Create an agent</Link></Button>} />
      </PageBody>
    );
  }
  return (
    <div className="-mb-8 flex h-[calc(100dvh-8rem)] flex-col sm:h-[calc(100dvh-4rem)]">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4 sm:px-6">
        <BookOpen className="h-5 w-5 text-brand-600 dark:text-brand-300" />
        <h1 className="text-base font-semibold">What she knows</h1>
        {agents.length > 1 && (
          <Select value={agentId} onValueChange={choose}>
            <SelectTrigger className="h-9 w-52" aria-label="Agent"><SelectValue /></SelectTrigger>
            <SelectContent>{agents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        <Button size="sm" variant="ghost" asChild className="ml-auto"><Link to={`/app/agents/${agentId}`}>Open agent</Link></Button>
      </div>
      <div className="min-h-0 flex-1"><KnowledgeWorkspace key={agentId} agentId={agentId} /></div>
    </div>
  );
}
