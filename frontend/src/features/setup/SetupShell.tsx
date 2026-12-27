// The first-time path: 5 steps. Every step can always be opened; only Go live checks that she is ready.
import { useEffect, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Check, ChevronLeft } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { callFunction, supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { refreshAgent, useAgentSetup } from "@/features/agents/useAgentSetup";
import { useAgents } from "@/features/agents/useAgents";
import { useChannelConfigs } from "./hooks";

export const SETUP_STEPS = [
  { key: "skills", label: "Skills" }, { key: "teach", label: "Teach" }, { key: "voice", label: "Voice" }, { key: "test", label: "Test" }, { key: "live", label: "Go live" },
] as const;
export type StepKey = (typeof SETUP_STEPS)[number]["key"];
export type StepState = "done" | "attention" | "open";
const LAST = (id: string) => `bs.setup.step.${id}`;
export const setupPath = (id: string, step: StepKey) => `/app/agents/${id}/setup/${step}`;
export const nextStep = (step: StepKey): StepKey | null => SETUP_STEPS[SETUP_STEPS.findIndex((s) => s.key === step) + 1]?.key ?? null;

/** ✓ done, ! something needed is missing, or just its number. */
export function useSetupSteps(agentId: string) {
  const { data: s } = useAgentSetup(agentId), { data: cfg } = useChannelConfigs(agentId), { data: agents } = useAgents();
  const { data: tested } = useQuery({
    queryKey: ["tested", agentId], enabled: Boolean(agentId),
    queryFn: async () => Boolean((await supabase.from("conversations").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("is_test", true)).count),
  });
  const agent = agents?.find((a) => a.id === agentId);
  const visited = (step: StepKey) => SETUP_STEPS.findIndex((x) => x.key === step) <= SETUP_STEPS.findIndex((x) => x.key === (localStorage.getItem(LAST(agentId)) ?? "skills"));
  const state: Record<StepKey, StepState> = {
    skills: "done",
    teach: !s ? "open" : !s.setup.missing.length ? "done" : visited("teach") ? "attention" : "open",
    voice: cfg?.calling?.voice_name ? "done" : "open",
    test: tested ? "done" : "open",
    live: agent?.status === "live" ? "done" : "open",
  };
  return state;
}

/** Where "Continue setup" goes: the step that was open last, or the first one that isn't done. */
export function ContinueSetup({ agentId }: { agentId: string }) {
  const navigate = useNavigate(), state = useSetupSteps(agentId), { isSuccess } = useAgentSetup(agentId);
  useEffect(() => {
    const last = localStorage.getItem(LAST(agentId)) as StepKey | null;
    if (last && SETUP_STEPS.some((s) => s.key === last)) navigate(setupPath(agentId, last), { replace: true });
    else if (isSuccess) navigate(setupPath(agentId, SETUP_STEPS.find((s) => state[s.key] !== "done")?.key ?? "live"), { replace: true });
  }, [agentId, isSuccess, navigate, state]);
  return null;
}

export function SetupStepper({ agentId, current }: { agentId: string | null; current: StepKey }) {
  const state = useSetupSteps(agentId ?? "");
  return (
    <ol className="flex items-center gap-0.5 sm:gap-1" aria-label="Setup steps">
      {SETUP_STEPS.map((s, i) => {
        const now = s.key === current, st: StepState = agentId ? state[s.key] : "open";
        const inner = <>
          <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] tabular", now ? "bg-primary-foreground/20" : st === "done" ? "bg-brand-500/15 text-brand-700 dark:text-brand-300" : st === "attention" ? "bg-warning/15 text-warning" : "bg-muted")}>
            {st === "done" && !now ? <Check className="h-3 w-3" aria-label="Done" /> : st === "attention" && !now ? <AlertCircle className="h-3 w-3" aria-label="Something is missing" /> : i + 1}
          </span>
          <span className={cn("hidden md:inline", now && "inline")}>{s.label}</span>
        </>;
        const cls = cn("flex items-center gap-1.5 rounded-full px-1.5 py-1 text-xs font-medium transition-colors sm:px-2.5", now ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground");
        return (
          <li key={s.key} className="flex items-center gap-0.5 sm:gap-1">
            {agentId ? <Link to={setupPath(agentId, s.key)} className={cls} aria-current={now ? "step" : undefined} aria-label={s.label}>{inner}</Link> : <span className={cn(cls, !now && "opacity-60 hover:bg-transparent")}>{inner}</span>}
            {i < SETUP_STEPS.length - 1 && <span className="h-px w-2 bg-border sm:w-4" />}
          </li>
        );
      })}
    </ol>
  );
}

/** "I'll do this later": she stays as she is and the owner goes to the dashboard. */
export function useLater(agentId: string | null) {
  const navigate = useNavigate(), qc = useQueryClient();
  return () => {
    navigate(agentId ? `/app/agents/${agentId}` : "/app");
    if (agentId) void callFunction("agent-control", { agent_id: agentId, action: "finish_setup" }).then(() => refreshAgent(qc, agentId)).catch(() => undefined);
  };
}

/** The frame of every step. `main` is the one main button. `wide`: the step fills the screen (chat and cards). */
export function SetupShell({ agentId, step, title, description, children, main, note, wide, done }: {
  agentId: string | null; step: StepKey; title?: string; description?: string; children: ReactNode; main?: ReactNode; note?: ReactNode; wide?: boolean; /** Nothing left to do here. */ done?: boolean;
}) {
  const later = useLater(agentId), i = SETUP_STEPS.findIndex((s) => s.key === step), prev = SETUP_STEPS[i - 1];
  useEffect(() => { if (agentId) localStorage.setItem(LAST(agentId), step); }, [agentId, step]);
  return (
    <div className={cn("flex flex-col", wide ? "-mb-8 h-[calc(100dvh-8rem)] sm:h-[calc(100dvh-4rem)]" : "-mb-8 min-h-[calc(100dvh-8rem)] sm:min-h-[calc(100dvh-4rem)]")}>
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:gap-3 sm:px-6">
        <Button variant="ghost" size="icon" asChild><Link to={prev && agentId ? setupPath(agentId, prev.key) : "/app"} aria-label="Back"><ChevronLeft className="h-5 w-5" /></Link></Button>
        <p className="hidden text-sm text-muted-foreground lg:block">Step {i + 1} of {SETUP_STEPS.length}</p>
        <div className="mx-auto lg:ml-auto lg:mr-0"><SetupStepper agentId={agentId} current={step} /></div>
      </div>
      {wide ? <div className="min-h-0 flex-1">{children}</div> : (
        <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
          {title && <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>}
          {description && <p className="mt-2 text-muted-foreground">{description}</p>}
          <div className="mt-8">{children}</div>
        </div>
      )}
      {!(done && !main) && <div className="sticky bottom-16 z-10 shrink-0 border-t bg-background/95 backdrop-blur sm:bottom-0">
        <div className={cn("mx-auto flex items-center gap-2 px-4 py-3 sm:px-6", !wide && "max-w-4xl")}>
          {!done && <Button variant="ghost" className="text-muted-foreground" onClick={later}>I'll do this later</Button>}
          <div className="ml-auto flex items-center gap-3">{note && <span className="hidden text-sm text-muted-foreground sm:inline">{note}</span>}{main}</div>
        </div>
      </div>}
    </div>
  );
}
