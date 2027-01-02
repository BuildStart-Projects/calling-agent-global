// Superadmin: local market (reports/LOCAL_INTEGRATION.md §9) — packages, local account creation, renewals,
// manual minutes/contacts, landline line, password reset and market switching. All writes go through admin-api.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { KeyRound, Loader2, Phone, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { adminApi, Card, num, Tile } from "./shared";
import { useConfig, type Plan } from "./AdminCatalog";
import type { LocalUsage } from "@/features/auth/AuthProvider";

const lkr = (minor: number, currency = "LKR") => new Intl.NumberFormat("en-LK", { style: "currency", currency, maximumFractionDigits: 0 }).format((minor ?? 0) / 100);
const mins = (s?: number) => `${Math.floor((s ?? 0) / 60).toLocaleString()} min`;
const day = (iso?: string | null) => (iso ? format(new Date(iso), "d MMM yyyy") : "—");

const TECH_LIMITS: Array<[string, string]> = [["max_agents", "Agents"], ["max_active_campaigns", "Active campaigns"], ["max_campaign_targets_per_month", "Campaign contacts / month"], ["max_concurrent_campaign_calls", "Concurrent campaign calls"], ["max_call_seconds", "Max call length (s)"], ["voice_preview_daily", "Voice previews / day"], ["recording_retention_days", "Recording retention (days)"]];

function Num({ label, value, onChange, hint }: { label: string; value: number | undefined; onChange: (n: number) => void; hint?: string }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input type="number" min={0} value={value ?? 0} onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

// ─────────────────────────────── Packages ───────────────────────────────

export function LocalPackagesPage() {
  const { data: cfg } = useConfig();
  const [edit, setEdit] = useState<Plan | null>(null);
  if (!cfg) return <Skeleton className="h-96 rounded-xl" />;
  const pkgs = cfg.plans.filter((p) => p.market === "local");
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">Packages for accounts you create (local market). Not shown on the public pricing page. Changes apply from each account's next renewal; use "Edit this cycle" on an account to change a running cycle.</p>
      <div className="grid gap-4 lg:grid-cols-4">
        {pkgs.map((p) => (
          <button key={p.id} onClick={() => setEdit(p)} className="rounded-xl border bg-card p-5 text-left hover:border-brand-500/60">
            <div className="flex items-center gap-2"><p className="text-lg font-semibold">{p.name}</p>{!p.active && <span className="rounded bg-muted px-1.5 text-xs">inactive</span>}</div>
            <p className="mt-1 font-display text-2xl font-semibold tabular">{lkr(p.price_minor, p.currency)}</p>
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              <li>{num(p.limits.call_minutes)} call minutes</li>
              <li>{num(p.limits.wa_contacts)} WhatsApp contacts</li>
              <li>{p.limits.landline ? "Landline included" : "No landline"}</li>
              <li>{p.limits.cycle_days ?? 30}-day cycle</li>
            </ul>
          </button>
        ))}
        <button onClick={() => setEdit({ key: "local_", name: "", tagline: null, price_minor: 0, currency: "LKR", monthly_credits: 0, features: [], badge: null, cta_label: null, active: false, sort: pkgs.length + 1, market: "local",
          limits: { call_minutes: 0, wa_contacts: 0, landline: 0, landline_max_lines: 1, cycle_days: 30, chat_retention_days: 90, max_agents: 1, max_call_seconds: 600, voice_preview_daily: 10, recording_retention_days: 30, max_active_campaigns: 1, max_campaign_targets_per_month: 100, max_concurrent_campaign_calls: 1 } })}
          className="flex min-h-40 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground hover:text-foreground"><Plus className="mr-1 h-4 w-4" />New package</button>
      </div>
      {edit && <PackageDialog plan={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function PackageDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState<Plan>(structuredClone(plan));
  const [busy, setBusy] = useState(false);
  const lim = (k: string, v: number) => setP({ ...p, limits: { ...p.limits, [k]: v } });
  const save = async () => {
    setBusy(true);
    try {
      await adminApi({ action: "upsert_plan", plan: { ...p, market: "local", monthly_credits: 0, tagline: p.tagline || null } });
      toast.success("Package saved"); qc.invalidateQueries({ queryKey: ["admin", "config"] }); onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{plan.id ? `Edit ${plan.name}` : "New local package"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label className="text-xs">Name</Label><Input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></div>
          <div className="space-y-1"><Label className="text-xs">Key (starts with local_)</Label><Input value={p.key} disabled={Boolean(plan.id)} onChange={(e) => setP({ ...p, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })} /></div>
          <div className="space-y-1"><Label className="text-xs">Price (LKR, for records)</Label><Input type="number" min={0} value={p.price_minor / 100} onChange={(e) => setP({ ...p, price_minor: Math.round((Number(e.target.value) || 0) * 100), currency: "LKR" })} /></div>
          <Num label="Sort order" value={p.sort} onChange={(v) => setP({ ...p, sort: Math.min(100, v) })} />
          <Num label="Call minutes per cycle" value={p.limits.call_minutes} onChange={(v) => lim("call_minutes", v)} hint="WhatsApp + landline calls together" />
          <Num label="WhatsApp contacts per cycle" value={p.limits.wa_contacts} onChange={(v) => lim("wa_contacts", v)} hint="New people messaged in a cycle" />
          <Num label="Cycle length (days)" value={p.limits.cycle_days ?? 30} onChange={(v) => lim("cycle_days", Math.max(1, v))} hint="Agents pause at 00:00 SL time on renewal day + this + 1" />
          <Num label="Keep chats (days)" value={p.limits.chat_retention_days ?? 90} onChange={(v) => lim("chat_retention_days", Math.max(1, v))} hint="Older messages are deleted" />
          <div className="flex items-center justify-between rounded-lg border p-3 sm:col-span-2">
            <div><p className="text-sm font-medium">Landline calling</p><p className="text-xs text-muted-foreground">Account creation asks for the extension, SIP password, caller ID and max calls.</p></div>
            <Switch checked={Number(p.limits.landline ?? 0) === 1} onCheckedChange={(v) => setP({ ...p, limits: { ...p.limits, landline: v ? 1 : 0, landline_max_lines: 1 } })} />
          </div>
        </div>
        <p className="mt-2 text-sm font-medium">Feature limits</p>
        <div className="grid gap-3 sm:grid-cols-3">{TECH_LIMITS.map(([k, l]) => <Num key={k} label={l} value={p.limits[k]} onChange={(v) => lim(k, v)} />)}</div>
        <div className="flex items-center gap-2"><Switch checked={p.active} onCheckedChange={(v) => setP({ ...p, active: v })} /><span className="text-sm">Active (can be chosen for accounts)</span></div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy || !p.name.trim() || !p.key.startsWith("local_") || p.key.length < 8}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────── Create account ───────────────────────────────

const genPassword = () => {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(r, (x) => a[x % a.length]).join("");
};

type PaymentForm = { amount: string; method: string; reference: string };
const paymentBody = (p: PaymentForm) => (Number(p.amount) > 0 ? { amount_minor: Math.round(Number(p.amount) * 100), currency: "LKR", method: p.method, reference: p.reference || undefined } : undefined);

function PaymentFields({ value, onChange }: { value: PaymentForm; onChange: (v: PaymentForm) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="space-y-1"><Label className="text-xs">Payment received (LKR, optional)</Label><Input type="number" min={0} value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value })} /></div>
      <div className="space-y-1"><Label className="text-xs">Method</Label>
        <Select value={value.method} onValueChange={(m) => onChange({ ...value, method: m })}><SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="cash">Cash</SelectItem><SelectItem value="bank_transfer">Bank transfer</SelectItem><SelectItem value="card">Card</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent></Select></div>
      <div className="space-y-1"><Label className="text-xs">Reference</Label><Input value={value.reference} onChange={(e) => onChange({ ...value, reference: e.target.value })} /></div>
    </div>
  );
}

type LandlineForm = { extension: string; password: string; caller_id: string; max_calls: number };
function LandlineFields({ value, onChange, editing = false }: { value: LandlineForm; onChange: (v: LandlineForm) => void; editing?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="space-y-1"><Label className="text-xs">Extension</Label><Input value={value.extension} onChange={(e) => onChange({ ...value, extension: e.target.value.trim() })} /></div>
      <div className="space-y-1"><Label className="text-xs">SIP password{editing ? " (leave empty to keep)" : ""}</Label><Input type="password" autoComplete="new-password" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} /></div>
      <div className="space-y-1"><Label className="text-xs">Caller ID customers see</Label><Input value={value.caller_id} onChange={(e) => onChange({ ...value, caller_id: e.target.value })} placeholder="0117275373" /></div>
      <div className="space-y-1"><Label className="text-xs">Max calls at the same time</Label><Input type="number" min={1} max={10} value={value.max_calls} onChange={(e) => onChange({ ...value, max_calls: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} /></div>
    </div>
  );
}

export function CreateLocalAccountDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (wsId: string) => void }) {
  const { data: cfg } = useConfig();
  const pkgs = useMemo(() => (cfg?.plans ?? []).filter((p) => p.market === "local" && p.active), [cfg]);
  const [f, setF] = useState({ full_name: "", email: "", business_name: "", password: genPassword(), package_id: "" });
  const [pay, setPay] = useState<PaymentForm>({ amount: "", method: "cash", reference: "" });
  const [line, setLine] = useState<LandlineForm>({ extension: "", password: "", caller_id: "", max_calls: 2 });
  const [busy, setBusy] = useState(false);
  const pkg = pkgs.find((p) => p.id === f.package_id);
  const withLandline = Number(pkg?.limits.landline ?? 0) === 1;
  const valid = f.full_name.trim().length >= 2 && /\S+@\S+\.\S+/.test(f.email) && f.business_name.trim().length >= 2 && f.password.length >= 10 && pkg
    && (!withLandline || (line.extension && line.password && line.caller_id.trim().length >= 3));
  const create = async () => {
    setBusy(true);
    try {
      const r = await adminApi<{ workspace_id: string }>({ action: "create_local_account", ...f, email: f.email.trim().toLowerCase(), payment: paymentBody(pay), landline: withLandline ? line : undefined });
      toast.success("Local account created. Share the email and password with the customer.");
      onCreated(r.workspace_id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create local account</DialogTitle>
          <DialogDescription>The account can sign in straight away with this email and password. No verification email is sent. Agents default to Sinhala.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label className="text-xs">Owner name</Label><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></div>
          <div className="space-y-1"><Label className="text-xs">Owner email</Label><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div className="space-y-1"><Label className="text-xs">Business name</Label><Input value={f.business_name} onChange={(e) => setF({ ...f, business_name: e.target.value })} /></div>
          <div className="space-y-1"><Label className="text-xs">Password (share with the customer)</Label>
            <div className="flex gap-2"><Input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><Button type="button" variant="outline" size="icon" aria-label="Generate password" onClick={() => setF({ ...f, password: genPassword() })}><RefreshCw className="h-4 w-4" /></Button></div></div>
          <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Package</Label>
            <Select value={f.package_id} onValueChange={(v) => setF({ ...f, package_id: v })}><SelectTrigger><SelectValue placeholder={pkgs.length ? "Choose a package" : "No active local packages yet"} /></SelectTrigger>
              <SelectContent>{pkgs.map((p) => <SelectItem key={p.id} value={p.id!}>{p.name} · {num(p.limits.call_minutes)} min · {num(p.limits.wa_contacts)} contacts{p.limits.landline ? " · landline" : ""}</SelectItem>)}</SelectContent></Select>
            {pkg && <p className="text-xs text-muted-foreground">Cycle starts today; agents pause at 00:00 Sri Lanka time {(pkg.limits.cycle_days ?? 30) + 1} days from today unless renewed.</p>}
          </div>
        </div>
        {withLandline && <Card title={<span className="flex items-center gap-2"><Phone className="h-4 w-4" />Landline (Cloud Telecom)</span>}><LandlineFields value={line} onChange={setLine} /></Card>}
        <Card title="Payment"><PaymentFields value={pay} onChange={setPay} /></Card>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={create} disabled={!valid || busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create account</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────── Account panel ───────────────────────────────

type LocalAccount = {
  state: LocalUsage;
  cycles: Array<{ id: string; starts_at: string; ends_at: string; status: string; wa_call_seconds: number; landline_call_seconds: number; contacts_used: number;
    payment_amount_minor: number | null; payment_currency: string | null; payment_method: string | null; payment_reference: string | null; plan?: { name: string; key: string } }>;
  adjustments: Array<{ id: string; kind: string; amount: number; note: string; payment_amount_minor: number | null; payment_currency: string | null; created_at: string }>;
  landline: null | { agent_id: string | null; extension: string; caller_id: string; max_calls: number; enabled: boolean; status: string; last_error: string | null; has_password: boolean; last_tested_at?: string | null; last_registered_at?: string | null };
  owner_email: string | null;
};

export function LocalAccountPanel({ workspaceId, agents, planId }: { workspaceId: string; agents: Array<{ id: string; name: string }>; planId: string | null }) {
  const qc = useQueryClient();
  const { data: cfg } = useConfig();
  const { data: d, isLoading } = useQuery({ queryKey: ["admin", "local", workspaceId], queryFn: () => adminApi<LocalAccount>({ action: "local_account", workspace_id: workspaceId }) });
  const [busy, setBusy] = useState<string | null>(null);
  const [renewPkg, setRenewPkg] = useState<string>(planId ?? "");
  const [renewPay, setRenewPay] = useState<PaymentForm>({ amount: "", method: "cash", reference: "" });
  const [add, setAdd] = useState({ kind: "minutes", amount: "", note: "" });
  const [limits, setLimits] = useState<{ call_minutes?: number; wa_contacts?: number; note: string }>({ note: "" });
  const [pw, setPw] = useState("");
  const [line, setLine] = useState<LandlineForm | null>(null);
  const pkgs = (cfg?.plans ?? []).filter((p) => p.market === "local" && p.active);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin", "local", workspaceId] }); qc.invalidateQueries({ queryKey: ["admin", "ws", workspaceId] }); qc.invalidateQueries({ queryKey: ["admin", "workspaces"] }); };
  const run = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key);
    try { await adminApi({ ...body, workspace_id: workspaceId }); toast.success(ok); refresh(); return true; } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(null); }
  };
  const testLine = async () => {
    setBusy("test");
    try {
      const r = await adminApi<{ ok: boolean; status: string; error: string | null; in_pool: boolean }>({ action: "test_landline_line", workspace_id: workspaceId });
      if (r.ok) toast.success(r.in_pool ? "Line is registered with the PBX" : "Line test passed (registered, then signed off again)");
      else toast.error(`Line test failed: ${r.error ?? r.status}`);
      refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  if (isLoading || !d) return <Skeleton className="h-64" />;
  const s = d.state;
  const pkgWithLandline = Number(pkgs.find((p) => p.id === planId)?.limits.landline ?? (s.landline ? 1 : 0)) === 1;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-2">
        <Tile label="Package" value={<span className="text-lg">{s.plan_name ?? "—"}</span>} hint={s.active ? `pauses ${day(s.ends_at)} 00:00` : `ended ${day(s.last_ends_at)}`} />
        <Tile label="Minutes left" value={s.active ? mins(s.call_seconds_remaining) : "—"} hint={s.active ? `of ${mins(s.call_seconds_limit)} · WA ${mins(s.wa_call_seconds)}${s.landline ? ` · LL ${mins(s.landline_call_seconds)}` : ""}` : undefined} />
        <Tile label="Contacts left" value={s.active ? num(s.contacts_remaining) : "—"} hint={s.active ? `of ${num(s.contacts_limit)}` : undefined} />
      </div>
      {!s.active && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">The package has ended. Agents are paused until you renew.</p>}

      <Card title="Renew package">
        <p className="mb-2 text-xs text-muted-foreground">Starts a new cycle today. Counters and added minutes/contacts reset. Agents pause at 00:00 SL time on the next renewal day.</p>
        <Select value={renewPkg} onValueChange={setRenewPkg}><SelectTrigger className="mb-2"><SelectValue placeholder="Package" /></SelectTrigger><SelectContent>{pkgs.map((p) => <SelectItem key={p.id} value={p.id!}>{p.name}</SelectItem>)}</SelectContent></Select>
        <PaymentFields value={renewPay} onChange={setRenewPay} />
        <Button size="sm" className="mt-2" disabled={!renewPkg || Boolean(busy)} onClick={() => confirm(s.active ? "Renew now? What's left in the current cycle won't carry over." : "Renew this package now?") &&
          run("renew", { action: "renew_cycle", package_id: renewPkg, payment: paymentBody(renewPay) }, "Package renewed").then((ok) => ok && setRenewPay({ amount: "", method: "cash", reference: "" }))}>
          {busy === "renew" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Renew</Button>
      </Card>

      <Card title="Add minutes or contacts">
        <p className="mb-2 text-xs text-muted-foreground">Applies to the current cycle now and expires with it.</p>
        <div className="grid gap-2 sm:grid-cols-[140px_110px_1fr]">
          <Select value={add.kind} onValueChange={(k) => setAdd({ ...add, kind: k })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="minutes">Minutes</SelectItem><SelectItem value="contacts">Contacts</SelectItem></SelectContent></Select>
          <Input type="number" placeholder="+60" value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value })} aria-label="Amount" />
          <Input placeholder="Note (required)" value={add.note} onChange={(e) => setAdd({ ...add, note: e.target.value })} aria-label="Note" />
        </div>
        <Button size="sm" className="mt-2" disabled={!s.active || !Number(add.amount) || add.note.trim().length < 3 || Boolean(busy)}
          onClick={() => run("add", { action: "add_allowance", kind: add.kind, amount: Math.trunc(Number(add.amount)), note: add.note.trim() }, "Added").then((ok) => ok && setAdd({ ...add, amount: "", note: "" }))}>
          {busy === "add" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add</Button>
      </Card>

      <Card title="Edit this cycle's limits">
        <div className="grid gap-2 sm:grid-cols-3">
          <Num label="Call minutes" value={limits.call_minutes ?? Math.floor(((s.call_seconds_limit ?? 0) - (s.extra_call_seconds ?? 0)) / 60)} onChange={(v) => setLimits({ ...limits, call_minutes: v })} />
          <Num label="WhatsApp contacts" value={limits.wa_contacts ?? (s.contacts_limit ?? 0) - (s.extra_contacts ?? 0)} onChange={(v) => setLimits({ ...limits, wa_contacts: v })} />
          <div className="space-y-1"><Label className="text-xs">Note</Label><Input value={limits.note} onChange={(e) => setLimits({ ...limits, note: e.target.value })} /></div>
        </div>
        <Button size="sm" variant="outline" className="mt-2" disabled={!s.active || limits.note.trim().length < 3 || Boolean(busy)}
          onClick={() => run("limits", { action: "edit_cycle_limits", call_minutes: limits.call_minutes, wa_contacts: limits.wa_contacts, note: limits.note.trim() }, "Cycle limits updated").then((ok) => ok && setLimits({ note: "" }))}>Save cycle limits</Button>
      </Card>

      {(pkgWithLandline || d.landline) && (
        <Card title={<span className="flex items-center gap-2"><Phone className="h-4 w-4" />Landline</span>}>
          {d.landline && !line ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1 text-sm">
                <span className="text-muted-foreground">Caller ID</span><span>{d.landline.caller_id}</span>
                <span className="text-muted-foreground">Extension</span><span>{d.landline.extension} {d.landline.has_password ? "· password saved" : "· no password"}</span>
                <span className="text-muted-foreground">Max calls</span><span>{d.landline.max_calls}</span>
                <span className="text-muted-foreground">Status</span><span>{d.landline.enabled ? d.landline.status : "off"}{d.landline.last_error ? ` · ${d.landline.last_error}` : ""}</span>
                <span className="text-muted-foreground">Last tested</span><span>{d.landline.last_tested_at ? new Date(d.landline.last_tested_at).toLocaleString() : "never"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setLine({ extension: d.landline!.extension, password: "", caller_id: d.landline!.caller_id, max_calls: d.landline!.max_calls })}>Edit</Button>
                <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={testLine}>{busy === "test" && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}Test line</Button>
                {agents.length > 0 && (
                  <Select value={d.landline.agent_id ?? undefined} onValueChange={(v) => run("agent", { action: "set_landline_agent", agent_id: v }, "Landline agent changed")}>
                    <SelectTrigger className="h-9 w-56"><SelectValue placeholder="Agent that answers" /></SelectTrigger>
                    <SelectContent>{agents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={Boolean(busy)}
                  onClick={() => confirm(`Remove ${d.landline!.caller_id} from this account?\n\nThis account stops getting and making landline calls right away. The saved SIP password is deleted. The number is then free, and you can add it to any account.`) &&
                    run("remove", { action: "remove_landline" }, "Line removed")}>
                  {busy === "remove" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1.5 h-3.5 w-3.5" />}Remove line</Button>
              </div>
            </div>
          ) : (
            <>
              <LandlineFields value={line ?? { extension: "", password: "", caller_id: "", max_calls: 2 }} onChange={setLine} editing={Boolean(d.landline)} />
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={!line?.extension || !line.caller_id || (!d.landline && !line.password) || Boolean(busy)}
                  onClick={() => run("landline", { action: "set_landline", landline: { ...line!, password: line!.password || undefined, enabled: true } }, "Landline saved").then((ok) => ok && setLine(null))}>Save landline</Button>
                {d.landline && <Button size="sm" variant="ghost" onClick={() => setLine(null)}>Cancel</Button>}
              </div>
            </>
          )}
        </Card>
      )}

      <Card title={<span className="flex items-center gap-2"><KeyRound className="h-4 w-4" />Reset password</span>}>
        <p className="mb-2 text-xs text-muted-foreground">Owner: {d.owner_email ?? "—"}. The new password works immediately; share it with the customer.</p>
        <div className="flex gap-2">
          <Input value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (10+ characters)" />
          <Button variant="outline" size="icon" aria-label="Generate password" onClick={() => setPw(genPassword())}><RefreshCw className="h-4 w-4" /></Button>
          <Button size="sm" className="h-10" disabled={pw.length < 10 || Boolean(busy)} onClick={() => run("pw", { action: "reset_password", password: pw }, "Password reset")}>Set</Button>
        </div>
      </Card>

      <Card title="Cycles & payments">
        {d.cycles.map((c) => (
          <div key={c.id} className="flex justify-between border-b py-1.5 text-xs last:border-0">
            <span>{day(c.starts_at)} → {day(c.ends_at)} · {c.plan?.name ?? "—"} · <span className="capitalize">{c.status === "superseded" ? "renewed" : c.status}</span></span>
            <span className="tabular">{mins(c.wa_call_seconds + c.landline_call_seconds)} · {c.contacts_used} contacts{c.payment_amount_minor != null ? ` · ${lkr(c.payment_amount_minor, c.payment_currency ?? "LKR")} ${c.payment_method ?? ""}${c.payment_reference ? ` (${c.payment_reference})` : ""}` : ""}</span>
          </div>
        ))}
        {d.adjustments.length > 0 && <p className="mt-3 text-xs font-medium">Added minutes / contacts</p>}
        {d.adjustments.map((a) => (
          <div key={a.id} className="flex justify-between border-b py-1.5 text-xs last:border-0">
            <span>{a.kind === "minutes" ? `${a.amount > 0 ? "+" : ""}${Math.round(a.amount / 60)} min` : `${a.amount > 0 ? "+" : ""}${a.amount} contacts`} · {a.note}</span>
            <span className="text-muted-foreground">{day(a.created_at)}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}

// ─────────────────────────────── Switch market ───────────────────────────────

export function SwitchMarketCard({ workspace }: { workspace: { id: string; name: string; market?: string; has_stripe?: boolean } }) {
  const qc = useQueryClient();
  const { data: cfg } = useConfig();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [reason, setReason] = useState("");
  const [pkg, setPkg] = useState("");
  const [busy, setBusy] = useState(false);
  const toLocal = workspace.market !== "local";
  const pkgs = (cfg?.plans ?? []).filter((p) => p.market === "local" && p.active);
  const go = async () => {
    setBusy(true);
    try {
      await adminApi({ action: "set_market", workspace_id: workspace.id, market: toLocal ? "local" : "global", package_id: toLocal ? pkg : undefined, confirm_name: confirmName, reason });
      toast.success(toLocal ? "Moved to local" : "Moved to global"); setOpen(false);
      qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Card title="Market">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">This account is <strong>{workspace.market === "local" ? "local" : "global"}</strong> ({workspace.market === "local" ? "package minutes and contacts, managed by BuildStart" : "credits and self-serve billing"}).</p>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Switch to {toLocal ? "local" : "global"}</Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Switch to {toLocal ? "local" : "global"}</DialogTitle>
            <DialogDescription>{toLocal
              ? "Remaining credits end now (kept in the history). A local cycle starts today on the package you choose. Any Stripe subscription must be cancelled first."
              : "The local cycle ends now and the landline is switched off. The account moves to the Free credit plan and can buy plans itself."}</DialogDescription>
          </DialogHeader>
          {toLocal && (
            <Select value={pkg} onValueChange={setPkg}><SelectTrigger><SelectValue placeholder="Local package" /></SelectTrigger><SelectContent>{pkgs.map((p) => <SelectItem key={p.id} value={p.id!}>{p.name}</SelectItem>)}</SelectContent></Select>
          )}
          <Input placeholder="Reason (shown in audit)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Input placeholder={`Type “${workspace.name}” to confirm`} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={busy || confirmName.trim() !== workspace.name || reason.trim().length < 3 || (toLocal && !pkg)} onClick={go}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Switch</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
