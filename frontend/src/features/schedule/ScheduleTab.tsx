// The Schedule tab of an agent: call a list of people at chosen hours, or one number right away. Normal outgoing calls.
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, Loader2, PlugZap } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthProvider";
import { inSetup, type AgentSummary } from "@/features/agents/useAgents";
import { isMobileLike } from "@/features/campaigns/numbers";
import { zoned } from "@/lib/tz";
import { day, schedule, useDayHours, useLiveSchedule, useSchedules, type Channel, type Person } from "./api";
import { HoursCard } from "./HoursCard";
import { missing, spread, type Hour } from "./hours";
import { PeopleCard } from "./PeopleCard";
import { QuickCall } from "./QuickCall";
import { ScheduleList } from "./ScheduleList";

const PER_HOUR = 20, MAX_PEOPLE = 500; // until the server's own limits are here (platform setting call_schedules)

/** Why this agent can't call now, and where to fix it. */
function blocker(a: AgentSummary, channel: Channel): { text: string; to?: string; button?: string } | null {
  if (inSetup(a)) return { text: "Finish the setup and go live first. Then she can make calls.", to: `/app/agents/${a.id}/setup`, button: "Continue setup" };
  if (channel === "whatsapp" && a.wa_status !== "connected") return { text: "WhatsApp is disconnected, so she can't make calls.", to: `/app/agents/${a.id}/connect`, button: "Connect" };
  if (a.status === "paused") return { text: "This agent is paused. Press Resume at the top, then she can make calls." };
  return null;
}

export function ScheduleTab({ agent, canChange }: { agent: AgentSummary; canChange: boolean }) {
  const { workspace, local } = useAuth(), home = workspace?.timezone || "UTC", qc = useQueryClient(), list = useSchedules(agent.id), top = useRef<HTMLDivElement>(null);
  const [people, setPeople] = useState<Person[]>([]), [channel, setChannel] = useState<Channel>("whatsapp"), [picked, setPicked] = useState<Hour[]>([]), [busy, setBusy] = useState(false);
  const [date, setDate] = useState(() => { const t = zoned(new Date(), home); return new Date(t.y, t.m - 1, t.d + (t.h >= 20 ? 1 : 0)); }); // the last hour starts at 8 PM
  const hours = useDayHours(agent.id, format(date, "yyyy-MM-dd"), canChange).data, tz = hours?.timezone ?? home, perHour = hours?.max_per_hour ?? PER_HOUR, max = hours?.max_people ?? MAX_PEOPLE;
  useLiveSchedule(agent.id);

  const stop = blocker(agent, channel), left = missing(picked, people.length, perHour), plan = spread(picked, people.length).filter((h) => h.calls);
  const ready = people.length > 0 && people.length <= max && !left.people && !stop;

  const changeChannel = (c: Channel) => {
    const keep = people.filter((p) => isMobileLike(p.phone, workspace?.country, c === "landline"));
    if (keep.length < people.length) toast(`${people.length - keep.length} removed. They can't be called from ${c === "landline" ? "your landline" : "WhatsApp"}.`);
    setChannel(c); setPeople(keep);
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await schedule<{ planned: number; invalid: number; skipped: number }>({ action: "plan", agent_id: agent.id, channel, people, hours: plan.map((h) => h.start) });
      toast.success(`${r.planned} ${r.planned === 1 ? "call" : "calls"} scheduled`, { description: [r.skipped && `${r.skipped} asked not to be called`, r.invalid && `${r.invalid} can't be called`].filter(Boolean).join(" · ") || undefined });
      setPeople([]); setPicked([]);
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
    for (const k of ["call-schedules", "schedule-hours"]) void qc.invalidateQueries({ queryKey: [k, agent.id] });
  };
  const again = (p: Person[], c: Channel) => { setChannel(c); setPeople(p); setPicked([]); top.current?.scrollIntoView({ behavior: "smooth" }); };

  if (!canChange) return <div className="mx-auto max-w-6xl space-y-4"><p className="text-sm text-muted-foreground">Only the owner or an admin can schedule calls.</p><ScheduleList agentId={agent.id} canChange={false} onAgain={again} /></div>;
  const days = [...new Set(plan.map((h) => day(h.start, tz)))];
  return (
    <div ref={top} className="mx-auto max-w-6xl scroll-mt-20 space-y-8">
      {stop && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning/40 bg-warning/10 px-5 py-4">
          <PlugZap className="h-5 w-5 text-warning" /><p className="min-w-0 flex-1 basis-52 text-sm font-medium">{stop.text}</p>{stop.to && <Button size="sm" asChild><Link to={stop.to}>{stop.button}</Link></Button>}
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="order-2 space-y-5 lg:order-1">
          <PeopleCard people={people} onPeople={setPeople} channel={channel} onChannel={local?.landline ? changeChannel : undefined} max={max} />
          <HoursCard agentId={agent.id} people={people.length} tz={tz} perHour={perHour} date={date} onDate={setDate} picked={picked} onPicked={setPicked} />
        </div>
        <div className="contents lg:sticky lg:top-20 lg:order-2 lg:block lg:space-y-5">
          <div className="order-1"><QuickCall agentId={agent.id} channel={channel} disabled={Boolean(stop)} /></div>
          <section className="order-3 rounded-2xl border bg-card p-5 shadow-soft">
            <h2 className="font-semibold">Your schedule</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">People</dt><dd className="tabular font-medium">{people.length}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">With a time</dt><dd className="tabular font-medium">{people.length ? `${people.length - left.people} of ${people.length}` : 0}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Day</dt><dd className="text-right font-medium">{days.length ? days.join(", ") : "Not picked"}</dd></div>
            </dl>
            <Button className="mt-4 w-full" disabled={!ready || busy} onClick={() => void save()}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CalendarCheck className="mr-1.5 h-4 w-4" />}{people.length ? `Schedule ${people.length} ${people.length === 1 ? "call" : "calls"}` : "Schedule calls"}</Button>
            <p className="mt-3 text-xs text-muted-foreground">She starts with her usual greeting, like on any other call. Only add people who are happy to get a call from you.</p>
          </section>
        </div>
      </div>
      <ScheduleList key={list.isSuccess ? "ready" : "loading"} agentId={agent.id} canChange={canChange} onAgain={again} />
    </div>
  );
}
