// Links between a lead, the call or chat, and the booking or order that came out of it.
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, ShoppingBag, Target } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

export type ResultKind = "booking" | "order" | "lead";
const VIEW = {
  booking: { to: "/app/bookings", icon: CalendarCheck }, order: { to: "/app/orders", icon: ShoppingBag }, lead: { to: "/app/leads", icon: Target },
} as const;
export const resultPath = (kind: ResultKind, id: string) => `${VIEW[kind].to}?open=${id}`;

export function ResultLink({ kind, id, children, className }: { kind: ResultKind; id: string; children: React.ReactNode; className?: string }) {
  const Icon = VIEW[kind].icon;
  return <Link to={resultPath(kind, id)} onClick={(e) => e.stopPropagation()} className={cn("inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium hover:border-brand-500/60 hover:text-brand-700 dark:hover:text-brand-300", className)}><Icon className="h-3.5 w-3.5" />{children}</Link>;
}

/** "From a sales call", on a booking or order that a lead turned into. */
export function FromLead({ kind, id }: { kind: "booking" | "order"; id: string }) {
  const { data } = useQuery({
    queryKey: ["lead-of", kind, id],
    queryFn: async () => (await supabase.from("leads").select("id,source").eq(kind === "booking" ? "booking_id" : "order_id", id).limit(1).maybeSingle()).data as { id: string; source: string } | null,
  });
  return data ? <ResultLink kind="lead" id={data.id}>{data.source === "call" ? "From a sales call" : "From a sales chat"}</ResultLink> : null;
}

/** What came out of one call. */
export function CallResults({ engineCallId }: { engineCallId: string }) {
  const { data } = useQuery({
    queryKey: ["call-results", engineCallId],
    queryFn: async () => {
      const [b, o, l] = await Promise.all([
        supabase.from("bookings").select("id,ref,status").eq("engine_call_id", engineCallId).eq("is_test", false),
        supabase.from("orders").select("id,ref,status").eq("engine_call_id", engineCallId).eq("is_test", false),
        supabase.from("leads").select("id").eq("engine_call_id", engineCallId).eq("is_test", false),
      ]);
      type Row = { id: string; ref: string; status: string };
      const named = (word: string, r: Row) => `${word} ${r.ref}${r.status === "cancelled" ? " · cancelled" : ""}`;
      return [
        ...((o.data ?? []) as Row[]).map((r) => ({ kind: "order" as const, id: r.id, text: named("Order", r) })), ...((b.data ?? []) as Row[]).map((r) => ({ kind: "booking" as const, id: r.id, text: named("Booking", r) })),
        ...((l.data ?? []) as Array<{ id: string }>).map((r) => ({ kind: "lead" as const, id: r.id, text: "Lead" })),
      ];
    },
  });
  if (!data?.length) return null;
  return <div className="flex flex-wrap gap-2">{data.map((r) => <ResultLink key={r.id} kind={r.kind} id={r.id}>{r.text}</ResultLink>)}</div>;
}
