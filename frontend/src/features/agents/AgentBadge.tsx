// The colour and initial of an agent, and where they are shown: the choice in the left menu, the lists and the calendar.
import { Check, ChevronsUpDown, Users, X } from "lucide-react";
import { useLocation } from "react-router-dom";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { isFilteredPage, useAgentFilter } from "./agent-filter";
import { skillNames, type AgentSummary } from "./useAgents";

/** agents.color is a place in this list (8 colours, set by the database). White text is readable on all of them. */
const COLORS = [
  { solid: "bg-emerald-700 border-emerald-800", soft: "bg-emerald-600/10 border-emerald-600" }, { solid: "bg-blue-600 border-blue-700", soft: "bg-blue-600/10 border-blue-600" },
  { solid: "bg-orange-700 border-orange-800", soft: "bg-orange-600/10 border-orange-600" }, { solid: "bg-violet-600 border-violet-700", soft: "bg-violet-600/10 border-violet-600" },
  { solid: "bg-pink-600 border-pink-700", soft: "bg-pink-600/10 border-pink-600" }, { solid: "bg-cyan-700 border-cyan-800", soft: "bg-cyan-600/10 border-cyan-600" },
  { solid: "bg-stone-600 border-stone-700", soft: "bg-stone-500/10 border-stone-500" }, { solid: "bg-lime-700 border-lime-800", soft: "bg-lime-600/10 border-lime-600" },
];
type Colored = Pick<AgentSummary, "name" | "color">;
export const agentColor = (a: Pick<AgentSummary, "color"> | undefined) => COLORS[(a?.color ?? 0) % COLORS.length]!;
export const agentInitial = (name: string) => ([...name.trim()].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "A").toUpperCase();

export function AgentDot({ agent, className }: { agent: Colored; className?: string }) {
  return <span aria-hidden className={cn("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white", agentColor(agent).solid, className)}>{agentInitial(agent.name)}</span>;
}

/** Colour and name, for a row in a list. */
export function AgentTag({ agent, className }: { agent: Colored | undefined; className?: string }) {
  if (!agent) return null;
  return <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground", className)}><AgentDot agent={agent} className="h-4 w-4 text-[9px]" /><span className="truncate">{agent.name}</span></span>;
}

/** "● Colombo branch ✕" at the top of a filtered list. */
export function AgentFilterChip({ className }: { className?: string }) {
  const { agent, choose } = useAgentFilter();
  if (!agent) return null;
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card py-1 pl-1.5 pr-1 text-sm", className)}>
      <AgentDot agent={agent} /><span className="truncate">{agent.name}</span>
      <button type="button" onClick={() => choose(null)} aria-label="Show all agents" title="Show all agents" className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
    </span>
  );
}

/** At the top of the Business section of the menu. Nothing with one agent. `label`: classes for the name (hidden on the narrow menu). */
export function AgentSelector({ label, showLabel, onPicked }: { label?: string; showLabel: boolean; onPicked?: () => void }) {
  const { agent, agents, several, choose } = useAgentFilter(), { pathname } = useLocation();
  if (!several) return null;
  const pick = (id: string | null) => { choose(id); if (isFilteredPage(pathname)) onPicked?.(); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Show: ${agent?.name ?? "All agents"}`} title={agent?.name ?? "All agents"} className="mb-1 flex h-10 w-full items-center gap-2.5 rounded-lg border bg-background px-2.5 text-sm font-medium outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring">
          {agent ? <AgentDot agent={agent} /> : <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted"><Users className="h-3 w-3" /></span>}
          {showLabel && <><span className={cn("min-w-0 flex-1 truncate text-left", label)}>{agent?.name ?? "All agents"}</span><ChevronsUpDown className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground", label)} /></>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
        <DropdownMenuItem onSelect={() => pick(null)} className="gap-2.5 py-2"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted"><Users className="h-3 w-3" /></span><span className="flex-1">All agents</span>{!agent && <Check className="h-4 w-4" />}</DropdownMenuItem>
        <DropdownMenuSeparator />
        {agents.map((a) => (
          <DropdownMenuItem key={a.id} onSelect={() => pick(a.id)} className="gap-2.5 py-2"><AgentDot agent={a} />
            <span className="min-w-0 flex-1"><span className="block truncate">{a.name}</span><span className="block truncate text-xs text-muted-foreground">{skillNames(a)}</span></span>{agent?.id === a.id && <Check className="h-4 w-4 shrink-0" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
