import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow, isToday, isTomorrow } from "date-fns";
import { CalendarClock, Loader2, PhoneCall, PhoneOff, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";
import { cn } from "@/lib/utils";

export type ScheduledCall = {
  id: string; phone_e164: string; channel: "whatsapp" | "landline"; due_at: string; time_source: "customer" | "default_night";
  requested_text: string | null; note: string | null; status: "scheduled" | "dialing" | "completed" | "failed" | "cancelled";
  attempts: number; next_attempt_at: string | null; last_error: string | null; origin_call_id: string | null; created_at: string;
  contact: { name: string | null } | null;
};

function when(iso: string) {
  const d = new Date(iso);
  return `${isToday(d) ? "Today" : isTomorrow(d) ? "Tomorrow" : format(d, "EEE d MMM")}, ${format(d, "p")}`;
}

const CALLBACK_STATUS: Record<ScheduledCall["status"], { label: string; cls: string }> = {
  scheduled: { label: "Scheduled", cls: "bg-info/10 text-info" },
  dialing: { label: "Calling now", cls: "bg-success/10 text-success" },
  completed: { label: "Called back", cls: "bg-success/10 text-success" },
  failed: { label: "Couldn't reach", cls: "bg-destructive/10 text-destructive" },
  cancelled: { label: "Cancelled", cls: "bg-muted text-muted-foreground" },
};

/** Callbacks customers asked for: upcoming ones, plus ones from the last 2 days that couldn't be completed. */
export function ScheduledCallbacks() {
  const { workspace } = useAuth();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["scheduled-calls", workspace?.id],
    enabled: Boolean(workspace?.id),
    refetchInterval: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const { data, error } = await supabase.from("scheduled_calls").select("*, contact:contacts(name)").eq("workspace_id", workspace!.id)
        .or(`status.in.(scheduled,dialing),and(status.eq.failed,updated_at.gte.${since})`).order("due_at").limit(50);
      if (error) throw error;
      return data as ScheduledCall[];
    },
  });
  useEffect(() => {
    if (!workspace?.id) return;
    const ch = supabase.channel("scheduled-calls-live").on("postgres_changes", { event: "*", schema: "public", table: "scheduled_calls", filter: `workspace_id=eq.${workspace.id}` }, () => qc.invalidateQueries({ queryKey: ["scheduled-calls"] })).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [workspace?.id, qc]);

  if (!data?.length) return null;
  const cancel = async (id: string) => {
    setBusy(id);
    const { error } = await supabase.rpc("cancel_scheduled_call", { p_id: id });
    setBusy(null);
    if (error) return toast.error(error.message.includes("not_cancellable") ? "That callback is already in progress." : "Couldn't cancel. Please try again.");
    toast.success("Callback cancelled");
    qc.invalidateQueries({ queryKey: ["scheduled-calls"] });
  };

  return (
    <div className="rounded-xl border bg-card">
      <p className="flex items-center gap-2 border-b px-4 py-3 text-sm font-medium"><CalendarClock className="h-4 w-4 text-info" />Scheduled callbacks</p>
      {data.map((s) => {
        const st = CALLBACK_STATUS[s.status];
        const retry = s.status === "scheduled" && s.next_attempt_at && s.attempts > 0;
        return (
          <div key={s.id} className="flex items-center gap-4 border-b px-4 py-3 last:border-0">
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", s.status === "failed" ? "bg-destructive/10 text-destructive" : "bg-info/10 text-info")}>
              {s.status === "failed" ? <PhoneOff className="h-4 w-4" /> : <PhoneCall className="h-4 w-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate font-medium">{s.contact?.name ?? s.phone_e164}</span>
                {s.channel === "landline" && <span className="rounded-full bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info">Landline</span>}
              </span>
              <span className="block truncate text-sm text-muted-foreground">
                {s.status === "failed" ? `${s.last_error ?? "Couldn't reach them."} We've alerted you to call them.`
                  : retry ? `Didn't answer, trying again ${formatDistanceToNow(new Date(s.next_attempt_at!), { addSuffix: true })}`
                  : s.note ?? (s.time_source === "default_night" ? "No time given, so we'll call them tonight" : s.requested_text ? `Asked: “${s.requested_text}”` : "Asked to call later")}
              </span>
            </span>
            <span className="hidden text-right text-sm sm:block">
              <span className="tabular">{when(s.due_at)}</span><br />
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", st.cls)}>{st.label}</span>
            </span>
            {s.status === "scheduled" && (
              <Button variant="ghost" size="icon" aria-label="Cancel callback" title="Cancel callback (you'll call them yourself)" disabled={busy === s.id} onClick={() => cancel(s.id)}>
                {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** In the call drawer: the callback promised on this call. */
export function CallbackForCall({ engineCallId }: { engineCallId: string }) {
  const { data } = useQuery({
    queryKey: ["scheduled-call-origin", engineCallId],
    queryFn: async () => {
      const { data } = await supabase.from("scheduled_calls").select("*, contact:contacts(name)").eq("origin_call_id", engineCallId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data as ScheduledCall | null;
    },
  });
  if (!data) return null;
  const st = CALLBACK_STATUS[data.status];
  return (
    <div className="rounded-xl border border-info/30 bg-info/5 p-4 text-sm">
      <p className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium"><CalendarClock className="h-4 w-4 text-info" />Callback {data.status === "completed" ? "made" : "scheduled"}: {when(data.due_at)}</span>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", st.cls)}>{st.label}</span>
      </p>
      <p className="mt-1 text-muted-foreground">
        {data.time_source === "default_night" ? "They didn't give a time, so we call them in the evening." : data.requested_text ? `They asked: “${data.requested_text}”.` : "At the time they asked for."}
        {data.status === "failed" && data.last_error ? ` ${data.last_error}` : ""}
      </p>
    </div>
  );
}
