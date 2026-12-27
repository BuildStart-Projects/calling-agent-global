// "What should your agent mainly do?" and "She can also…". Only allowed combinations can be chosen.
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { callFunction } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { SKILLS, helpersFor, skillMeta } from "./meta";

export type Picked = { main: string | null; helpers: string[] };

export function SkillPicker({ value, onMain, onHelper, busy }: { value: Picked; onMain: (k: string) => void; onHelper: (k: string, on: boolean) => void; busy?: boolean }) {
  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-3" role="radiogroup" aria-label="Main skill">
        {SKILLS.filter((s) => s.main).map((s, i) => {
          const on = value.main === s.key;
          return (
            <motion.button key={s.key} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => onMain(s.key)}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} whileHover={{ y: -3 }}
              className={cn("relative rounded-2xl border bg-card p-5 text-left shadow-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70", on ? "border-brand-500 ring-2 ring-brand-500/30" : "hover:border-brand-500/50")}>
              <span className={cn("flex h-11 w-11 items-center justify-center rounded-xl transition-colors", on ? "bg-brand-gradient text-white" : "bg-accent text-accent-foreground")}><s.icon className="h-5 w-5" /></span>
              {on && <span className="absolute right-4 top-4 flex h-6 w-6 items-center justify-center rounded-full bg-brand-500 text-white"><Check className="h-4 w-4" /></span>}
              <span className="mt-4 block text-lg font-semibold">{s.main!.title}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{s.main!.promise}</span>
              <span className="mt-3 block text-xs text-muted-foreground">{s.main!.examples}</span>
            </motion.button>
          );
        })}
      </div>
      <AnimatePresence>
        {value.main && helpersFor(value.main).length > 0 && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <h2 className="mb-3 text-base font-semibold">She can also…</h2>
            <div className="grid gap-3">
              {helpersFor(value.main).map((s) => (
                <label key={s.key} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border bg-card p-4 transition-colors", value.helpers.includes(s.key) && "border-brand-500/60 bg-accent/40")}>
                  <s.icon className="h-5 w-5 shrink-0 text-brand-600 dark:text-brand-300" />
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{s.helper!.title}</span><span className="block text-xs text-muted-foreground">“{s.helper!.example}”</span></span>
                  <Switch checked={value.helpers.includes(s.key)} disabled={busy} onCheckedChange={(v) => onHelper(s.key, v)} aria-label={s.helper!.title} />
                </label>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The AI suggests, the owner decides. When the AI can't be reached the link goes away: the cards above are enough. */
export function DescribeBusiness({ onPick }: { onPick: (p: { main: string; helpers: string[] }) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [busy, setBusy] = useState(false), [gone, setGone] = useState(false);
  const [found, setFound] = useState<{ main: string; helpers: string[]; reason: string } | null>(null);
  const ask = async () => {
    setBusy(true);
    try { setFound(await callFunction("agent-skills", { action: "suggest", text: text.trim() })); }
    catch { setGone(true); }
    finally { setBusy(false); }
  };
  if (gone) return <p className="text-sm text-muted-foreground">Please choose above this time. You can change it later.</p>;
  if (!open) return <p className="text-sm text-muted-foreground">Not sure? <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline dark:text-brand-300"><Sparkles className="h-3.5 w-3.5" />Describe your business</button></p>;
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-4">
      <label htmlFor="describe" className="text-sm font-medium">What does your business do, and what do callers usually want?</label>
      <Textarea id="describe" autoFocus rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="We run a hair salon. Most people call to ask for prices and book a time." />
      {found && (
        <div className="rounded-xl bg-accent/60 p-3 text-sm">
          <p className="font-medium">{skillMeta(found.main).name}{found.helpers.length ? ` with ${found.helpers.map((h) => skillMeta(h).name).join(" and ")}` : ""}</p>
          {found.reason && <p className="mt-0.5 text-muted-foreground">{found.reason}</p>}
          <Button type="button" size="sm" className="mt-2.5" onClick={() => { onPick(found); setOpen(false); }}>Use this</Button>
        </div>
      )}
      <div className="flex gap-2"><Button type="button" size="sm" variant={found ? "outline" : "default"} disabled={busy || text.trim().length < 3} onClick={() => void ask()}>{busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}{found ? "Ask again" : "Suggest"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button></div>
    </div>
  );
}
