// Step 2: when. A day and as many hours as the list needs (20 calls an hour).
import { useEffect } from "react";
import { format } from "date-fns";
import { Check, X } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadError } from "@/components/common/LoadError";
import { dayKey, zoned } from "@/lib/tz";
import { cn } from "@/lib/utils";
import { day, hourRange, time, useDayHours, zoneName } from "./api";
import { missing, refreshed, spread, type Hour } from "./hours";
import { StepTitle } from "./PeopleCard";

const MAX_DAYS = 59;
const asDate = (z: { y: number; m: number; d: number }, plus = 0) => new Date(z.y, z.m - 1, z.d + plus);

type Props = { agentId: string; people: number; tz: string; perHour: number; date: Date; onDate: (d: Date) => void; picked: Hour[]; onPicked: (h: Hour[]) => void };

export function HoursCard({ agentId, people, tz: fallback, perHour, date, onDate, picked, onPicked }: Props) {
  const q = useDayHours(agentId, format(date, "yyyy-MM-dd")), hours = q.data?.hours, tz = q.data?.timezone ?? fallback;
  const today = zoned(new Date(), tz), left = missing(picked, people, perHour), enough = people > 0 && !left.people, plan = spread(picked, people);

  // Places can be taken by other calls meanwhile.
  useEffect(() => {
    if (!hours) return;
    const next = refreshed(picked, hours);
    if (next.length !== picked.length || next.some((h, i) => h.free !== picked[i]!.free)) onPicked(next);
  }, [hours]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (h: Hour) => onPicked(picked.some((p) => p.start === h.start) ? picked.filter((p) => p.start !== h.start) : [...picked, { start: h.start, free: h.free }]);
  const ask = !people ? "Add people first. Then pick the hours to call them." : enough ? "Everyone has a time." : `Pick ${left.hours}${picked.length ? " more" : ""} ${left.hours === 1 ? "hour" : "hours"}${picked.length ? `. ${left.people} ${left.people === 1 ? "person has" : "people have"} no time yet.` : ` for ${people} ${people === 1 ? "person" : "people"}.`}`;
  const days = picked.map((h) => asDate(zoned(new Date(h.start), tz)));

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-soft">
      <StepTitle n={2} title="When should she call?" done={enough} />
      <p className="mt-2 text-sm" aria-live="polite"><span className={cn("font-medium", people > 0 && !enough && "text-brand-700 dark:text-brand-300")}>{ask}</span> <span className="text-muted-foreground">She makes up to {perHour} calls an hour.</span></p>
      <div className="mt-4 grid gap-5 md:grid-cols-[auto_1fr]">
        <Calendar mode="single" required showOutsideDays={false} selected={date} onSelect={(d) => d && onDate(d)} disabled={[{ before: asDate(today) }, { after: asDate(today, MAX_DAYS) }]} fromMonth={asDate(today)} toMonth={asDate(today, MAX_DAYS)}
          modifiers={{ picked: days }} modifiersClassNames={{ picked: "font-semibold ring-1 ring-inset ring-brand-500 rounded-md" }} className="mx-auto h-fit rounded-xl border" />
        <div className="min-w-0">
          <p className="mb-2 text-sm font-medium">{format(date, "EEEE, d MMMM")} <span className="font-normal text-muted-foreground">· {zoneName(tz)}</span></p>
          {q.isError && !hours ? <LoadError what="the free hours" onRetry={() => void q.refetch()} className="py-8" />
            : !hours ? <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
            : hours.every((h) => h.past) ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No hours left on this day. Pick another day.</p>
            : (
              <div className="grid grid-cols-2 gap-2 xl:grid-cols-3" role="group" aria-label="Hours">
                {hours.filter((h) => !h.past).map((h) => {
                  const on = picked.some((p) => p.start === h.start), off = !on && (!h.free || !people || enough);
                  return (
                    <button key={h.start} type="button" aria-pressed={on} disabled={off} onClick={() => toggle(h)}
                      className={cn("flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45", on ? "border-brand-500 bg-accent" : "enabled:hover:border-brand-500/60")}>
                      <span><span className="tabular block whitespace-nowrap text-sm font-medium">{time(h.start, tz)}</span><span className="block text-xs text-muted-foreground">{h.free ? `${h.free} free` : "Full"}</span></span>
                      {on && <Check className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" />}
                    </button>
                  );
                })}
              </div>
            )}
        </div>
      </div>
      {plan.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-2 border-t pt-4" aria-label="Hours you picked">
          {plan.map((h) => (
            <li key={h.start} className="flex items-center gap-1.5 rounded-full border bg-background py-1 pl-3 pr-1.5 text-sm">
              <span>{day(h.start, tz)}, {hourRange(h.start, tz)}</span><span className="text-muted-foreground">· {h.calls ? `${h.calls} ${h.calls === 1 ? "call" : "calls"}` : "not needed"}</span>
              <button aria-label={`Remove ${day(h.start, tz)}, ${hourRange(h.start, tz)}`} className="rounded-full p-1 text-muted-foreground hover:text-destructive" onClick={() => toggle(h)}><X className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
