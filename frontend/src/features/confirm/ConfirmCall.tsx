// Confirmation calls UI: status badge, "Confirm by call" per booking/order, "Confirm all by call", and the automatic
// day-before switch for booking agents. Backed by the confirmation-calls Edge Function and confirmation-dispatcher.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, PhoneCall, PhoneForwarded, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { callFunction, supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type Kind = "booking" | "order";

const STATUS: Record<string, { label: string; cls: string }> = {
  queued: { label: "Call queued", cls: "bg-info/10 text-info" },
  calling: { label: "Calling now", cls: "bg-success/10 text-success" },
  confirmed: { label: "Confirmed by customer", cls: "bg-success/10 text-success" },
  rescheduled: { label: "Moved by customer", cls: "bg-info/10 text-info" },
  cancelled: { label: "Cancelled by customer", cls: "bg-destructive/10 text-destructive" },
  changes_requested: { label: "Changes requested", cls: "bg-warning/10 text-warning" },
  wrong_number: { label: "Wrong number", cls: "bg-destructive/10 text-destructive" },
  no_answer: { label: "No answer", cls: "bg-muted text-muted-foreground" },
  unclear: { label: "Check the call", cls: "bg-warning/10 text-warning" },
  failed: { label: "Couldn't call", cls: "bg-destructive/10 text-destructive" },
};

/** The latest confirmation-call state of a booking/order (nothing when never called or stopped). */
export function ConfirmStatusBadge({ status, confirmedAt, className }: { status?: string | null; confirmedAt?: string | null; className?: string }) {
  const s = status && STATUS[status] ? STATUS[status] : confirmedAt ? STATUS.confirmed : null;
  if (!s) return null;
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium", s.cls, className)}>
    {status === "calling" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}{s.label}
  </span>;
}

/** "Confirm by call" for one booking/order (or "Stop" while it's queued). */
export function ConfirmByCallButton({ kind, id, status, confirmedAt, size = "sm", className }: { kind: Kind; id: string; status?: string | null; confirmedAt?: string | null; size?: "sm" | "default"; className?: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (action: "enqueue" | "cancel") => {
    setBusy(true);
    try {
      await callFunction("confirmation-calls", { action, kind, id });
      toast.success(action === "enqueue" ? "Call queued. Your agent will call during calling hours." : "Call stopped");
      qc.invalidateQueries({ queryKey: [kind === "booking" ? "bookings" : "orders"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const stop = (e: React.MouseEvent) => { e.stopPropagation(); run("cancel"); };
  const start = (e: React.MouseEvent) => { e.stopPropagation(); run("enqueue"); };
  if (status === "calling") return <Button size={size} variant="outline" disabled className={className}><PhoneCall className="mr-1.5 h-3.5 w-3.5 animate-pulse" />Calling…</Button>;
  if (status === "queued") return <Button size={size} variant="outline" onClick={stop} disabled={busy} className={className}>{busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Square className="mr-1.5 h-3 w-3" />}Stop call</Button>;
  if (confirmedAt) return null;
  return <Button size={size} variant="outline" onClick={start} disabled={busy} className={className}>{busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <PhoneForwarded className="mr-1.5 h-3.5 w-3.5" />}{status && ["no_answer", "unclear", "failed"].includes(status) ? "Call again" : "Confirm by call"}</Button>;
}

/** "Confirm all by call": queues every unconfirmed booking (next 7 days) / new order (last 7 days). */
export function ConfirmAllButton({ kind, agentId, queuedCount = 0 }: { kind: Kind; agentId?: string; queuedCount?: number }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<{ count: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const noun = kind === "booking" ? "bookings" : "orders";
  const show = async () => {
    setOpen(true); setPreview(null);
    try { setPreview(await callFunction<{ count: number }>("confirmation-calls", { action: "preview_all", kind, agent_id: agentId })); }
    catch (e) { toast.error((e as Error).message); setOpen(false); }
  };
  const go = async (action: "enqueue_all" | "cancel_all") => {
    setBusy(true);
    try {
      const r = await callFunction<{ queued?: number; stopped?: number }>("confirmation-calls", { action, kind, agent_id: agentId });
      toast.success(action === "enqueue_all" ? `${r.queued ?? 0} calls queued` : `${r.stopped ?? 0} queued calls stopped`);
      qc.invalidateQueries({ queryKey: [noun] });
      setOpen(false);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <Button size="sm" variant="outline" onClick={show}><PhoneForwarded className="mr-1.5 h-4 w-4" />Confirm all by call</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm all by call</DialogTitle>
            <DialogDescription>
              Your agent calls each customer with the full {kind === "booking" ? "booking" : "order"} details and asks them to confirm.
              If they confirm, it's marked confirmed. If they cancel, it's cancelled.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1.5 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
            <li>{kind === "booking" ? "Unconfirmed bookings in the next 7 days, soonest first." : "New orders from the last 7 days, oldest first."}</li>
            <li>One call at a time, between calling hours, without overlapping your campaigns.</li>
            <li>No answer: we try again up to 3 times.</li>
            <li>It calls on the same line the customer last called you on.</li>
          </ul>
          <p className="text-sm">
            {preview === null ? <Loader2 className="inline h-4 w-4 animate-spin" /> : preview.count
              ? <><b>{preview.count}</b> {preview.count === 1 ? noun.slice(0, -1) : noun} to call.</>
              : <>Nothing to call right now. Everything is confirmed or already queued.</>}
          </p>
          <DialogFooter className="gap-2 sm:justify-between">
            {queuedCount > 0 ? <Button variant="ghost" className="text-destructive" onClick={() => go("cancel_all")} disabled={busy}>Stop {queuedCount} queued</Button> : <span />}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
              <Button onClick={() => go("enqueue_all")} disabled={busy || !preview?.count}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Start calls</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Booking agents: call customers automatically the day before (09:00–18:00 business time). */
export function AutoConfirmSwitch({ agentId, value, onChanged }: { agentId: string; value: boolean; onChanged?: () => void }) {
  const [on, setOn] = useState(value);
  const [busy, setBusy] = useState(false);
  const change = async (v: boolean) => {
    setBusy(true); setOn(v);
    const { error } = await supabase.from("booking_settings").update({ auto_confirm_calls: v }).eq("agent_id", agentId);
    setBusy(false);
    if (error) { setOn(!v); return toast.error("Couldn't save. Please try again."); }
    toast.success(v ? "Your agent will call to confirm the day before" : "Automatic confirmation calls are off");
    onChanged?.();
  };
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground" title="Your agent calls each customer the day before their booking, between 9 AM and 6 PM, to confirm it.">
      <Switch checked={on} onCheckedChange={change} disabled={busy} aria-label="Confirm by call the day before" />
      <span className="hidden sm:inline">Confirm by call the day before</span><span className="sm:hidden">Auto-confirm</span>
    </label>
  );
}
