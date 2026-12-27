import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, format } from "date-fns";
import { MapPin, MessageCircle, Phone, ShoppingBag, Store, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageBody, PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { supabase } from "@/lib/supabase";
import { formatMoney } from "@/lib/format";
import { useAuth } from "@/features/auth/AuthProvider";
import { cn } from "@/lib/utils";
import { hasSkill } from "@/features/agents/useAgents";
import { useAgentFilter, useOpenedRow } from "@/features/agents/agent-filter";
import { AgentFilterChip, AgentTag } from "@/features/agents/AgentBadge";
import { LoadError } from "@/components/common/LoadError";
import { FromLead } from "@/features/results/links";
import { ConfirmAllButton, ConfirmByCallButton, ConfirmStatusBadge } from "@/features/confirm/ConfirmCall";

type Order = {
  id: string; agent_id: string; ref: string; items: Array<{ name: string; qty: number; total_minor: number; options?: Record<string, string> }>; subtotal_minor: number; delivery_fee_minor: number; discount_minor?: number; discount_note?: string | null;
  total_minor: number; currency: string; fulfillment: "delivery" | "pickup"; address: string | null; payment_method: string | null; customer_name: string | null;
  customer_phone: string | null; status: "new" | "confirmed" | "preparing" | "completed" | "cancelled"; source: string; notes: string | null; is_test: boolean; created_at: string;
  contact_id: string | null; customer_confirmed_at: string | null; confirm_call_status: string | null;
};
const TABS: Array<[Order["status"], string]> = [["new", "New"], ["confirmed", "Confirmed"], ["preparing", "Preparing"], ["completed", "Completed"], ["cancelled", "Cancelled"]];
const NEXT: Partial<Record<Order["status"], [Order["status"], string]>> = { new: ["confirmed", "Confirm order"], confirmed: ["preparing", "Start preparing"], preparing: ["completed", "Mark completed"] };

export default function OrdersPage() {
  const { workspace } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Order["status"]>("new");
  const [open, setOpen] = useState<Order | null>(null);
  const { agent, agents, several, byId } = useAgentFilter();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["orders", workspace?.id, agent?.id ?? "all"],
    enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const q = supabase.from("orders").select("*").eq("workspace_id", workspace!.id).eq("is_test", false);
      const { data, error } = await (agent ? q.eq("agent_id", agent.id) : q).order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data as Order[];
    },
  });
  useEffect(() => {
    if (!workspace?.id) return;
    const ch = supabase.channel("orders-live").on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `workspace_id=eq.${workspace.id}` }, (p) => {
      if (p.eventType === "INSERT") toast.success(`New order ${(p.new as Order).ref}`);
      qc.invalidateQueries({ queryKey: ["orders"] });
    }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [workspace?.id, qc]);
  const counts = useMemo(() => Object.fromEntries(TABS.map(([s]) => [s, (data ?? []).filter((o) => o.status === s).length])), [data]);
  const rows = (data ?? []).filter((o) => o.status === tab);
  const queuedCalls = (data ?? []).filter((o) => o.confirm_call_status === "queued").length;
  // An agent that no longer takes orders doesn't make confirmation calls for them either.
  const takesOrders = (id: string) => { const a = byId(id); return Boolean(a && hasSkill(a, "order")); };
  useOpenedRow<Order>("orders", (o) => { setTab(o.status); setOpen(o); });
  const callable = (o: Order) => takesOrders(o.agent_id) && o.status === "new" && Boolean(o.customer_phone || o.contact_id);
  const setStatus = async (o: Order, status: Order["status"]) => {
    const { error } = await supabase.from("orders").update({ status }).eq("id", o.id);
    if (error) return toast.error("Couldn't update the order.");
    toast.success(`${o.ref} → ${status}`); setOpen(null); qc.invalidateQueries({ queryKey: ["orders"] });
  };
  return (
    <>
      <PageHeader title="Orders" description="Orders taken by your agent on calls and WhatsApp." actions={(agent ? [agent] : agents).some((a) => hasSkill(a, "order")) ? <ConfirmAllButton kind="order" agentId={agent?.id} queuedCount={queuedCalls} /> : undefined} />
      <PageBody className="space-y-4">
        <AgentFilterChip />
        <div className="flex gap-1.5 overflow-x-auto">{TABS.map(([s, l]) => <button key={s} onClick={() => setTab(s)} className={cn("whitespace-nowrap rounded-full px-3 py-1.5 text-sm", tab === s ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{l}{counts[s] ? <span className="ml-1.5 tabular opacity-80">{counts[s]}</span> : null}</button>)}</div>
        {isLoading ? <Skeleton className="h-64 rounded-xl" /> : isError ? <LoadError what="your orders" onRetry={() => void refetch()} /> : !rows.length ? <EmptyState icon={ShoppingBag} title={tab === "new" ? "No new orders" : `No ${tab} orders`} description={agent && !hasSkill(agent, "order") ? `${agent.name} doesn't take orders.` : "Orders appear here the moment a customer confirms one."} /> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((o) => (
              <div key={o.id} role="button" tabIndex={0} onClick={() => setOpen(o)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(o); } }} className="surface cursor-pointer p-4 text-left transition-colors hover:border-brand-500/50">
                <div className="flex items-center justify-between"><span className="flex min-w-0 items-center gap-2"><span className="font-semibold">{o.ref}</span>{several && !agent && <AgentTag agent={byId(o.agent_id)} />}</span><span className="shrink-0 pl-2 text-xs text-muted-foreground">{formatDistanceToNow(new Date(o.created_at), { addSuffix: true })}</span></div>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">{o.customer_name ?? "Customer"}<ConfirmStatusBadge status={o.confirm_call_status} confirmedAt={o.customer_confirmed_at} /></p>
                <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</p>
                <div className="mt-3 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">{o.fulfillment === "delivery" ? <Truck className="h-3.5 w-3.5" /> : <Store className="h-3.5 w-3.5" />}{o.fulfillment} · {o.source === "call" ? <Phone className="h-3 w-3" /> : <MessageCircle className="h-3 w-3" />}</span>
                  <span className="font-display text-lg font-semibold tabular">{formatMoney(o.total_minor, o.currency)}</span>
                </div>
                {callable(o) && <div className="mt-3 border-t pt-3"><ConfirmByCallButton kind="order" id={o.id} status={o.confirm_call_status} confirmedAt={o.customer_confirmed_at} className="w-full" /></div>}
              </div>
            ))}
          </div>
        )}
      </PageBody>
      <Sheet open={Boolean(open)} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open && (
            <>
              <SheetHeader><SheetTitle className="flex flex-wrap items-center gap-2">Order {open.ref}<ConfirmStatusBadge status={open.confirm_call_status} confirmedAt={open.customer_confirmed_at} /></SheetTitle><p className="text-sm text-muted-foreground">{format(new Date(open.created_at), "PPp")} · via {open.source}</p>{several && <AgentTag agent={byId(open.agent_id)} />}<div><FromLead kind="order" id={open.id} /></div></SheetHeader>
              <div className="mt-6 space-y-4 text-sm">
                <div className="rounded-xl border p-4">
                  {open.items.map((i, idx) => <div key={idx} className="flex justify-between py-1"><span>{i.qty}× {i.name}{i.options && Object.keys(i.options).length ? <span className="text-muted-foreground"> ({Object.values(i.options).join(", ")})</span> : null}</span><span className="tabular">{formatMoney(i.total_minor, open.currency)}</span></div>)}
                  <div className="mt-2 space-y-1 border-t pt-2 text-muted-foreground">
                    <div className="flex justify-between"><span>Subtotal</span><span className="tabular">{formatMoney(open.subtotal_minor, open.currency)}</span></div>
                    {open.discount_minor ? <div className="flex justify-between"><span>Discount</span><span className="tabular">−{formatMoney(open.discount_minor, open.currency)}</span></div> : null}
                    {open.fulfillment === "delivery" && <div className="flex justify-between"><span>Delivery</span><span className="tabular">{formatMoney(open.delivery_fee_minor, open.currency)}</span></div>}
                  </div>
                  <div className="mt-2 flex justify-between border-t pt-2 font-semibold"><span>Total</span><span className="tabular">{formatMoney(open.total_minor, open.currency)}</span></div>
                  {open.discount_minor && open.discount_note ? <p className="mt-2 text-xs text-muted-foreground">Why the discount: {open.discount_note}</p> : null}
                </div>
                <div className="space-y-1.5 rounded-xl border p-4">
                  <p className="font-medium">{open.customer_name ?? "Customer"}</p>
                  {open.customer_phone && <p><a className="text-brand-700 hover:underline dark:text-brand-300" href={`https://wa.me/${open.customer_phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">{open.customer_phone}</a></p>}
                  <p className="flex items-start gap-1.5 text-muted-foreground">{open.fulfillment === "delivery" ? <><MapPin className="mt-0.5 h-4 w-4" />{open.address}</> : <><Store className="mt-0.5 h-4 w-4" />Pickup</>}</p>
                  {open.payment_method && <p className="text-muted-foreground">Payment: {open.payment_method}</p>}
                  {open.notes && <p className="text-muted-foreground">{open.notes}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {callable(open) && <ConfirmByCallButton kind="order" id={open.id} status={data?.find((o) => o.id === open.id)?.confirm_call_status ?? open.confirm_call_status} confirmedAt={open.customer_confirmed_at} size="default" />}
                  {NEXT[open.status] && <Button onClick={() => setStatus(open, NEXT[open.status]![0])}>{NEXT[open.status]![1]}</Button>}
                  {open.status !== "cancelled" && open.status !== "completed" && <Button variant="outline" className="text-destructive" onClick={() => setStatus(open, "cancelled")}>Cancel order</Button>}
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
