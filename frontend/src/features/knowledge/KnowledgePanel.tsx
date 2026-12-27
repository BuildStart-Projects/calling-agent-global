// "What she knows": the cards in groups, with what is done and what is missing. Every card opens a form.
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, ChevronDown, Pencil, Plus } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useAgentSetup, type Setup } from "@/features/agents/useAgentSetup";
import { ReadinessRing, useFlash } from "@/features/blueprint/fields";
import { cardGroups, cardOfPath, type CardGroup, type CardView, type OpenCard } from "./cards";
import type { Knowledge } from "./useAgentKnowledge";

export function GroupState({ g }: { g: CardGroup }) {
  if (g.missing) return <span className="inline-flex items-center gap-1 text-xs font-medium text-warning"><AlertCircle className="h-3.5 w-3.5" />{g.missing} missing</span>;
  if (g.key === "whatsapp") return <span className="inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="h-3.5 w-3.5" />On</span>;
  if (g.optional && !g.cards.some((c) => c.summary)) return <span className="text-xs text-muted-foreground">Optional</span>;
  return <span className="inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="h-3.5 w-3.5" />{g.settingUp ? "Ready to turn on" : "Done"}</span>;
}

export function CardRow({ c, flash, onOpen, boxed }: { c: CardView; flash?: number; onOpen: (o: OpenCard) => void; boxed?: boolean }) {
  const on = useFlash(flash), row = useRef<HTMLButtonElement>(null);
  // What just changed comes into view, after its group has opened.
  useEffect(() => { if (!on) return; const t = window.setTimeout(() => row.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 250); return () => window.clearTimeout(t); }, [on]);
  return (
    <button ref={row} type="button" onClick={() => onOpen(c.open)} className={cn("group flex w-full items-start gap-3 text-left transition-colors hover:bg-muted/50", boxed ? "h-full rounded-xl border bg-card p-4 shadow-soft hover:border-brand-500/50" : "rounded-lg px-3 py-2.5", on && "animate-fill-glow", c.missing && boxed && "border-warning/50")}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{c.title}{c.rows && !boxed && <span className="ml-1.5 font-normal text-muted-foreground">{c.rows.list.length + c.rows.more}</span>}</span>
        {c.rows && !boxed ? (
          <span className="mt-1 block space-y-1 text-xs text-muted-foreground">
            {c.rows.list.map((r) => <span key={r.id} className="flex gap-3"><span className="min-w-0 flex-1 truncate">{r.name}</span>{r.value ? <span className="shrink-0 tabular-nums text-foreground">{r.value}</span> : c.open.card === "items" && <span className="shrink-0">no price</span>}</span>)}
            {c.rows.more > 0 && <span className="block">and {c.rows.more} more</span>}
            {c.missing && <span className="block text-warning">Not complete yet</span>}
          </span>
        ) : <span className={cn("mt-0.5 line-clamp-2 block text-xs", c.missing ? "text-warning" : "text-muted-foreground")}>{c.summary ? `${c.summary}${c.missing ? " · not complete yet" : ""}` : c.missing ? "Needed before this works" : "Not set yet"}</span>}
      </span>
      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-700 dark:text-brand-300">
        {c.summary ? <Pencil className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-brand-600" aria-label="Edit" /> : <><Plus className="h-3.5 w-3.5" />Add</>}
      </span>
    </button>
  );
}

export function KnowledgePanel({ k, patched, setup: live, onOpen }: { k: Knowledge | undefined; patched: Record<string, number>; setup?: Setup | null; onOpen: (o: OpenCard) => void }) {
  const { data } = useAgentSetup(k?.agent.id);
  const setup = live ?? data?.setup;
  const groups = useMemo(() => (k && data ? cardGroups(k, data.skills, setup) : []), [k, data, setup]);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const flash = useMemo(() => { const f: Record<string, number> = {}; for (const [p, t] of Object.entries(patched)) { const c = cardOfPath(p); f[c] = Math.max(f[c] ?? 0, t); } return f; }, [patched]);
  // A group opens by itself when something in it just changed.
  const seen = useRef(0);
  useEffect(() => {
    const [card, at] = Object.entries(flash).sort((a, b) => b[1] - a[1])[0] ?? [];
    if (!card || !at || at <= seen.current) return;
    seen.current = at;
    const g = groups.find((x) => x.cards.some((c) => c.open.card === card));
    if (g) setToggled((t) => ({ ...t, [g.key]: true }));
  }, [flash, groups]);

  if (!k || !data || !setup) return <div className="space-y-3 p-5"><Skeleton className="h-12" /><Skeleton className="h-40" /><Skeleton className="h-28" /></div>;
  const firstOpen = groups.find((g) => g.missing)?.key ?? groups[0]?.key;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b px-5 py-3">
        <ReadinessRing score={setup.score} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">What she knows</p>
          <p className="truncate text-xs text-muted-foreground">{setup.missing.length ? `Still needed: ${setup.missing.slice(0, 2).map((m) => m.label).join(", ")}${setup.missing.length > 2 ? "…" : ""}` : "Everything she needs is here"}</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-4">
        {groups.map((g) => {
          const isOpen = toggled[g.key] ?? g.key === firstOpen;
          return (
            <section key={g.key} className={cn("overflow-hidden rounded-xl border bg-card", g.missing > 0 && "border-warning/40")}>
              <button type="button" aria-expanded={isOpen} onClick={() => setToggled((t) => ({ ...t, [g.key]: !isOpen }))} className="flex w-full items-center gap-2 px-4 py-3 text-left">
                <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", !isOpen && "-rotate-90")} />
                <span className="flex-1 text-sm font-semibold">{g.title}</span>
                <GroupState g={g} />
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }}>
                    <div className="space-y-0.5 border-t p-1.5">{g.cards.map((c) => <CardRow key={c.id} c={c} flash={flash[c.open.card]} onOpen={onOpen} />)}</div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </div>
    </div>
  );
}
