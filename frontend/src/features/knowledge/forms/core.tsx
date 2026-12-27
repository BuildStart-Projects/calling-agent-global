// Forms for what every agent knows, whatever its skills.
import { useEffect, useRef, useState } from "react";
import { BellRing, CheckCircle2, Loader2, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { CurrencySelect } from "@/components/common/CurrencySelect";
import { callFunction, supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useAuth } from "@/features/auth/AuthProvider";
import { refreshAgent } from "@/features/agents/useAgentSetup";
import { useChannelConfigs, type ChannelConfig } from "@/features/setup/hooks";
import { field, useChanges, type ChangeInput } from "../useChanges";
import type { Faq } from "../useAgentKnowledge";
import { Chips, Choice, FormBody, SwitchRow, TextField, WeekEditor, weekProblem, type FormProps, type Week } from "./shared";

export function BusinessForm({ k, onClose }: FormProps) {
  const b = k.blueprint.business ?? {};
  const { workspace } = useAuth();
  const qc = useQueryClient();
  const { save, saving } = useChanges(k.agent.id);
  const [v, setV] = useState({ name: b.name ?? "", industry: b.industry ?? "", description: b.description ?? "", address: b.address ?? "", service_area: b.service_area ?? "", website: b.website ?? "" });
  const old = b.currency ?? workspace?.currency ?? "USD";
  const [currency, setCurrency] = useState(old);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [key]: x }));
  const submit = async () => {
    if (currency !== old) {
      // Also gives every price in the old currency the new one.
      setBusy(true);
      const { error } = await supabase.rpc("set_business_currency", { p_agent: k.agent.id, p_currency: currency });
      setBusy(false);
      if (error) { toast.error("Couldn't change the currency. Please try again."); return; }
      toast.success(`Prices are in ${currency} now`);
      refreshAgent(qc, k.agent.id);
    }
    const changed = (Object.keys(v) as Array<keyof typeof v>).filter((x) => v[x].trim() !== (b[x] ?? ""));
    if (await save(changed.map((x) => field(`business.${x}`, v[x].trim())))) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving || busy}>
      <TextField id="b-name" label="Business name" value={v.name} onChange={set("name")} placeholder="Anna's Salon" hint="She says this name on calls." />
      <TextField id="b-ind" label="Type of business" value={v.industry} onChange={set("industry")} placeholder="Hair salon" />
      <TextField id="b-desc" label="What you do" value={v.description} onChange={set("description")} rows={4} placeholder="Haircuts, colour and bridal styling for women and men." />
      <TextField id="b-addr" label="Address" value={v.address} onChange={set("address")} />
      <TextField id="b-area" label="Service area" value={v.service_area} onChange={set("service_area")} placeholder="Colombo and suburbs" />
      <TextField id="b-web" label="Website" value={v.website} onChange={set("website")} />
      <div className="space-y-1.5"><Label>Prices are in</Label><CurrencySelect value={currency} onChange={setCurrency} /></div>
    </FormBody>
  );
}

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function HoursForm({ k, onClose }: FormProps) {
  const { save, saving } = useChanges(k.agent.id);
  const [week, setWeek] = useState<Week>(() => Object.fromEntries(DAY_KEYS.map((d, i) => [i, structuredClone(k.blueprint.hours?.[d] ?? [])])));
  const problem = weekProblem(week);
  const submit = async () => {
    const value = Object.fromEntries(DAY_KEYS.map((d, i) => [d, week[i] ?? []]).filter(([, r]) => r!.length));
    if (await save([field("hours", Object.keys(value).length ? value : null)])) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving} disabled={Boolean(problem)}>
      <p className="text-sm text-muted-foreground">When customers can visit or reach your team. She tells callers these times.</p>
      <WeekEditor week={week} onChange={setWeek} />
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </FormBody>
  );
}

export function FaqForm({ k, open, onClose }: FormProps) {
  const { save, saving } = useChanges(k.agent.id);
  const [editing, setEditing] = useState<Partial<Faq> | null>(open.add || !k.faqs.length ? {} : null);
  const [q, setQ] = useState(""), [a, setA] = useState("");
  const edit = (f: Partial<Faq>) => { setQ(f.question ?? ""); setA(f.answer ?? ""); setEditing(f); };
  if (editing) {
    const back = () => (k.faqs.length ? setEditing(null) : onClose());
    return (
      <FormBody onSave={async () => { if (await save([{ target: "faq", key: editing.id ?? null, value: { question: q.trim(), answer: a.trim() } }])) { if (open.add) onClose(); else setEditing(null); } }}
        onClose={back} saving={saving} disabled={!q.trim() || !a.trim()}>
        <TextField id="f-q" label="What customers ask" value={q} onChange={setQ} placeholder="Do you have parking?" />
        <TextField id="f-a" label="What she should say" value={a} onChange={setA} rows={5} placeholder="Yes, there is free parking behind the shop." />
      </FormBody>
    );
  }
  return (
    <FormBody onClose={onClose} extra={<Button type="button" onClick={() => edit({})}><Plus className="mr-1 h-4 w-4" />Add a question</Button>}>
      <ul className="divide-y">
        {k.faqs.map((f) => (
          <li key={f.id} className="flex items-start gap-1 py-3 first:pt-0">
            <button type="button" onClick={() => edit(f)} className="min-w-0 flex-1 text-left"><p className="text-sm font-medium">{f.question}</p><p className="mt-0.5 text-sm text-muted-foreground">{f.answer}</p></button>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => edit(f)} aria-label={`Edit ${f.question}`}><Pencil className="h-4 w-4" /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 hover:text-destructive" disabled={saving} onClick={() => void save([{ target: "faq", key: f.id, value: null }])} aria-label={`Remove ${f.question}`}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
      </ul>
    </FormBody>
  );
}

export function PoliciesForm({ k, onClose }: FormProps) {
  const p = k.blueprint.policies ?? {};
  const { save, saving } = useChanges(k.agent.id);
  const [v, setV] = useState({ cancellation: p.cancellation ?? "", deposit: p.deposit ?? "", returns: p.returns ?? "", other: p.other ?? "" });
  const set = (key: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [key]: x }));
  return (
    <FormBody onSave={async () => { if (await save((Object.keys(v) as Array<keyof typeof v>).filter((x) => v[x].trim() !== (p[x] ?? "")).map((x) => field(`policies.${x}`, v[x].trim())))) onClose(); }} onClose={onClose} saving={saving}>
      <TextField id="p-can" label="Cancelling or changing" value={v.cancellation} onChange={set("cancellation")} rows={3} placeholder="Free up to 24 hours before." />
      <TextField id="p-dep" label="Deposit" value={v.deposit} onChange={set("deposit")} rows={2} placeholder="No deposit needed." />
      <TextField id="p-ret" label="Returns" value={v.returns} onChange={set("returns")} rows={2} />
      <TextField id="p-oth" label="Other rules" value={v.other} onChange={set("other")} rows={3} />
    </FormBody>
  );
}

export const PAYMENT_METHODS: Array<[string, string]> = [["cash", "Cash"], ["card", "Card"], ["bank_transfer", "Bank transfer"], ["online_link", "Online link"], ["mobile_wallet", "Mobile wallet"], ["cash_on_delivery", "Cash on delivery"]];
export function PaymentsForm({ k, onClose }: FormProps) {
  const p = k.blueprint.policies ?? {};
  const { save, saving } = useChanges(k.agent.id);
  const [methods, setMethods] = useState(p.payment_methods ?? []);
  const [how, setHow] = useState(p.payment_instructions ?? "");
  const submit = async () => {
    const changes: ChangeInput[] = [field("policies.payment_methods", methods.length ? methods : null)];
    if (how.trim() !== (p.payment_instructions ?? "")) changes.push(field("policies.payment_instructions", how.trim()));
    if (await save(changes)) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving}>
      <div className="space-y-2"><Label>How can customers pay?</Label><Chips options={PAYMENT_METHODS} value={methods} onChange={setMethods} /></div>
      <TextField id="pay-how" label="Payment details" value={how} onChange={setHow} rows={4} placeholder="Bank, account name and number" hint="Shared exactly as you write it. Never add passwords or card numbers." />
    </FormBody>
  );
}

const TONES: Array<[string, string]> = [["friendly", "Friendly"], ["professional", "Professional"], ["energetic", "Energetic"], ["reassuring", "Reassuring"]];
export function NotesForm({ k, onClose }: FormProps) {
  const b = k.blueprint, { save, saving } = useChanges(k.agent.id);
  const [notes, setNotes] = useState(b.notes ?? ""), [reply, setReply] = useState(b.response_time ?? ""), [urgent, setUrgent] = useState(b.emergency_rule ?? ""), [tone, setTone] = useState<string | null>(null);
  // How she speaks is the same choice as on the Voice page.
  const { data: cfg } = useChannelConfigs(k.agent.id, true), style = cfg?.calling?.persona_style, chat = cfg?.messaging;
  const submit = async () => {
    const all: Array<[string, string, string | undefined]> = [["notes", notes, b.notes], ["response_time", reply, b.response_time], ["emergency_rule", urgent, b.emergency_rule]];
    const changes = all.filter(([, v, was]) => v.trim() !== (was ?? "")).map(([key, v]) => field(key, v.trim()));
    if (tone && tone !== style) changes.push({ target: "channel", key: "calling.persona_style", value: tone });
    if (tone && chat && !chat.synced_from_calling && tone !== chat.persona_style) changes.push({ target: "channel", key: "messaging.persona_style", value: tone });
    if (await save(changes)) onClose();
  };
  return (
    <FormBody onSave={submit} onClose={onClose} saving={saving}>
      <TextField id="n-notes" label="Anything else she should know" value={notes} onChange={setNotes} rows={6} placeholder="We are next to the central bus stand. Please don't promise same-day service." />
      <TextField id="n-reply" label="How fast does your team reply?" value={reply} onChange={setReply} placeholder="Within one working day" />
      <TextField id="n-urgent" label="What should she do in an emergency?" value={urgent} onChange={setUrgent} rows={2} placeholder="Tell them to call 1990 first." />
      <div className="space-y-2"><Label>Speaking style</Label><div>{style ? <Choice options={TONES} value={tone ?? style} onChange={(v) => setTone(v)} /> : <Skeleton className="h-9 w-72 max-w-full rounded-lg" />}</div></div>
    </FormBody>
  );
}

export function HandoffForm({ k, onClose }: FormProps) {
  const qc = useQueryClient();
  const { workspace } = useAuth();
  const { save, saving } = useChanges(k.agent.id);
  const saved = k.agent.handoff_phone_e164;
  const [phone, setPhone] = useState(() => (saved ? parsePhoneNumberFromString(saved)?.formatInternational() ?? saved : ""));
  const [testing, setTesting] = useState(false);
  const parsed = parsePhoneNumberFromString(phone, (workspace?.country ?? undefined) as CountryCode | undefined);
  const valid = !phone.trim() || Boolean(parsed?.isValid());
  const connected = k.agent.wa_status === "connected";
  const test = async () => {
    setTesting(true);
    try { await callFunction("handoff-test", { agent_id: k.agent.id }); toast.success("Test alert sent. Check your WhatsApp."); void qc.invalidateQueries({ queryKey: ["knowledge", k.agent.id] }); }
    catch (e) { toast.error((e as Error).message); } finally { setTesting(false); }
  };
  return (
    <FormBody onSave={async () => { if (await save([{ target: "handoff_phone", value: phone.trim() ? parsed!.number : null }])) onClose(); }} onClose={onClose} saving={saving} disabled={!valid}>
      <p className="text-sm text-muted-foreground">When a customer asks for a person, she sends a WhatsApp alert to this number with their details and a short summary.</p>
      <div className="space-y-1.5">
        <Label htmlFor="h-phone">Your WhatsApp number</Label>
        <Input id="h-phone" className="h-12 text-lg tabular" value={phone} placeholder="+94 77 123 4567" inputMode="tel" autoComplete="tel" onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s().-]/g, "").slice(0, 32))} />
        <p className={cn("text-xs", valid ? "text-muted-foreground" : "text-destructive")}>{valid ? "Use a different number than the one your agent answers." : "That doesn't look like a complete number yet."}</p>
      </div>
      {saved && (
        <div className="flex items-center gap-3 rounded-xl border p-3.5">
          {k.agent.handoff_verified_at ? <CheckCircle2 className="h-5 w-5 text-brand-500" /> : <Send className="h-5 w-5 text-muted-foreground" />}
          <div className="min-w-0 flex-1 text-sm"><p className="font-medium">{k.agent.handoff_verified_at ? "Test alert delivered" : "Send a test alert"}</p><p className="text-xs text-muted-foreground">{connected ? "Sent from your agent's WhatsApp number." : "Possible once WhatsApp is connected."}</p></div>
          <Button type="button" size="sm" variant="outline" disabled={!connected || testing} onClick={() => void test()}>{testing && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Send test</Button>
        </div>
      )}
      <div className="rounded-2xl bg-[#0b141a] p-4 text-sm text-white">
        <p className="mb-3 flex items-center gap-2 text-xs text-white/60"><BellRing className="h-3.5 w-3.5" />Example alert</p>
        <div className="rounded-xl bg-[#005c4b] p-3 leading-relaxed"><b>Customer wants to talk to a person</b><br />Name: Sarah<br />Via: WhatsApp call<br />Reason: Wants a custom colour<br />Summary: Asked about repainting a kitchen next week.</div>
      </div>
    </FormBody>
  );
}

const EMOJI: Array<{ key: ChannelConfig["emoji_level"]; label: string; sample: string }> = [
  { key: "none", label: "No emojis", sample: "You're booked for Tuesday at 3:00 PM." },
  { key: "light", label: "A few", sample: "You're booked for Tuesday at 3:00 PM ✅" },
  { key: "expressive", label: "Many", sample: "🎉 You're booked! 📅 Tuesday · 3:00 PM ✨" },
];
export function WhatsAppForm({ k, onClose }: FormProps) {
  const { data } = useChannelConfigs(k.agent.id), m = data?.messaging;
  const { save, saving } = useChanges(k.agent.id);
  const [welcome, setWelcome] = useState(""), [emoji, setEmoji] = useState<ChannelConfig["emoji_level"]>("light"), [synced, setSynced] = useState(true);
  const loaded = useRef(false);
  useEffect(() => { if (!m || loaded.current) return; loaded.current = true; setWelcome(m.welcome_message ?? ""); setEmoji(m.emoji_level); setSynced(m.synced_from_calling); }, [m]);
  if (!m) return <div className="p-5"><Skeleton className="h-64 rounded-xl" /></div>;
  const channel = (key: string, value: unknown): ChangeInput => ({ target: "channel", key: `messaging.${key}`, value });
  return (
    <FormBody onSave={async () => { if (await save([channel("welcome_message", welcome.trim() || null), channel("emoji_level", emoji), channel("synced_from_calling", synced)])) onClose(); }} onClose={onClose} saving={saving}>
      <p className="text-sm text-muted-foreground">She also answers WhatsApp messages, with everything she knows from calls.</p>
      <TextField id="w-welcome" label="First message to new customers" value={welcome} onChange={setWelcome} rows={3} placeholder="Leave empty and we'll write one in your language" hint="Sent once, together with the answer to their first question." />
      <div className="space-y-2"><Label>Emojis</Label>
        <div className="grid gap-2">{EMOJI.map((e) => (
          <button key={e.key} type="button" onClick={() => setEmoji(e.key)} aria-pressed={emoji === e.key} className={cn("flex items-center justify-between gap-3 rounded-xl border p-3 text-left", emoji === e.key ? "border-brand-500 bg-accent" : "hover:bg-muted")}>
            <span className="text-sm font-medium">{e.label}</span><span className="rounded-lg bg-[#dcf8c6] px-2.5 py-1.5 text-xs text-neutral-800">{e.sample}</span>
          </button>))}
        </div>
      </div>
      <SwitchRow label="Same language and style as on calls" hint="Switch off to keep the chat's own language and style." checked={synced} onChange={setSynced} />
    </FormBody>
  );
}
