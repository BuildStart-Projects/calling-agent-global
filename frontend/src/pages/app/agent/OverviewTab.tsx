// One thing to do next, and the checklist per skill.
import { Link } from "react-router-dom";
import { ArrowRight, BellRing, Building2, CheckCircle2, Circle, Loader2, MessageCircle, MessageCircleOff, MessageSquareText, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { inSetup, type AgentSummary } from "@/features/agents/useAgents";
import { useAgentControl } from "@/features/agents/useAgentControl";
import { minutesFor, type AgentSetup, type SetupGroup } from "@/features/agents/useAgentSetup";
import type { CardId, OpenCard } from "@/features/knowledge/cards";
import type { Knowledge } from "@/features/knowledge/useAgentKnowledge";
import { SKILLS, helpersFor, skillMeta } from "@/features/skills/meta";
import { ReadinessRing } from "@/features/blueprint/fields";

type Props = { agent: AgentSummary; data: AgentSetup | undefined; k: Knowledge | undefined; canChange: boolean; onCard: (o: OpenCard) => void; onAdd: (skill: string) => void; onTest: () => void };
type Next = { text: string; time?: string; button: string; run?: () => void; to?: string };

export function nextThing({ agent: a, data, k, canChange, onCard, onAdd }: Omit<Props, "onTest">): Next | null {
  if (!data) return null;
  const card = (card: string, group: string) => onCard({ card: card as CardId, skill: skillGroup(group) });
  const [first] = data.setup.missing;
  if (first) return { text: `add ${first.label}`, time: minutesFor(1), button: "Do it", run: () => card(first.card, first.group) };
  const ready = data.skills.find((s) => s.state === "setting_up");
  if (ready && !inSetup(a) && canChange) return { text: `turn on ${ready.name}`, time: "a few seconds", button: "Turn on", run: () => onAdd(ready.key) };
  if (a.wa_status !== "connected") return { text: a.wa_status === "logged_out" ? "connect WhatsApp again" : "connect your WhatsApp number", time: "about 1 min", button: "Connect", to: inSetup(a) ? `/app/agents/${a.id}/setup/live` : `/app/agents/${a.id}/connect` };
  if (inSetup(a)) return { text: "go live", button: "Go live", to: `/app/agents/${a.id}/setup/live` };
  const pb = k?.blueprint.sales_playbook;
  if (pb && pb.meta?.status !== "approved" && !k?.blueprint.sales_playbook_file && data.skills.some((s) => s.key === "sales" && s.state === "on")) return { text: "check the sales playbook we wrote for you", time: "about 3 min", button: "Check it", run: () => onCard({ card: "playbook", skill: "sales" }) };
  for (const g of data.setup.groups) { const i = g.items.find((x) => !x.done); if (i) return { text: `add ${i.label}`, time: minutesFor(1), button: "Do it", run: () => card(i.card, g.key) }; }
  return null;
}
const skillGroup = (key: string) => (SKILLS.some((s) => s.key === key) ? key : null);

export function OverviewTab(p: Props) {
  const { agent, data, canChange, onCard, onAdd, onTest } = p;
  if (!data) return <div className="space-y-4"><Skeleton className="h-20 rounded-2xl" /><Skeleton className="h-60 rounded-2xl" /></div>;
  const next = nextThing(p), main = data.skills.find((s) => s.role === "main")?.key ?? "";
  const offered = helpersFor(main).filter((h) => !data.skills.some((s) => s.key === h.key && s.state !== "off"));
  return (
    <div className="space-y-6">
      {next && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-500/40 bg-accent/50 px-5 py-4">
          <Sparkles className="h-5 w-5 text-brand-600 dark:text-brand-300" />
          <p className="min-w-0 flex-1 text-sm"><span className="font-semibold">Next: {next.text}</span>{next.time && <span className="text-muted-foreground"> · {next.time}</span>}</p>
          {next.to ? <Button asChild><Link to={next.to}>{next.button}<ArrowRight className="ml-1 h-4 w-4" /></Link></Button> : <Button onClick={next.run}>{next.button}<ArrowRight className="ml-1 h-4 w-4" /></Button>}
        </div>
      )}
      <MessagesSwitch agent={agent} canChange={canChange} />
      <div className="grid gap-4 lg:grid-cols-2">
        {data.setup.groups.map((g) => <GroupCard key={g.key} g={g} agentId={agent.id} onCard={onCard} onAdd={canChange ? onAdd : undefined} />)}
        {canChange && offered.map((s) => (
          <button key={s.key} onClick={() => onAdd(s.key)} className="flex items-center gap-3 rounded-2xl border border-dashed p-5 text-left transition-colors hover:border-brand-500/60 hover:bg-accent/30">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-muted-foreground"><s.icon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium">{s.name}</span><span className="block text-sm text-muted-foreground">Let her {s.helper!.title.charAt(0).toLowerCase()}{s.helper!.title.slice(1)}</span></span>
            <span className="text-sm font-medium text-brand-700 dark:text-brand-300">Add</span>
          </button>
        ))}
      </div>
      <button onClick={onTest} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><MessageSquareText className="h-4 w-4" />Try her in a test chat</button>
    </div>
  );
}

/** Off: she only takes and makes calls. */
function MessagesSwitch({ agent, canChange }: { agent: AgentSummary; canChange: boolean }) {
  const { busy, control } = useAgentControl(), on = agent.messaging_enabled;
  return (
    <section className="flex items-center gap-4 rounded-2xl border bg-card p-5 shadow-soft">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", on ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground")}>{on ? <MessageCircle className="h-5 w-5" /> : <MessageCircleOff className="h-5 w-5" />}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold" id="messages-label">WhatsApp messages</p>
        <p className="text-sm text-muted-foreground">{on ? "She replies to messages and writes after a missed call." : "Off. She sends no WhatsApp messages. Calls work as usual, and you can still write to customers from the Inbox."}</p>
      </div>
      {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      <Switch checked={on} disabled={!canChange || busy !== null} aria-labelledby="messages-label" onCheckedChange={(v) => void control(agent, v ? "messages_on" : "messages_off")} />
    </section>
  );
}

function GroupCard({ g, agentId, onCard, onAdd }: { g: SetupGroup; agentId: string; onCard: (o: OpenCard) => void; onAdd?: (s: string) => void }) {
  const Icon = g.role ? skillMeta(g.key).icon : g.key === "handoff" ? BellRing : Building2;
  const done = g.items.filter((i) => i.done).length, missing = g.items.filter((i) => i.required && !i.done).length;
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><p className="font-semibold">{g.name}</p><p className="text-xs text-muted-foreground">{g.role ? `${g.role === "main" ? "Main skill" : "Helper"} · ${g.state === "on" ? "On" : "Setting up"}` : g.key === "handoff" ? "When a customer wants a person" : "Used by every skill"}</p></div>
        <ReadinessRing size={40} score={g.items.length ? Math.round((100 * done) / g.items.length) : 100} />
      </div>
      <ul className="mt-4 space-y-1">
        {g.items.map((i) => (
          <li key={i.key}>
            <button onClick={() => onCard({ card: i.card as CardId, skill: skillGroup(g.key) })} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/60">
              {i.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-500" /> : <Circle className={cn("h-4 w-4 shrink-0", i.required ? "text-warning" : "text-muted-foreground")} />}
              <span className={cn("min-w-0 flex-1 first-letter:uppercase", i.done && "text-muted-foreground")}>{i.label}</span>
              {!i.done && <span className={cn("rounded-full px-2 py-0.5 text-[11px]", i.required ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground")}>{i.required ? "Required" : "Recommended"}</span>}
            </button>
          </li>
        ))}
      </ul>
      {g.role && (
        <div className="mt-3 flex items-center gap-2 border-t pt-3">
          {g.state === "setting_up" && onAdd ? <Button size="sm" onClick={() => onAdd(g.key)}>{missing ? "Finish setup" : `Turn on ${g.name}`}</Button> : <Button size="sm" variant="outline" asChild><Link to={`/app/agents/${agentId}/skills?sel=${g.key}`}>Open</Link></Button>}
          <Link to={`${skillMeta(g.key).results.to}?agent=${agentId}`} className="ml-auto text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">{skillMeta(g.key).results.label} →</Link>
        </div>
      )}
    </section>
  );
}
