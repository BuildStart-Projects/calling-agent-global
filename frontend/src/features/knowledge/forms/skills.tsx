// Forms that belong to one skill.
import { useState } from "react";
import { CalendarOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthProvider";
import { NEXT_STEPS, SalesPlaybookSection } from "@/features/blueprint/SalesPlaybookSection";
import { field, useChanges, type ChangeInput } from "../useChanges";
import type { Discount } from "../useAgentKnowledge";
import { Choice, FormBody, SwitchRow, TagPicker, TextField, WeekEditor, toNumber, weekProblem, type FormProps, type Week } from "./shared";

// ───────────────────────────── Sales ─────────────────────────────
export function CustomersForm({ k, onClose }: FormProps) {
  const s = k.blueprint.sales ?? {}, { save, saving } = useChanges(k.agent.id);
  const [v, setV] = useState({ who_buys: s.who_buys ?? "", why_they_buy: s.why_they_buy ?? "", hesitations: s.hesitations ?? "", proof: s.proof ?? "" });
  const set = (key: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [key]: x }));
  return (
    <FormBody onSave={async () => { if (await save((Object.keys(v) as Array<keyof typeof v>).filter((x) => v[x].trim() !== (s[x] ?? "")).map((x) => field(`sales.${x}`, v[x].trim())))) onClose(); }} onClose={onClose} saving={saving}>
      <p className="text-sm text-muted-foreground">Short answers in your own words are enough. The sales playbook is written from these.</p>
      <TextField id="s-who" label="Who usually buys from you?" value={v.who_buys} onChange={set("who_buys")} rows={3} placeholder="Parents of students between 14 and 16" />
      <TextField id="s-why" label="Why do they buy?" value={v.why_they_buy} onChange={set("why_they_buy")} rows={3} placeholder="They want better exam results without travelling" />
      <TextField id="s-doubt" label="What makes them hesitate?" value={v.hesitations} onChange={set("hesitations")} rows={3} placeholder="Price, and whether online classes really work" />
      <TextField id="s-proof" label="What proves you're good?" value={v.proof} onChange={set("proof")} rows={3} placeholder="10 years, 200 students passed last year" />
    </FormBody>
  );
}

export function NextStepForm(p: FormProps) {
  const b = p.k.blueprint, { save, saving } = useChanges(p.k.agent.id);
  const [step, setStep] = useState(b.sales?.next_step ?? ""), [how, setHow] = useState(b.sales?.next_step_how ?? "");
  // A playbook brings its own next step, and that is the one she uses.
  if (b.sales_playbook || b.sales_playbook_file) return <PlaybookForm {...p} open={{ ...p.open, part: "next_step" }} />;
  return (
    <FormBody onSave={async () => { if (await save([field("sales.next_step", step), field("sales.next_step_how", how.trim())])) p.onClose(); }} onClose={p.onClose} saving={saving} disabled={!step}>
      <p className="text-sm text-muted-foreground">What should an interested customer do next? She guides every call towards this.</p>
      <div className="grid gap-2">
        {NEXT_STEPS.map(([v, l]) => <button key={v} type="button" onClick={() => setStep(v)} aria-pressed={step === v} className={`rounded-xl border p-3 text-left text-sm font-medium ${step === v ? "border-brand-500 bg-accent" : "hover:bg-muted"}`}>{l}</button>)}
      </div>
      <TextField id="ns-how" label="How does it work?" value={how} onChange={setHow} rows={3} placeholder="Pay by bank transfer and send the slip on WhatsApp" />
    </FormBody>
  );
}

export function PlaybookForm({ k, open, onClose }: FormProps) {
  return (
    <FormBody onClose={onClose}>
      <SalesPlaybookSection key={open.part ?? "all"} k={k} part={open.part} onSaved={open.part ? onClose : undefined} />
    </FormBody>
  );
}

export function DiscountForm({ k, onClose }: FormProps) {
  const d = k.blueprint.pricing?.discount, { workspace } = useAuth(), { save, saving } = useChanges(k.agent.id);
  const currency = k.blueprint.business?.currency ?? workspace?.currency ?? "";
  const [on, setOn] = useState(Boolean(d)), [type, setType] = useState<Discount["type"]>(d?.type ?? "percent"), [value, setValue] = useState(d ? String(d.value) : "");
  const [paid, setPaid] = useState(d?.when.includes("paid_in_full") ?? false), [many, setMany] = useState(d?.when.includes("min_qty") ?? false), [qty, setQty] = useState(String(d?.min_qty ?? 2));
  const [refuse, setRefuse] = useState(d?.refuse_line ?? "");
  const amount = toNumber(value), problem = !on ? null : !amount ? "Enter the largest discount." : type === "percent" && amount > 90 ? "A percentage can be at most 90." : many && Number(qty) < 2 ? "Say how many they must buy (2 or more)." : null;
  const submit = async () => {
    const next: Discount | null = on ? { type, value: amount!, when: [...(paid ? ["paid_in_full" as const] : []), ...(many ? ["min_qty" as const] : [])], min_qty: many ? Number(qty) : null, refuse_line: refuse.trim() || null } : null;
    if (await save([field("pricing.discount", next)])) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving} disabled={Boolean(problem)}>
      <SwitchRow label="She may give a discount" hint={on ? "She never goes lower than this." : "She gives no discounts and offers to pass the request to you."} checked={on} onChange={setOn} />
      {on && <>
        <div className="space-y-2">
          <Label htmlFor="d-val">Largest discount</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="d-val" className="w-32" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.,]/g, ""))} placeholder={type === "percent" ? "5" : "500"} />
            <Choice options={[["percent", "%"], ["amount", `${currency} per item`]]} value={type} onChange={(v) => setType(v)} />
          </div>
        </div>
        <div className="space-y-3">
          <Label>Only when the customer…</Label>
          <label className="flex items-center gap-2.5 text-sm"><Checkbox checked={paid} onCheckedChange={(v) => setPaid(v === true)} />pays in full today</label>
          <div className="flex items-center gap-2.5 text-sm"><Checkbox id="d-many" checked={many} onCheckedChange={(v) => setMany(v === true)} /><label htmlFor="d-many">buys at least</label><Input aria-label="How many" className="h-8 w-16" inputMode="numeric" value={qty} disabled={!many} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 2))} /></div>
          <p className="text-xs text-muted-foreground">Nothing chosen: she can give it whenever a customer asks.</p>
        </div>
        <TextField id="d-ref" label="What to say when they push for more" value={refuse} onChange={setRefuse} rows={2} placeholder="That's the best price I can give. I can ask the owner to contact you." />
        {problem && value && <p className="text-sm text-destructive">{problem}</p>}
      </>}
    </FormBody>
  );
}

// ───────────────────────────── Bookings ─────────────────────────────
export function BookingHoursForm({ k, onClose }: FormProps) {
  const { save, saving } = useChanges(k.agent.id);
  const [week, setWeek] = useState<Week>(() => {
    const w: Week = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, k.rules.filter((r) => r.weekday === d).map((r) => [r.start_time.slice(0, 5), r.end_time.slice(0, 5)] as [string, string])]));
    if (k.rules.length) return w;
    // Nothing yet: start from the opening hours when there are any.
    const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    if (days.some((d) => k.blueprint.hours?.[d]?.length)) return Object.fromEntries(days.map((d, i) => [i, structuredClone(k.blueprint.hours?.[d] ?? [])]));
    return Object.fromEntries(days.map((_, i) => [i, i >= 1 && i <= 5 ? [["09:00", "17:00"]] : []])) as Week;
  });
  const none = Object.values(week).every((r) => !r.length);
  const problem = weekProblem(week);
  const submit = async () => {
    const value = Object.entries(week).flatMap(([d, r]) => r.map(([start_time, end_time]) => ({ weekday: Number(d), start_time, end_time })));
    if (await save([{ target: "booking_hours", value }])) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving} disabled={Boolean(problem) || (none && !k.rules.length)}>
      <p className="text-sm text-muted-foreground">She only offers times inside these hours that are still free. Times are in {k.bookingSettings?.timezone ?? "your time zone"}.{!k.rules.length && " Nothing is saved yet: change what's different and press Save."}</p>
      <WeekEditor week={week} onChange={setWeek} />
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </FormBody>
  );
}

const dayText = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
export function DaysOffForm({ k, open, onClose }: FormProps) {
  const { save, saving } = useChanges(k.agent.id);
  const [adding, setAdding] = useState(open.add || !k.daysOff.length);
  const [date, setDate] = useState(""), [closed, setClosed] = useState(true), [from, setFrom] = useState("09:00"), [to, setTo] = useState("13:00"), [note, setNote] = useState("");
  const add = async () => {
    if (await save([{ target: "day_off", key: date, value: { closed, start_time: closed ? null : from, end_time: closed ? null : to, note: note.trim() || null } }])) { setDate(""); setNote(""); setAdding(false); if (open.add) onClose(); }
  };
  if (adding) {
    return (
      <FormBody onSave={() => void add()} onClose={() => (k.daysOff.length && !open.add ? setAdding(false) : onClose())} saving={saving} disabled={!date || (!closed && from >= to)} saveLabel="Add">
        <div className="space-y-1.5"><Label htmlFor="o-date">Date</Label><Input id="o-date" type="date" min={new Date().toLocaleDateString("en-CA")} value={date} onChange={(e) => setDate(e.target.value)} className="w-48" /></div>
        <Choice options={[["closed", "Closed all day"], ["special", "Special hours"]]} value={closed ? "closed" : "special"} onChange={(v) => setClosed(v === "closed")} />
        {!closed && <div className="flex items-center gap-2"><Input aria-label="From" type="time" className="w-32" value={from} onChange={(e) => setFrom(e.target.value)} />–<Input aria-label="To" type="time" className="w-32" value={to} onChange={(e) => setTo(e.target.value)} /></div>}
        <TextField id="o-note" label="Reason" value={note} onChange={setNote} placeholder="New Year holiday (optional)" />
      </FormBody>
    );
  }
  return (
    <FormBody onClose={onClose} extra={<Button type="button" onClick={() => setAdding(true)}><Plus className="mr-1 h-4 w-4" />Add a day</Button>}>
      <ul className="divide-y">
        {k.daysOff.map((d) => (
          <li key={d.date} className="flex items-center gap-3 py-3 first:pt-0">
            <CalendarOff className="h-4 w-4 text-muted-foreground" />
            <div className="min-w-0 flex-1"><p className="text-sm font-medium">{dayText(d.date)}</p><p className="text-xs text-muted-foreground">{d.closed ? "Closed" : `Open ${d.start_time?.slice(0, 5)}–${d.end_time?.slice(0, 5)}`}{d.note ? ` · ${d.note}` : ""}</p></div>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 hover:text-destructive" disabled={saving} onClick={() => void save([{ target: "day_off", key: d.date, value: null }])} aria-label={`Remove ${dayText(d.date)}`}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
      </ul>
    </FormBody>
  );
}

const NOTICE: Array<[number, string]> = [[0, "No notice"], [60, "1 hour"], [120, "2 hours"], [240, "4 hours"], [720, "12 hours"], [1440, "1 day"], [2880, "2 days"], [10080, "1 week"]];
const GAP: Array<[number, string]> = [[0, "No gap"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 hour"]];
const AHEAD: Array<[number, string]> = [[7, "1 week"], [14, "2 weeks"], [30, "1 month"], [60, "2 months"], [90, "3 months"], [180, "6 months"], [365, "1 year"]];
/** Keeps a value that was set some other way in the list. */
const withNow = (list: Array<[number, string]>, v: number, unit: string) => (list.some(([x]) => x === v) ? list : [...list, [v, `${v} ${unit}`] as [number, string]].sort((a, b) => a[0] - b[0]));
export function BookingRulesForm({ k, onClose }: FormProps) {
  const s = k.bookingSettings, { save, saving } = useChanges(k.agent.id);
  const [v, setV] = useState({ slot_interval_minutes: s?.slot_interval_minutes ?? 30, buffer_minutes: s?.buffer_minutes ?? 0, capacity: s?.capacity ?? 1, min_notice_minutes: s?.min_notice_minutes ?? 120, max_days_ahead: s?.max_days_ahead ?? 60, auto_confirm: s?.auto_confirm ?? true, auto_confirm_calls: s?.auto_confirm_calls ?? true });
  if (!s) return <FormBody onClose={onClose}><p className="text-sm text-muted-foreground">Add the Bookings skill first.</p></FormBody>;
  const list = (key: "buffer_minutes" | "min_notice_minutes" | "max_days_ahead", label: string, options: Array<[number, string]>) => (
    <div className="flex items-center justify-between gap-4"><Label>{label}</Label>
      <Select value={String(v[key])} onValueChange={(x) => setV((o) => ({ ...o, [key]: Number(x) }))}><SelectTrigger className="w-36" aria-label={label}><SelectValue /></SelectTrigger><SelectContent>{options.map(([x, l]) => <SelectItem key={x} value={String(x)}>{l}</SelectItem>)}</SelectContent></Select></div>
  );
  const submit = async () => {
    const changes = (Object.keys(v) as Array<keyof typeof v>).filter((x) => v[x] !== (s[x] ?? true)).map((x): ChangeInput => ({ target: "booking_rules", key: x, value: v[x] }));
    if (await save(changes)) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving} disabled={v.capacity < 1}>
      <div className="flex items-center justify-between gap-4"><Label>Offer a time every</Label><Choice options={[[15, "15 min"], [30, "30 min"], [60, "1 hour"]]} value={v.slot_interval_minutes} onChange={(x) => setV((o) => ({ ...o, slot_interval_minutes: x }))} /></div>
      {list("buffer_minutes", "Gap between bookings", withNow(GAP, v.buffer_minutes, "min"))}
      <div className="flex items-center justify-between gap-4"><Label htmlFor="r-cap">Customers at the same time</Label><Input id="r-cap" className="w-36" inputMode="numeric" value={v.capacity || ""} onChange={(e) => setV((o) => ({ ...o, capacity: Math.min(100, Number(e.target.value.replace(/\D/g, ""))) }))} /></div>
      {list("min_notice_minutes", "Shortest notice", withNow(NOTICE, v.min_notice_minutes, "min"))}
      {list("max_days_ahead", "Book up to", withNow(AHEAD, v.max_days_ahead, "days"))}
      <SwitchRow label="Confirm bookings right away" hint={v.auto_confirm ? "New bookings are confirmed on the call." : "You approve each booking first."} checked={v.auto_confirm} onChange={(x) => setV((o) => ({ ...o, auto_confirm: x }))} />
      <SwitchRow label="Call customers the day before" hint="She calls to check they're still coming." checked={v.auto_confirm_calls} onChange={(x) => setV((o) => ({ ...o, auto_confirm_calls: x }))} />
    </FormBody>
  );
}

// ───────────────────────────── Orders ─────────────────────────────
export function DeliveryForm({ k, onClose }: FormProps) {
  const p = k.blueprint.policies ?? {}, del = p.delivery ?? {}, pick = p.pickup ?? {}, { workspace } = useAuth(), { save, saving } = useChanges(k.agent.id);
  const currency = k.blueprint.business?.currency ?? workspace?.currency ?? "";
  const [on, setOn] = useState(del.enabled ?? false), [areas, setAreas] = useState(del.areas ?? ""), [fee, setFee] = useState(del.fee != null ? String(del.fee) : ""), [free, setFree] = useState(del.free_over != null ? String(del.free_over) : ""), [eta, setEta] = useState(del.eta ?? "");
  const [pickup, setPickup] = useState(pick.enabled ?? false), [address, setAddress] = useState(pick.address ?? k.blueprint.business?.address ?? "");
  const submit = async () => {
    const changes = [field("policies.delivery.enabled", on), field("policies.pickup.enabled", pickup)];
    if (on) changes.push(field("policies.delivery.areas", areas.trim()), field("policies.delivery.fee", toNumber(fee)), field("policies.delivery.free_over", toNumber(free)), field("policies.delivery.eta", eta.trim()));
    if (pickup) changes.push(field("policies.pickup.address", address.trim()));
    if (await save(changes)) onClose();
  };
  const num = (v: string) => v.replace(/[^\d.,]/g, "");
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving}>
      <SwitchRow label="Delivery" hint="You bring orders to the customer." checked={on} onChange={setOn} />
      {on && <div className="space-y-4 border-l-2 pl-4">
        <TextField id="d-areas" label="Where do you deliver?" value={areas} onChange={setAreas} placeholder="Colombo 1–15" />
        <div className="grid grid-cols-2 gap-3">
          <TextField id="d-fee" label={`Delivery fee (${currency})`} value={fee} onChange={(x) => setFee(num(x))} placeholder="350" />
          <TextField id="d-free" label={`Free over (${currency})`} value={free} onChange={(x) => setFree(num(x))} placeholder="Optional" />
        </div>
        <TextField id="d-eta" label="How long does it take?" value={eta} onChange={setEta} placeholder="Within 2 hours" />
      </div>}
      <SwitchRow label="Pickup" hint="Customers collect their order." checked={pickup} onChange={setPickup} />
      {pickup && <div className="border-l-2 pl-4"><TextField id="d-pick" label="Pickup address" value={address} onChange={setAddress} /></div>}
      {!on && !pickup && <p className="text-xs text-muted-foreground">Orders need at least one of these.</p>}
    </FormBody>
  );
}

// ───────────────────────────── Details to collect (every skill) ─────────────────────────────
const DETAILS: Record<string, string[]> = {
  booking: ["name", "phone", "email", "number of people", "first visit or not", "notes"],
  order: ["name", "phone", "delivery address", "delivery time", "payment method", "notes"],
  sales: ["name", "phone", "email", "budget", "when they want to start", "location"],
};
export function CollectForm({ k, skills, open, onClose }: FormProps) {
  const { save, saving } = useChanges(k.agent.id);
  const s = skills.find((x) => x.key === open.skill);
  // The main skill uses the agent's own list unless it has one of its own.
  const own = s?.role === "helper" || Boolean(s?.settings.collect_fields);
  const [list, setList] = useState<string[]>(() => ((own ? s?.settings.collect_fields : k.blueprint.collect_fields) ?? []).map((x) => x.replace(/_/g, " ")));
  const value = list.length ? list : null;
  return (
    <FormBody onSave={async () => { if (await save([own ? { target: "skill_setting", key: `${open.skill}.collect_fields`, value } : field("collect_fields", value)])) onClose(); }} onClose={onClose} saving={saving}>
      <p className="text-sm text-muted-foreground">What should she ask for? Fewer questions make shorter calls. With nothing chosen she asks for the name and phone number.</p>
      <TagPicker suggestions={DETAILS[open.skill ?? ""] ?? DETAILS.booking!} value={list} onChange={setList} max={10} placeholder="Something else" />
    </FormBody>
  );
}
