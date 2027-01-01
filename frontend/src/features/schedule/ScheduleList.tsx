// What is planned and how earlier calls went.
import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ChevronDown, RotateCcw, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { cn } from "@/lib/utils";
import { day, schedule, time, useSchedules, type CallSchedule, type Channel, type Person } from "./api";
import { StatusChip } from "./status";

type Again = (people: Person[], channel: Channel) => void;

export function ScheduleList({ agentId, canChange, onAgain }: { agentId: string; canChange: boolean; onAgain: Again }) {
  const q = useSchedules(agentId), list = q.data;
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">Scheduled calls</h2>
      {q.isError && !list ? <LoadError what="the scheduled calls" onRetry={() => void q.refetch()} />
        : !list ? <Skeleton className="h-24 rounded-2xl" />
        : !list.length ? <EmptyState icon={CalendarClock} title="Nothing scheduled yet" description="The calls you schedule show up here, with who answered." className="py-10" />
        : <div className="space-y-3">{[...list].sort((a, b) => Number(b.status === "active") - Number(a.status === "active")).map((s, i) => <Item key={s.id} s={s} agentId={agentId} canChange={canChange} onAgain={onAgain} first={i === 0 && s.status === "active"} />)}</div>}
    </section>
  );
}

function Item({ s, agentId, canChange, onAgain, first }: { s: CallSchedule; agentId: string; canChange: boolean; onAgain: Again; first: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(first), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false);
  const count = (...st: string[]) => s.numbers.filter((n) => st.includes(n.status)).length;
  const total = s.numbers.length, waiting = count("waiting", "calling"), answered = count("answered"), unanswered = count("no_answer"), failed = count("failed"), tried = answered + unanswered + failed;
  const again = s.numbers.filter((n) => n.status === "no_answer" || n.status === "failed"), a = s.numbers[0], z = s.numbers.at(-1);
  const change = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { await schedule({ agent_id: agentId, ...body }); toast.success(done); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
    for (const k of ["call-schedules", "schedule-hours"]) void qc.invalidateQueries({ queryKey: [k, agentId] });
  };
  if (!a || !z) return null;
  const sameDay = day(a.due_at, s.timezone) === day(z.due_at, s.timezone);
  const from = `${day(a.due_at, s.timezone)}, ${time(a.due_at, s.timezone)}`, to = total > 1 ? ` – ${sameDay ? "" : `${day(z.due_at, s.timezone)}, `}${time(z.due_at, s.timezone)}` : "";
  const line = [s.status === "cancelled" ? "Cancelled" : waiting ? `${waiting} to go` : "Finished", answered && `${answered} answered`, unanswered && `${unanswered} didn't answer`, failed && `${failed} not called`].filter(Boolean).join(" · ");
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:px-5">
        <button className="flex min-w-0 flex-1 basis-60 items-center gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
          <span className="min-w-0"><span className="block font-medium">{total} {total === 1 ? "call" : "calls"} · {from}{to}</span><span className="block text-sm text-muted-foreground">{line}{s.channel === "landline" && " · Landline"}</span></span>
        </button>
        {canChange && again.length > 0 && !waiting && <Button size="sm" variant="outline" onClick={() => onAgain(again.map((n) => ({ phone: n.phone_e164, name: n.name })), s.channel)}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />Call {again.length} again</Button>}
        {canChange && s.status === "active" && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setAsking(true)}>Cancel calls</Button>}
      </div>
      {s.status === "active" && <div className="h-1 bg-muted" role="progressbar" aria-label="Calls made" aria-valuemin={0} aria-valuemax={total} aria-valuenow={tried}><div className="h-full bg-brand-500 transition-all" style={{ width: `${(100 * tried) / total}%` }} /></div>}
      {open && (
        <ul className="max-h-96 overflow-y-auto border-t">
          {s.numbers.map((n) => (
            <li key={n.id} className="flex items-center gap-3 border-b px-4 py-2.5 text-sm last:border-0 sm:px-5">
              <span className="tabular w-20 shrink-0 text-muted-foreground">{!sameDay && <span className="block text-xs">{day(n.due_at, s.timezone)}</span>}{time(n.due_at, s.timezone)}</span>
              <span className="min-w-0 flex-1">
                {n.call_id ? <Link to={`/app/calls?open=${n.call_id}`} className="block truncate font-medium hover:underline">{n.name ?? n.phone_e164}</Link> : <span className="block truncate font-medium">{n.name ?? n.phone_e164}</span>}
                <span className="block text-xs text-muted-foreground">{[n.name && n.phone_e164, n.note].filter(Boolean).join(" · ")}</span>
              </span>
              <StatusChip status={n.status} />
              {canChange && n.status === "waiting" && <button aria-label={`Don't call ${n.name ?? n.phone_e164}`} title="Don't call" disabled={busy} className="rounded p-1 text-muted-foreground hover:text-destructive" onClick={() => void change({ action: "remove", number_id: n.id }, "Call removed")}><X className="h-4 w-4" /></button>}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Cancel these calls?</AlertDialogTitle><AlertDialogDescription>{count("waiting")} {count("waiting") === 1 ? "person" : "people"} won't be called. Calls already made stay in the list.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep them</AlertDialogCancel><AlertDialogAction onClick={() => void change({ action: "cancel", schedule_id: s.id }, "Calls cancelled")}>Cancel calls</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
