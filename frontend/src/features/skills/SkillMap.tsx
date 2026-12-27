// What she can do, as boxes joined by lines. Not an editor: we place the boxes, a click opens a skill's cards below.
import type { ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, Bot, CheckCircle2, Plus, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SkillStatus } from "@/features/agents/useAgentSetup";
import { skillMeta } from "./meta";

export const AGENT_BOX = "agent";
const ROW = 96, BOX = 68;

function StateLine({ s }: { s: SkillStatus }) {
  if (s.missing.length) return <span className="inline-flex items-center gap-1 text-warning"><AlertCircle className="h-3 w-3" />{s.missing.length} missing</span>;
  if (s.state === "setting_up") return <span className="text-info">Ready to turn on</span>;
  return <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 className="h-3 w-3" />Ready</span>;
}

function Box({ selected, dashed, icon, title, sub, onClick }: { selected?: boolean; dashed?: boolean; icon: ReactNode; title: ReactNode; sub?: ReactNode; onClick: () => void }) {
  return (
    <motion.button layout type="button" onClick={onClick} aria-pressed={selected} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }} transition={{ type: "spring", stiffness: 320, damping: 28 }}
      style={{ height: BOX }} className={cn("flex w-full items-center gap-3 rounded-2xl border bg-card px-4 text-left shadow-soft transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selected && "border-brand-500 ring-2 ring-brand-500/30", dashed && "border-dashed bg-card/60 shadow-none")}>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", selected ? "bg-brand-gradient text-white" : "bg-accent text-accent-foreground")}>{icon}</span>
      <span className="min-w-0"><span className="flex items-center gap-1.5 truncate text-sm font-semibold">{title}</span>{sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}</span>
    </motion.button>
  );
}

export function SkillMap({ name, skills, selected, onSelect, onAdd, canAdd, children }: {
  name: string; skills: SkillStatus[]; selected: string; onSelect: (k: string) => void; onAdd: () => void; canAdd: boolean; /** The selected box's cards. */ children: ReactNode;
}) {
  const used = skills.filter((s) => s.state !== "off"), rows = used.length + (canAdd ? 1 : 0), height = Math.max(rows, 1) * ROW;
  const y = (i: number) => (i + 0.5) * ROW, mid = height / 2;
  const agentBox = <Box selected={selected === AGENT_BOX} icon={<Bot className="h-5 w-5" />} title={<span className="truncate">{name}</span>} sub="What every skill uses" onClick={() => onSelect(AGENT_BOX)} />;
  const skillBox = (s: SkillStatus) => {
    const m = skillMeta(s.key);
    return <Box selected={selected === s.key} icon={<m.icon className="h-5 w-5" />} onClick={() => onSelect(s.key)}
      title={<>{s.name}{s.role === "main" && <span className="inline-flex items-center gap-0.5 rounded-full bg-accent px-1.5 text-[11px] font-medium text-accent-foreground"><Star className="h-3 w-3" fill="currentColor" />Main</span>}</>}
      sub={<>{s.role === "helper" && (s.state === "setting_up" ? "Setting up · " : "Helper · ")}<StateLine s={s} /></>} />;
  };
  const addBox = <Box dashed icon={<Plus className="h-5 w-5" />} title="Add a skill" onClick={onAdd} />;
  return (
    <div className="space-y-6">
      {/* Computer: the map, then the cards */}
      <div className="hidden rounded-3xl border bg-muted/20 p-6 [background-image:radial-gradient(hsl(var(--border))_1px,transparent_1px)] [background-size:18px_18px] md:block">
        <div className="relative mx-auto max-w-3xl" style={{ height }}>
          <svg className="absolute inset-y-0 left-[36%] h-full w-[22%] overflow-visible" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden>
            {[...used.map((s) => s.key), ...(canAdd ? ["+"] : [])].map((key, i) => (
              <motion.path key={key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }} d={`M 0 ${mid} C 55 ${mid}, 45 ${y(i)}, 100 ${y(i)}`} fill="none" vectorEffect="non-scaling-stroke"
                strokeWidth={key === selected ? 2.5 : 1.5} strokeDasharray={key === "+" ? "4 5" : undefined} className={key === selected ? "stroke-brand-500" : "stroke-muted-foreground/40"} />
            ))}
          </svg>
          <div className="absolute left-0 w-[36%] -translate-y-1/2" style={{ top: mid }}>{agentBox}</div>
          <AnimatePresence initial={false}>
            {used.map((s, i) => (
              <motion.div key={s.key} layout className="absolute right-0 w-[42%]" style={{ top: y(i) - BOX / 2 }}>
                <span className="absolute -left-2 top-1/2 -translate-x-full -translate-y-1/2 rounded-full border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">{s.role === "main" ? "main" : "can also"}</span>
                {skillBox(s)}
              </motion.div>
            ))}
            {canAdd && <motion.div key="+" layout className="absolute right-0 w-[42%]" style={{ top: y(used.length) - BOX / 2 }}>{addBox}</motion.div>}
          </AnimatePresence>
        </div>
      </div>
      <div className="hidden md:block">{children}</div>
      {/* Phone: the same boxes in a column; the cards open under the selected one */}
      <div className="md:hidden">
        {agentBox}{selected === AGENT_BOX && <div className="py-4">{children}</div>}
        {used.map((s) => <div key={s.key}><Joint />{skillBox(s)}{selected === s.key && <div className="py-4">{children}</div>}</div>)}
        {canAdd && <><Joint dashed />{addBox}</>}
      </div>
    </div>
  );
}
const Joint = ({ dashed }: { dashed?: boolean }) => <div className={cn("ml-8 h-4 border-l-2", dashed && "border-dashed")} />;
