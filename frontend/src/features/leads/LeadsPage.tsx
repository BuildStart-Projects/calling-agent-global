import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { MessageCircle, Phone, Target } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageBody, PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";
import { cn } from "@/lib/utils";
import { useAgentFilter, useOpenedRow } from "@/features/agents/agent-filter";
import { AgentFilterChip, AgentTag } from "@/features/agents/AgentBadge";
import { LoadError } from "@/components/common/LoadError";
import { ResultLink } from "@/features/results/links";
import { StartCampaignButton } from "@/features/campaigns/StartCampaignDialog";

type Lead = { id: string; intent: string; summary: string | null; details: Record<string, unknown> | null; status: "new" | "contacted" | "qualified" | "won" | "lost"; urgency: "low" | "normal" | "high"; source: string; created_at: string; contact_id: string | null; contact: { name: string | null; phone_e164: string | null } | null;
  agent_id: string; booking: { id: string; ref: string; status: string } | null; order: { id: string; ref: string; status: string } | null;
};
const STAGES: Lead["status"][] = ["new", "contacted", "qualified", "won", "lost"];
const URGENCY: Record<Lead["urgency"], string> = { high: "bg-destructive/10 text-destructive", normal: "bg-muted text-muted-foreground", low: "bg-muted text-muted-foreground" };

export default function LeadsPage() {
  const { workspace } = useAuth();
  const qc = useQueryClient();
  const [stage, setStage] = useState<Lead["status"] | "all">("all");
  const { agent, several, byId } = useAgentFilter();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["leads", workspace?.id, agent?.id ?? "all"],
    enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const q = supabase.from("leads").select("*, contact:contacts(name,phone_e164), booking:bookings(id,ref,status), order:orders(id,ref,status)").eq("workspace_id", workspace!.id).eq("is_test", false);
      const { data, error } = await (agent ? q.eq("agent_id", agent.id) : q).order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data as Lead[];
    },
  });
  useEffect(() => {
    if (!workspace?.id) return;
    const ch = supabase.channel("leads-live").on("postgres_changes", { event: "*", schema: "public", table: "leads", filter: `workspace_id=eq.${workspace.id}` }, () => qc.invalidateQueries({ queryKey: ["leads"] })).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [workspace?.id, qc]);
  // "From a sales call" on an order or booking leads here: show that lead.
  const [wanted, setWanted] = useState<string | null>(null), row = useRef<HTMLDivElement>(null);
  useOpenedRow<Lead>("leads", (l) => { setStage("all"); setWanted(l.id); });
  useEffect(() => { if (wanted) row.current?.scrollIntoView({ block: "center" }); }, [wanted, data]);
  const rows = (data ?? []).filter((l) => stage === "all" || l.status === stage);
  const update = async (l: Lead, status: Lead["status"]) => {
    const { error } = await supabase.from("leads").update({ status, ...(status === "contacted" ? { contacted_at: new Date().toISOString() } : {}) }).eq("id", l.id);
    if (error) toast.error("Couldn't update."); else qc.invalidateQueries({ queryKey: ["leads"] });
  };
  return (
    <>
      <PageHeader title="Leads" description="Customers your agent qualified for you to follow up." />
      <PageBody className="space-y-4">
        <AgentFilterChip />
        <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-1 gap-1.5 overflow-x-auto">
          {(["all", ...STAGES] as const).map((s) => <button key={s} onClick={() => setStage(s)} className={cn("whitespace-nowrap rounded-full px-3 py-1.5 text-sm capitalize", stage === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{s}{s !== "all" && <span className="ml-1.5 opacity-70">{(data ?? []).filter((l) => l.status === s).length}</span>}</button>)}
        </div>
        {(() => { const ids = [...new Set(rows.filter((l) => l.contact?.phone_e164 && l.contact_id && !["won", "lost"].includes(l.status)).map((l) => l.contact_id!))]; return ids.length ? <StartCampaignButton contactIds={ids} goal="lead_follow_up" label="Call these leads" /> : null; })()}
        </div>
        {isLoading ? <Skeleton className="h-64 rounded-xl" /> : isError ? <LoadError what="your leads" onRetry={() => void refetch()} /> : !rows.length ? <EmptyState icon={Target} title={stage === "all" ? "No leads yet" : `No ${stage} leads`} description="When customers ask for quotes, visits or callbacks, your agent records them here." /> : (
          <div className="overflow-hidden rounded-xl border bg-card">
            {rows.map((l) => (
              <div key={l.id} ref={l.id === wanted ? row : undefined} className={cn("flex flex-col gap-3 border-b p-4 last:border-0 sm:flex-row sm:items-center", l.id === wanted && "bg-accent/60")}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{l.contact?.name ?? l.contact?.phone_e164 ?? "Customer"}</span>
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs capitalize text-accent-foreground">{l.intent.replace(/_/g, " ")}</span>
                    {l.urgency !== "normal" && <span className={cn("rounded-full px-2 py-0.5 text-xs capitalize", URGENCY[l.urgency])}>{l.urgency}</span>}
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">{l.source === "call" ? <Phone className="h-3 w-3" /> : <MessageCircle className="h-3 w-3" />}{formatDistanceToNow(new Date(l.created_at), { addSuffix: true })}</span>
                    {several && !agent && <AgentTag agent={byId(l.agent_id)} />}
                    {l.order && <ResultLink kind="order" id={l.order.id}>{l.status === "won" ? "Won · ordered" : "Ordered"} {l.order.ref}{l.order.status === "cancelled" ? " · cancelled" : ""}</ResultLink>}
                    {l.booking && <ResultLink kind="booking" id={l.booking.id}>{l.status === "won" ? "Won · booked" : "Booked"} {l.booking.ref}{l.booking.status === "cancelled" ? " · cancelled" : ""}</ResultLink>}
                  </div>
                  {l.summary && <p className="mt-1 text-sm text-muted-foreground">{l.summary}</p>}
                  <LeadDetails details={l.details} />
                </div>
                <div className="flex items-center gap-2">
                  {l.contact?.phone_e164 && <a href={`https://wa.me/${l.contact.phone_e164.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">WhatsApp</a>}
                  <Select value={l.status} onValueChange={(v) => update(l, v as Lead["status"])}><SelectTrigger className="h-9 w-32 capitalize"><SelectValue /></SelectTrigger><SelectContent>{STAGES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent></Select>
                </div>
              </div>
            ))}
          </div>
        )}
      </PageBody>
    </>
  );
}

// Sales agents record what they learned about the customer; show it when present (other leads have none of these keys).
const DETAIL_LABELS: Array<[string, string]> = [
  ["customer_type", "Customer type"], ["main_problem", "Needs"], ["objection", "Doubt"], ["stage_reached", "Stage"], ["next_step", "Next step"], ["preferred_time", "Preferred time"],
];
function LeadDetails({ details }: { details: Record<string, unknown> | null }) {
  const items = DETAIL_LABELS.map(([k, label]) => [label, details?.[k]] as const).filter(([, v]) => typeof v === "string" && v.trim());
  if (!items.length) return null;
  return (
    <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map(([label, v]) => (
        <div key={label} className="flex gap-1"><dt className="text-muted-foreground">{label}:</dt><dd className="first-letter:uppercase">{String(v).replace(/_/g, " ")}</dd></div>
      ))}
    </dl>
  );
}
