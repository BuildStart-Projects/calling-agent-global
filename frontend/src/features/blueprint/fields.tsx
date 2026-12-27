import { useEffect, useState, type ReactNode } from "react";
import { FileText, Lock, Sparkles } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function SourceBadge({ source, locked }: { source?: "ai" | "user" | "document"; locked?: boolean }) {
  if (locked || source === "user") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"><Lock className="h-2.5 w-2.5" />You</span>
        </TooltipTrigger>
        <TooltipContent>You set this yourself. The AI asks before changing it.</TooltipContent>
      </Tooltip>
    );
  }
  if (source === "document") {
    return <span className="inline-flex items-center gap-1 rounded-full bg-info/10 px-1.5 py-0.5 text-[10px] font-medium text-info"><FileText className="h-2.5 w-2.5" />Doc</span>;
  }
  if (source === "ai") {
    return <span className="inline-flex items-center gap-1 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"><Sparkles className="h-2.5 w-2.5" />AI</span>;
  }
  return null;
}

/** Plays the green "fill" glow when `stamp` changes recently. */
export function useFlash(stamp?: number) {
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!stamp || Date.now() - stamp > 3000) return;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1300);
    return () => clearTimeout(t);
  }, [stamp]);
  return flash;
}

export function Section({ title, action, children, flashStamp }: { title: string; action?: ReactNode; children: ReactNode; flashStamp?: number }) {
  const flash = useFlash(flashStamp);
  return (
    <section className={cn("rounded-xl border bg-card p-4 transition-colors", flash && "animate-fill-glow")}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ReadinessRing({ score, size = 44 }: { score: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative" style={{ width: size, height: size }} role="img" aria-label={`Readiness ${score}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={5} className="fill-none stroke-muted" />
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={5} strokeLinecap="round" className="fill-none stroke-brand-500 transition-[stroke-dashoffset] duration-700"
          strokeDasharray={c} strokeDashoffset={c - (c * Math.min(100, score)) / 100} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular">{score}%</span>
    </div>
  );
}
