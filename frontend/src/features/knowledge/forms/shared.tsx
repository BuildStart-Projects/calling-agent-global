// What every form in a side sheet uses.
import { useState, type ReactNode } from "react";
import { Copy, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { SkillStatus } from "@/features/agents/useAgentSetup";
import type { Knowledge } from "../useAgentKnowledge";
import type { OpenCard } from "../cards";

export type FormProps = { k: Knowledge; skills: SkillStatus[]; open: OpenCard; onClose: () => void };

/** The fields scroll; Save stays in view. */
export function FormBody({ children, onSave, onClose, saving, disabled, saveLabel = "Save", extra }: {
  children: ReactNode; onSave?: () => void; onClose: () => void; saving?: boolean; disabled?: boolean; saveLabel?: string; extra?: ReactNode;
}) {
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (onSave && !disabled && !saving) onSave(); }}>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">{children}</div>
      <div className="flex items-center gap-2 border-t bg-background px-5 py-3">
        {extra}
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{onSave ? "Cancel" : "Done"}</Button>
          {onSave && <Button type="submit" disabled={disabled || saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{saveLabel}</Button>}
        </div>
      </div>
    </form>
  );
}

export function TextField({ id, label, hint, value, onChange, placeholder, rows, type }: {
  id: string; label: ReactNode; hint?: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; type?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {rows ? <Textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        : <Input id={id} value={value} placeholder={placeholder} type={type} onChange={(e) => onChange(e.target.value)} />}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function SwitchRow({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border p-3.5">
      <span><span className="block text-sm font-medium">{label}</span>{hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}</span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
    </label>
  );
}

/** Tap to choose, several allowed. */
export function Chips({ options, value, onChange }: { options: Array<[string, string]>; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, l]) => {
        const on = value.includes(v);
        return <button key={v} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}
          className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", on ? "border-brand-500 bg-accent text-accent-foreground" : "hover:bg-muted")}>{l}</button>;
      })}
    </div>
  );
}

/** Tap to choose exactly one. */
export function Choice<T extends string | number>({ options, value, onChange }: { options: Array<[T, string]>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg border p-1" role="radiogroup">
      {options.map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
        className={cn("rounded-md px-3 py-1.5 text-sm", value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}
    </div>
  );
}

export type Week = Record<number, Array<[string, string]>>;
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const weekProblem = (w: Week): string | null => {
  for (const d of DAY_ORDER) {
    const r = [...(w[d] ?? [])].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (r.some(([a, b]) => !a || !b || a >= b)) return `${DAY_NAMES[d]}: the closing time must be after the opening time.`;
    if (r.some((x, i) => i > 0 && x[0] < r[i - 1]![1])) return `${DAY_NAMES[d]}: these times overlap.`;
  }
  return null;
};

/** Takes an hour out of the middle of the longest opening time (at 12:00 when it fits). Null when no time is long enough. */
export function withBreak(ranges: Array<[string, string]>): Array<[string, string]> | null {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), text = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const long = ranges.map(([a, b], i) => ({ i, a: mins(a), b: mins(b) })).filter((r) => r.b - r.a >= 180).sort((x, y) => y.b - y.a - (x.b - x.a))[0];
  if (!long) return null;
  const at = long.a <= 660 && long.b >= 840 ? 720 : Math.round((long.a + long.b - 60) / 2 / 30) * 30;
  return ranges.flatMap((r, i): Array<[string, string]> => (i === long.i ? [[r[0], text(at)], [text(at + 60), r[1]]] : [r]));
}

/** Hours for every day of the week; a second range is a break in the middle of the day. */
export function WeekEditor({ week, onChange }: { week: Week; onChange: (w: Week) => void }) {
  const set = (d: number, r: Array<[string, string]>) => onChange({ ...week, [d]: r });
  return (
    <div className="space-y-2">
      {DAY_ORDER.map((d) => {
        const ranges = week[d] ?? [];
        return (
          <div key={d} className="flex flex-wrap items-start gap-3 rounded-xl border p-2.5">
            <label className="flex h-9 w-24 items-center gap-2 text-sm font-medium">
              <Switch checked={ranges.length > 0} onCheckedChange={(v) => set(d, v ? [["09:00", "17:00"]] : [])} aria-label={`Open on ${DAY_NAMES[d]}`} />{DAY_NAMES[d]}
            </label>
            {ranges.length ? (
              <div className="min-w-0 flex-1 space-y-1.5">
                {ranges.map(([s, e], i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <Input type="time" aria-label={`${DAY_NAMES[d]} from`} value={s} onChange={(ev) => set(d, ranges.map((r, j) => (j === i ? [ev.target.value, r[1]] : r)))} className="h-9 w-[108px]" />
                    <span className="text-muted-foreground">–</span>
                    <Input type="time" aria-label={`${DAY_NAMES[d]} to`} value={e} onChange={(ev) => set(d, ranges.map((r, j) => (j === i ? [r[0], ev.target.value] : r)))} className="h-9 w-[108px]" />
                    {ranges.length > 1 && <button type="button" onClick={() => set(d, ranges.filter((_, j) => j !== i))} className="p-1 text-muted-foreground hover:text-destructive" aria-label="Remove these hours"><X className="h-4 w-4" /></button>}
                  </div>
                ))}
                {ranges.length < 3 && withBreak(ranges) && <button type="button" onClick={() => set(d, withBreak(ranges)!)} className="text-xs text-brand-700 hover:underline dark:text-brand-300">+ Add a break</button>}
              </div>
            ) : <span className="flex h-9 items-center text-sm text-muted-foreground">Closed</span>}
          </div>
        );
      })}
      {(week[1] ?? []).length > 0 && (
        <button type="button" onClick={() => onChange({ ...week, 2: structuredClone(week[1]!), 3: structuredClone(week[1]!), 4: structuredClone(week[1]!), 5: structuredClone(week[1]!) })}
          className="inline-flex items-center gap-1.5 text-xs text-brand-700 hover:underline dark:text-brand-300"><Copy className="h-3.5 w-3.5" />Copy Monday to Tuesday–Friday</button>
      )}
    </div>
  );
}

/** A list of short texts: suggestions to tap, and a field for anything else. */
export function TagPicker({ suggestions, value, onChange, max, placeholder }: { suggestions: string[]; value: string[]; onChange: (v: string[]) => void; max: number; placeholder: string }) {
  const [text, setText] = useState("");
  const has = (x: string) => value.some((v) => v.toLowerCase() === x.toLowerCase());
  const add = (raw: string) => { const x = raw.trim(); if (x && !has(x) && value.length < max) onChange([...value, x]); setText(""); };
  return (
    <div className="space-y-3">
      {value.length > 0 && <div className="flex flex-wrap gap-2">{value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 rounded-full border border-brand-500 bg-accent py-1 pl-3 pr-1.5 text-sm text-accent-foreground first-letter:uppercase">{v}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="rounded-full p-0.5 hover:bg-background"><X className="h-3.5 w-3.5" /></button></span>
      ))}</div>}
      <div className="flex flex-wrap gap-2">{suggestions.filter((s) => !has(s)).map((s) => (
        <button key={s} type="button" disabled={value.length >= max} onClick={() => add(s)} className="inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"><Plus className="h-3.5 w-3.5" />{s}</button>
      ))}</div>
      <div className="flex gap-2">
        <Input value={text} placeholder={placeholder} maxLength={60} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }} />
        <Button type="button" variant="outline" onClick={() => add(text)} disabled={!text.trim() || value.length >= max}>Add</Button>
      </div>
    </div>
  );
}

/** An amount typed by a person ("9,000.50") as a number, or null. */
export const toNumber = (s: string) => { const n = Number(s.replace(/[^\d.]/g, "")); return s.trim() && Number.isFinite(n) ? n : null; };
