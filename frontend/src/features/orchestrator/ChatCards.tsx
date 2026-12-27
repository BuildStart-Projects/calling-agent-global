// What the chat shows under a reply: what it saved (with Undo), a value the owner set that it asks about, and what it
// found in a file.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, BookOpen, CheckCircle2, ChevronDown, FileText, HelpCircle, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { putBack, useChanges } from "@/features/knowledge/useChanges";
import type { ConfirmEvent, PlaybookAnswer, PlaybookChoiceEvent, SavedEvent, SuggestionsEvent } from "./useOrchestrator";

export function WhyWeAsk({ text }: { text: string }) {
  return (
    <Popover>
      <PopoverTrigger className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><HelpCircle className="h-3.5 w-3.5" />Why we ask</PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64 text-sm">{text}</PopoverContent>
    </Popover>
  );
}

const FEW = 5;
const LIVE_LINE: Record<string, string> = { now: "Live now", soon: "Live within 5 minutes" };
export function Receipt({ agentId, e, onUndone }: { agentId: string; e: SavedEvent; onUndone: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false), [all, setAll] = useState(false);
  const lines = all ? e.lines : e.lines.slice(0, FEW);
  const undo = async () => { setBusy(true); if (await putBack(qc, agentId, e.change_id!)) onUndone(); setBusy(false); };
  return (
    <div className={cn("rounded-xl border border-brand-500/30 bg-accent/60 px-3.5 py-2.5 text-sm", e.undone && "opacity-60")}>
      <div className="flex items-start gap-2">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" />
        <ul className={cn("min-w-0 flex-1 space-y-0.5", all && "max-h-72 overflow-y-auto", e.undone && "line-through")}>
          {e.lines.length > FEW && <li className="font-medium">Saved {e.lines.length} things</li>}
          {lines.map((l, i) => <li key={i} className="break-words">{l.text}</li>)}
          {e.lines.length > FEW && !all && <li><button onClick={() => setAll(true)} className="text-xs text-brand-700 hover:underline dark:text-brand-300">+ {e.lines.length - FEW} more</button></li>}
        </ul>
        {e.change_id && !e.undone && <button onClick={() => void undo()} disabled={busy} className="shrink-0 text-xs font-medium text-brand-700 hover:underline disabled:opacity-60 dark:text-brand-300">{busy ? "Undoing…" : "Undo"}</button>}
      </div>
      {(e.undone || LIVE_LINE[e.live ?? ""]) && <p className="ml-6 mt-1 text-xs text-muted-foreground">{e.undone ? "Undone" : LIVE_LINE[e.live ?? ""]}</p>}
    </div>
  );
}

export function ConfirmCard({ e, disabled, onAnswer }: { e: ConfirmEvent; disabled: boolean; onAnswer: (yes: boolean) => void }) {
  return (
    <div className="rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-medium"><Lock className="h-4 w-4 text-warning" />You set this yourself. Change it?</p>
      <ul className="mt-1.5 space-y-0.5 text-muted-foreground">{e.lines.map((l, i) => <li key={i}>{l.text}</li>)}</ul>
      {e.answer ? <p className="mt-2 text-xs text-muted-foreground">{e.answer === "yes" ? "Changed" : "Kept as it was"}</p> : (
        <div className="mt-3 flex gap-2"><Button size="sm" disabled={disabled} onClick={() => onAnswer(true)}>Yes, change it</Button><Button size="sm" variant="outline" disabled={disabled} onClick={() => onAnswer(false)}>No, keep it</Button></div>
      )}
    </div>
  );
}

const ANSWERED = { new: "Uses the new one", playbook: "Kept the playbook", replaced: "Asked again below" };
/** A new detail and her sales playbook say different things. Nothing is saved until the owner has chosen. */
export function PlaybookChoiceCard({ e, disabled, onAnswer }: { e: PlaybookChoiceEvent; disabled: boolean; onAnswer: (answers: Array<PlaybookAnswer | null>) => void }) {
  const [picked, setPicked] = useState<Record<number, PlaybookAnswer>>({}), [places, setPlaces] = useState(false);
  const open = e.items.flatMap((x, i) => (x.answer ? [] : [i])), several = e.items.length > 1, ready = open.every((i) => picked[i]);
  const all = (a: PlaybookAnswer) => onAnswer(e.items.map((x) => (x.answer ? null : a)));
  const edits = e.items.filter((x) => !x.answer).flatMap((x) => x.places);
  return (
    <div className="overflow-hidden rounded-xl border border-warning/40 bg-card text-sm shadow-sm">
      <p className="flex items-center gap-2 border-b border-warning/30 bg-warning/5 px-4 py-2.5 font-medium"><BookOpen className="h-4 w-4 shrink-0 text-warning" />Which one should she use?</p>
      <ul className={cn("divide-y", several && "max-h-96 overflow-y-auto")}>
        {e.items.map((x, i) => {
          const row = (a: PlaybookAnswer, title: string, text: string) => {
            const on = (x.answer ?? picked[i]) === a, choose = several && !x.answer;
            const body = <><span className="block text-xs text-muted-foreground">{title}</span><span className="block break-words">{text}</span></>;
            const look = cn("rounded-lg border px-3 py-2 text-left", on ? "border-brand-500 bg-accent" : "bg-background", x.answer && !on && "opacity-60");
            return choose ? <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => setPicked((p) => ({ ...p, [i]: a }))} className={cn(look, !on && "hover:bg-muted")}>{body}</button> : <div className={look}>{body}</div>;
          };
          return (
            <li key={i} className="px-4 py-3">
              {several && <p className="mb-1.5 font-medium">{x.label}</p>}
              <div className="grid gap-2 sm:grid-cols-2" role={several && !x.answer ? "radiogroup" : undefined} aria-label={several ? x.label : undefined}>{row("playbook", "Your playbook", x.playbook_says)}{row("new", "New", x.new_says)}</div>
              {x.answer && <p className="mt-2 text-xs text-muted-foreground">{ANSWERED[x.answer]}</p>}
            </li>
          );
        })}
      </ul>
      {open.length > 0 && (
        <div className="space-y-2.5 border-t px-4 py-3">
          <div className="flex flex-wrap gap-2">
            {several && <Button size="sm" disabled={disabled || !ready} onClick={() => onAnswer(e.items.map((x, i) => (x.answer ? null : picked[i] ?? null)))}>Save my choices</Button>}
            <Button size="sm" variant={several ? "outline" : "default"} disabled={disabled} onClick={() => all("new")}>{several ? "Use all new" : "Use the new one"}</Button>
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => all("playbook")}>{several ? "Keep the playbook for all" : "Keep the playbook"}</Button>
          </div>
          {edits.length > 0 && (
            <div className="text-xs text-muted-foreground">
              <button type="button" onClick={() => setPlaces(!places)} aria-expanded={places} className="inline-flex items-center gap-1 hover:text-foreground">What changes in the playbook<ChevronDown className={cn("h-3.5 w-3.5 transition-transform", places && "rotate-180")} /></button>
              {places && <ul className="mt-1.5 max-h-56 space-y-2 overflow-y-auto">{edits.map((p, i) => <li key={i} className="break-words">{p.from && <span className="block line-through">{p.from}</span>}{p.to ? <span className="block text-foreground">{p.to}</span> : <span className="block">(taken out)</span>}</li>)}</ul>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** From a file: what wasn't clearly readable, or would replace something she already knows. */
export function SuggestionsCard({ agentId, messageId, e, onAdded }: { agentId: string; messageId: string; e: SuggestionsEvent; onAdded: (picks: number[]) => void }) {
  const { acceptSuggestions } = useChanges(agentId);
  const left = e.items.flatMap((x, i) => (x.added ? [] : [i]));
  const [review, setReview] = useState(false), [hidden, setHidden] = useState(false), [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(left));
  const add = async (picks: number[]) => { setBusy(true); if (await acceptSuggestions(messageId, picks)) { onAdded(picks); setReview(false); } setBusy(false); };
  if (hidden) return <button onClick={() => setHidden(false)} className="text-xs text-muted-foreground hover:underline">Skipped {left.length} from {e.source || "your file"}. Show again</button>;
  return (
    <div className="overflow-hidden rounded-xl border bg-card text-sm shadow-sm">
      <p className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2.5 font-medium"><FileText className="h-4 w-4 text-info" /><span className="min-w-0 truncate">Please check {e.items.length === 1 ? "this one" : `these ${e.items.length}`} from {e.source || "your file"}</span></p>
      <ul className={cn("divide-y overflow-y-auto", review ? "max-h-80" : "max-h-44")}>
        {e.items.map((x, i) => (
          <li key={i}>
            <label className={cn("flex items-start gap-2.5 px-4 py-2", x.added && "text-muted-foreground")}>
              {x.added ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> : review ? <Checkbox className="mt-0.5" checked={picked.has(i)} onCheckedChange={(v) => setPicked((s) => { const n = new Set(s); if (v) n.add(i); else n.delete(i); return n; })} /> : null}
              <span className="min-w-0 flex-1 break-words">{x.text}</span>
            </label>
          </li>
        ))}
      </ul>
      {left.length > 0 ? (
        <div className="flex flex-wrap gap-2 border-t px-4 py-2.5">
          {review ? <Button size="sm" disabled={busy || !picked.size} onClick={() => void add([...picked])}>{busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}Add {picked.size}</Button>
            : <Button size="sm" disabled={busy} onClick={() => void add(left)}>{busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}Add all</Button>}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { setPicked(new Set(left)); setReview(!review); }}>{review ? "Back" : "Review"}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setHidden(true)}>Skip</Button>
        </div>
      ) : <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">All added</p>}
    </div>
  );
}
