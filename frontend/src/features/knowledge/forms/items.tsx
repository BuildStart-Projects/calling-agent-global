// Services and products. The same list for every skill; a switch says what can be booked or ordered.
import { useState } from "react";
import { Clock, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CurrencySelect } from "@/components/common/CurrencySelect";
import { useAuth } from "@/features/auth/AuthProvider";
import { cn } from "@/lib/utils";
import { useChanges } from "../useChanges";
import { formatPrice } from "../format";
import { searchItems } from "../searchItems";
import type { CatalogItem } from "../useAgentKnowledge";
import { Choice, FormBody, SwitchRow, TextField, toNumber, type FormProps } from "./shared";

/** The column a skill uses to say which items are its own. */
export const COVERS: Record<string, { column: "bookable" | "orderable"; label: string }> = {
  booking: { column: "bookable", label: "Can be booked" }, order: { column: "orderable", label: "Can be ordered" },
};

/** A short list is seen at once: no search needed. */
const SEARCH_FROM = 6;

export function ItemsForm({ k, skills, open, onClose }: FormProps) {
  const { save, saving } = useChanges(k.agent.id);
  const [editing, setEditing] = useState<Partial<CatalogItem> | null>(open.add || !k.catalog.length ? {} : null);
  const [q, setQ] = useState("");
  const covers = skills.filter((s) => s.state !== "off" && COVERS[s.key]).map((s) => COVERS[s.key]!);
  const own = open.skill ? COVERS[open.skill] : undefined;
  if (editing) {
    return <ItemEditor k={k} item={editing} covers={covers} skill={open.skill ?? undefined} onClose={() => (k.catalog.length && !open.add ? setEditing(null) : onClose())} onSaved={() => { if (open.add) return onClose(); if (!editing.id) setQ(""); setEditing(null); }} />; // a new item is always in view
  }
  const shown = searchItems(k.catalog, q), searching = Boolean(q.trim());
  return (
    <FormBody onClose={onClose} extra={<Button type="button" onClick={() => setEditing({})}><Plus className="mr-1 h-4 w-4" />Add</Button>}>
      {(k.catalog.length >= SEARCH_FROM || q) && (
        <div className="sticky -top-5 z-10 -mx-5 -mt-5 border-b bg-background px-5 py-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${k.catalog.length} items by name or price`} className="px-9" aria-label="Search products and services" autoComplete="off" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Clear the search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
          </div>
          {searching && <p className="mt-2 text-xs text-muted-foreground" role="status">{shown.length ? `${shown.length} of ${k.catalog.length}` : `Nothing found for “${q.trim()}”. Try another word.`}</p>}
        </div>
      )}
      {own && <p className="text-sm text-muted-foreground">Switch on what {own.column === "bookable" ? "customers can book a time for" : "customers can order"}. She can talk about everything on this list.</p>}
      <ul className="divide-y">
        {shown.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-3 first:pt-0">
            <button type="button" onClick={() => setEditing(c)} className="min-w-0 flex-1 text-left">
              <p className="truncate text-sm font-medium">{c.name}</p>
              <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>{formatPrice(c.price_minor, c.currency, c.price_from) ?? "No price"}</span>
                {c.duration_minutes ? <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{c.duration_minutes} min</span> : own?.column === "bookable" && c.bookable ? <span className="text-warning">Add how long it takes</span> : null}
              </p>
            </button>
            {own && <Switch checked={c[own.column]} disabled={saving} onCheckedChange={(v) => void save([{ target: "item", key: c.id, value: { [own.column]: v } }])} aria-label={`${own.label}: ${c.name}`} />}
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}><Pencil className="h-4 w-4" /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 hover:text-destructive" disabled={saving} onClick={() => void save([{ target: "item", key: c.id, value: null }])} aria-label={`Remove ${c.name}`}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
      </ul>
    </FormBody>
  );
}

function ItemEditor({ k, item, covers, skill, onClose, onSaved }: { k: FormProps["k"]; item: Partial<CatalogItem>; covers: Array<(typeof COVERS)[string]>; skill?: string; onClose: () => void; onSaved: () => void }) {
  const { workspace } = useAuth();
  const { save, saving } = useChanges(k.agent.id);
  const [name, setName] = useState(item.name ?? ""), [description, setDescription] = useState(item.description ?? "");
  const [kind, setKind] = useState<CatalogItem["kind"]>(item.kind ?? (skill === "order" ? "product" : "service"));
  const [price, setPrice] = useState(item.price_minor != null ? String(item.price_minor / 100) : ""), [from, setFrom] = useState(item.price_from ?? false);
  const [currency, setCurrency] = useState(item.currency ?? k.blueprint.business?.currency ?? workspace?.currency ?? "USD");
  const [duration, setDuration] = useState(item.duration_minutes ? String(item.duration_minutes) : "");
  // A new item: ticked for the card it was added from, or (as the server does) by its duration, until the owner decides.
  const [chosen, setMarks] = useState<Partial<Record<"bookable" | "orderable", boolean>>>(() => (item.id ? Object.fromEntries(covers.map((c) => [c.column, Boolean(item[c.column])])) : {}));
  const fromCard = skill ? COVERS[skill]?.column : undefined;
  const marks: typeof chosen = Object.fromEntries(covers.map((c) => [c.column, chosen[c.column] ?? (fromCard ? fromCard === c.column : c.column === (duration ? "bookable" : "orderable"))]));
  const amount = toNumber(price);
  const submit = async () => {
    const value = { name: name.trim(), kind, description: description.trim() || null, price_minor: amount == null ? null : Math.round(amount * 100), price_from: from, currency, duration_minutes: duration ? Number(duration) : null, ...marks };
    if (await save([{ target: "item", key: item.id ?? null, value }])) onSaved();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving} disabled={!name.trim()} saveLabel={item.id ? "Save" : "Add"}>
      <Choice options={[["service", "Service"], ["product", "Product"]]} value={kind} onChange={(v) => setKind(v)} />
      <TextField id="i-name" label="Name" value={name} onChange={setName} placeholder={kind === "service" ? "Haircut" : "Chocolate cake 1 kg"} />
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label htmlFor="i-price">Price</Label><Input id="i-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="Optional" /></div>
        <div className="space-y-1.5"><Label>Currency</Label><CurrencySelect value={currency} onChange={setCurrency} /></div>
      </div>
      <SwitchRow label="This is a starting price" hint="She says “from…”." checked={from} onChange={setFrom} />
      <div className="space-y-1.5"><Label htmlFor="i-dur">How long it takes (minutes)</Label><Input id="i-dur" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder={marks.bookable ? "Needed for bookings, e.g. 45" : "Optional"} />
        {marks.bookable && !duration && <p className="text-xs text-warning">Without this, it can't be booked.</p>}</div>
      {covers.map((c) => <SwitchRow key={c.column} label={c.label} checked={Boolean(marks[c.column])} onChange={(v) => setMarks((m) => ({ ...m, [c.column]: v }))} />)}
      <TextField id="i-desc" label="Description" value={description} onChange={setDescription} rows={3} placeholder="Optional" />
      <p className={cn("text-xs text-muted-foreground")}>She only says prices you enter here.</p>
    </FormBody>
  );
}
