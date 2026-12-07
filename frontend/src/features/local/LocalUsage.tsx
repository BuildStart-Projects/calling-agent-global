// Local packages (reports/LOCAL_INTEGRATION.md §8): minutes + WhatsApp contacts instead of credits.
// Shown only when workspace.market === "local"; global accounts never render these.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Clock, Loader2, Phone, PhoneCall, Users } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useAuth, type LocalUsage } from "@/features/auth/AuthProvider";
import { callFunction, supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { minutes, renewDay } from "./format";


function Meter({ used, limit, className }: { used: number; limit: number; className?: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className={cn("h-full rounded-full", pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-warning" : "bg-brand-500")} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Minutes + contacts block used by the pill popover, dashboard and usage page. */
export function LocalUsageBreakdown({ s, compact = false }: { s: LocalUsage; compact?: boolean }) {
  if (!s.active) {
    return <p className="text-sm text-muted-foreground">Your package ended on {renewDay(s.last_ends_at)}. Contact BuildStart to renew it.</p>;
  }
  return (
    <div className={cn("space-y-4", compact && "space-y-3")}>
      <div>
        <div className="flex items-baseline justify-between text-sm">
          <span className="flex items-center gap-1.5 font-medium"><PhoneCall className="h-4 w-4 text-muted-foreground" />Call minutes</span>
          <span className="tabular"><strong>{minutes(s.call_seconds_remaining)}</strong> <span className="text-muted-foreground">left of {minutes(s.call_seconds_limit)}</span></span>
        </div>
        <Meter className="mt-2" used={s.call_seconds_used ?? 0} limit={s.call_seconds_limit ?? 0} />
        <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          <span>WhatsApp calls: <span className="tabular text-foreground">{minutes(s.wa_call_seconds, "ceil")}</span></span>
          {s.landline && <span>Landline calls: <span className="tabular text-foreground">{minutes(s.landline_call_seconds, "ceil")}</span></span>}
        </div>
        {(s.extra_call_seconds ?? 0) > 0 && <p className="mt-1 text-xs text-muted-foreground">Includes +{minutes(s.extra_call_seconds)} added, expires {renewDay(s.ends_at)}</p>}
      </div>
      <div>
        <div className="flex items-baseline justify-between text-sm">
          <span className="flex items-center gap-1.5 font-medium"><Users className="h-4 w-4 text-muted-foreground" />WhatsApp contacts</span>
          <span className="tabular"><strong>{(s.contacts_remaining ?? 0).toLocaleString()}</strong> <span className="text-muted-foreground">left of {(s.contacts_limit ?? 0).toLocaleString()}</span></span>
        </div>
        <Meter className="mt-2" used={s.contacts_used ?? 0} limit={s.contacts_limit ?? 0} />
        {(s.extra_contacts ?? 0) > 0 && <p className="mt-1 text-xs text-muted-foreground">Includes +{s.extra_contacts} added, expires {renewDay(s.ends_at)}</p>}
      </div>
    </div>
  );
}

/** Top-bar pill: minutes and contacts left, renewal day. Replaces the credits pill for local accounts. */
export function LocalUsagePill({ className }: { className?: string }) {
  const { local } = useAuth();
  if (!local) return null;
  const low = !local.active || local.calling_blocked || local.contacts_exhausted;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium tabular transition-colors hover:bg-accent", low && "border-warning/40 text-warning", className)}
          aria-label="Package usage">
          <Clock className={cn("h-4 w-4", low ? "text-warning" : "text-brand-500")} />
          {local.active ? minutes(local.call_seconds_remaining) : "Package ended"}
          {local.active && <span className="hidden text-muted-foreground sm:inline">· {local.contacts_remaining} contacts</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{local.plan_name ?? "Your package"}</p>
        {local.active && <p className="mb-3 text-sm text-muted-foreground">Renews on {renewDay(local.ends_at)}</p>}
        <LocalUsageBreakdown s={local} compact />
        <Link to="/app/usage" className="mt-3 block text-center text-xs text-muted-foreground hover:text-foreground">View usage →</Link>
      </PopoverContent>
    </Popover>
  );
}

/** Dashboard card: usage this cycle. */
export function LocalUsageWidget() {
  const { local } = useAuth();
  if (!local) return null;
  return (
    <div className="surface p-5">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Usage this cycle</p>
        {local.active && <span className="text-xs text-muted-foreground">Renews on {renewDay(local.ends_at)} · {local.days_left} days left</span>}
      </div>
      <LocalUsageBreakdown s={local} />
    </div>
  );
}

type MyLandline = { workspace_id: string; agent_id: string | null; caller_id: string; max_calls: number; enabled: boolean; status: string };

/** Dashboard card for packages with landline (D26): the number customers see, status, and which agent answers. */
export function LandlineCard() {
  const { workspace, local, role } = useAuth();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const { data } = useQuery({
    queryKey: ["my-landline", workspace?.id],
    enabled: Boolean(workspace?.id && local?.landline),
    queryFn: async () => {
      const [l, a] = await Promise.all([
        supabase.from("my_landline").select("*").eq("workspace_id", workspace!.id).maybeSingle(),
        supabase.from("agents").select("id,name,status").eq("workspace_id", workspace!.id).order("created_at"),
      ]);
      return { line: l.data as MyLandline | null, agents: (a.data ?? []) as Array<{ id: string; name: string; status: string }> };
    },
  });
  if (!local?.landline || !data?.line) return null;
  const { line, agents } = data;
  const status = !line.enabled ? "Off" : line.status === "registered" ? "Connected" : line.status === "error" ? "Error" : "Not connected";
  const change = async (agentId: string) => {
    setSaving(true);
    const { error } = await supabase.rpc("set_landline_agent", { p_agent: agentId });
    setSaving(false);
    if (error) return toast.error("Couldn't change the agent. Please try again.");
    toast.success("Landline agent updated");
    qc.invalidateQueries({ queryKey: ["my-landline"] });
  };
  // The landline's agent can go live without WhatsApp (it answers the landline).
  const lineAgent = agents.find((a) => a.id === line.agent_id);
  const goLive = async () => {
    if (!lineAgent) return;
    setSaving(true);
    try {
      await callFunction("agent-control", { agent_id: lineAgent.id, action: lineAgent.status === "paused" ? "resume" : "go_live" });
      toast.success(`${lineAgent.name} is live on your landline`);
      qc.invalidateQueries({ queryKey: ["my-landline"] });
      qc.invalidateQueries({ queryKey: ["agents"] });
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };
  return (
    <div className="surface p-5">
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><Phone className="h-4 w-4" />Your landline</p>
      <p className="mt-2 font-display text-2xl font-semibold tabular">{line.caller_id}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <span className="text-muted-foreground">Status</span>
        <span className={cn(status === "Connected" ? "text-success" : status === "Error" ? "text-destructive" : "text-muted-foreground")}>{status}</span>
        <span className="text-muted-foreground">Calls at the same time</span><span className="tabular">{line.max_calls}</span>
        <span className="text-muted-foreground">Answered by</span>
        {agents.length > 1 && (role === "owner" || role === "admin") ? (
          <Select value={line.agent_id ?? undefined} onValueChange={change} disabled={saving}>
            <SelectTrigger className="h-8"><SelectValue placeholder="Choose agent" /></SelectTrigger>
            <SelectContent>{agents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
          </Select>
        ) : <span>{lineAgent?.name ?? "No agent yet"}</span>}
      </div>
      {lineAgent && lineAgent.status !== "live" && (role === "owner" || role === "admin") && (
        lineAgent.status === "draft"
          ? <p className="mt-3 text-xs text-muted-foreground">Finish setting up {lineAgent.name}, then put it live to answer the landline.</p>
          : <div className="mt-3 flex items-center gap-3">
              <Button size="sm" onClick={goLive} disabled={saving}>{saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}Go live on landline</Button>
              <span className="text-xs text-muted-foreground">{lineAgent.name} is {lineAgent.status === "paused" ? "paused" : "not live yet"}, so landline calls just ring.</span>
            </div>
      )}
    </div>
  );
}

/** Thin banner: renewal soon, package ended, minutes used up, contact limit reached. */
export function LocalBanner() {
  const { local } = useAuth();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem("bs.localBanner") ?? "");
  if (!local) return null;
  let key = ""; let danger = false; let text = "";
  if (!local.active) { key = "ended"; danger = true; text = "Your package has ended. Your agents are paused until it's renewed. Contact BuildStart to renew."; }
  else if (local.calling_blocked) { key = `min-${local.cycle_id}`; danger = true; text = "You've used all your call minutes. Your agent won't answer calls until more minutes are added or your package renews. Messages still work."; }
  else if (local.contacts_exhausted) { key = `con-${local.cycle_id}`; text = "You've reached your WhatsApp contact limit. New customers get a short \"we'll get back to you\" message. Contact BuildStart to add more."; }
  else if ((local.days_left ?? 99) <= 3) { key = `ren-${local.cycle_id}`; text = `Your package renews on ${renewDay(local.ends_at)}. Your agents pause at 00:00 that day unless it's renewed.`; }
  if (!key || (key === hidden && !danger)) return null;
  return (
    <div role="status" className={danger ? "border-b border-destructive/30 bg-destructive/10" : "border-b border-warning/30 bg-warning/10"}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:px-6">
        {danger ? <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" /> : <CalendarClock className="h-4 w-4 shrink-0 text-warning" />}
        <span className="flex-1">{text}</span>
        <Button size="sm" variant="outline" asChild className="h-7"><Link to="/app/usage">View usage</Link></Button>
        {!danger && <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => { sessionStorage.setItem("bs.localBanner", key); setHidden(key); }}>Dismiss</button>}
      </div>
    </div>
  );
}

/** Once per session when the package has ended (D11): agents are paused until renewal. */
export function LocalEndedModal() {
  const { local } = useAuth();
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem("bs.localEnded") === "1");
  const open = Boolean(local && !local.active) && !dismissed;
  const close = () => { sessionStorage.setItem("bs.localEnded", "1"); setDismissed(true); };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Your package has ended</DialogTitle>
          <DialogDescription>Your calling and messaging agents are paused until your package is renewed. Contact BuildStart to renew it.</DialogDescription>
        </DialogHeader>
        <DialogFooter><Button onClick={close}>OK</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
