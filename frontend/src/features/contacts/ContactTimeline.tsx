// Everything with one customer, newest first: calls, leads, orders and bookings, each with the agent that handled it.
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarCheck, MessageCircle, Phone, ShoppingBag, Target, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/EmptyState";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/lib/supabase";
import { formatMoney } from "@/lib/format";
import { useAgents } from "@/features/agents/useAgents";
import { resultPath } from "@/features/results/links";

type Entry = { id: string; at: string; icon: LucideIcon; title: string; text: string | null; agent: string; to: string };
type Base = { id: string; agent_id: string; created_at: string };

export function ContactTimeline({ contact, chatId, onClose }: { contact: { id: string; name: string; phone: string | null } | null; chatId: string | null; onClose: () => void }) {
  const { data: agents } = useAgents();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["contact-timeline", contact?.id], enabled: Boolean(contact),
    queryFn: async (): Promise<Entry[]> => {
      const of = (table: string, cols: string) => supabase.from(table).select(cols).eq("contact_id", contact!.id).order("created_at", { ascending: false }).limit(50);
      const all = await Promise.all([
        of("calls", "id,agent_id,created_at,started_at,direction,outcome,summary"), of("leads", "id,agent_id,created_at,intent,status,summary").eq("is_test", false),
        of("orders", "id,agent_id,created_at,ref,status,total_minor,currency").eq("is_test", false), of("bookings", "id,agent_id,created_at,ref,status,service_name,starts_at").eq("is_test", false),
      ]);
      const failed = all.find((r) => r.error);
      if (failed) throw failed.error;
      const [calls, leads, orders, bookings] = all.map((r) => (r.data ?? []) as unknown[]);
      const words = (s: string) => s.replace(/_/g, " ");
      return [
        ...(calls as Array<Base & { started_at: string | null; direction: string; outcome: string; summary: string | null }>).map((c) => ({ id: c.id, at: c.started_at ?? c.created_at, icon: Phone, title: c.outcome === "missed" ? "Missed call" : c.direction === "inbound" ? "Called you" : "Your agent called", text: c.summary, agent: c.agent_id, to: `/app/calls?open=${c.id}` })),
        ...(leads as Array<Base & { intent: string; status: string; summary: string | null }>).map((l) => ({ id: l.id, at: l.created_at, icon: Target, title: `Lead · ${words(l.status)}`, text: l.summary ?? words(l.intent), agent: l.agent_id, to: resultPath("lead", l.id) })),
        ...(orders as Array<Base & { ref: string; status: string; total_minor: number; currency: string }>).map((o) => ({ id: o.id, at: o.created_at, icon: ShoppingBag, title: `Order ${o.ref} · ${words(o.status)}`, text: formatMoney(o.total_minor, o.currency), agent: o.agent_id, to: resultPath("order", o.id) })),
        ...(bookings as Array<Base & { ref: string; status: string; service_name: string | null; starts_at: string }>).map((b) => ({ id: b.id, at: b.created_at, icon: CalendarCheck, title: `Booking ${b.ref} · ${words(b.status)}`, text: `${b.service_name ?? "Appointment"} on ${format(new Date(b.starts_at), "PPp")}`, agent: b.agent_id, to: resultPath("booking", b.id) })),
      ].sort((x, y) => y.at.localeCompare(x.at));
    },
  });
  const agentName = (id: string) => agents?.find((a) => a.id === id)?.name;
  return (
    <Sheet open={Boolean(contact)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {contact && (
          <>
            <SheetHeader><SheetTitle>{contact.name}</SheetTitle>{contact.phone && contact.phone !== contact.name && <p className="text-sm text-muted-foreground">{contact.phone}</p>}</SheetHeader>
            {chatId && <Button asChild size="sm" variant="outline" className="mt-4"><Link to={`/app/inbox?c=${chatId}`}><MessageCircle className="mr-1.5 h-4 w-4" />Open chat</Link></Button>}
            <div className="mt-6">
              {isLoading ? <Skeleton className="h-48 rounded-xl" /> : isError ? <p className="text-sm text-muted-foreground">Couldn't load this. Close it and try again.</p> : !data?.length ? <EmptyState icon={Phone} title="Nothing yet" description="Calls, leads, orders and bookings with this customer appear here." /> : (
                <ol className="space-y-1 border-l">
                  {data.map((e) => (
                    <li key={e.id} className="relative pl-6">
                      <span className="absolute -left-3.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border bg-background"><e.icon className="h-3.5 w-3.5 text-muted-foreground" /></span>
                      <Link to={e.to} className="block rounded-lg px-2 py-2 hover:bg-muted/60">
                        <span className="block text-sm font-medium first-letter:uppercase">{e.title}</span>
                        {e.text && <span className="line-clamp-2 block text-sm text-muted-foreground first-letter:uppercase">{e.text}</span>}
                        <span className="block text-xs text-muted-foreground">{format(new Date(e.at), "PPp")}{(agents?.length ?? 0) > 1 && agentName(e.agent) ? ` · ${agentName(e.agent)}` : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
