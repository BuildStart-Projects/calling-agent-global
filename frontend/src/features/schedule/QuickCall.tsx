// "Quick test call": one number, called right away.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, PhoneOutgoing } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { schedule, useQuickCalls, type Channel } from "./api";
import { StatusChip } from "./status";

export function QuickCall({ agentId, channel, disabled }: { agentId: string; channel: Channel; disabled: boolean }) {
  const qc = useQueryClient(), { data } = useQuickCalls(agentId);
  const [phone, setPhone] = useState(""), [busy, setBusy] = useState(false);
  const call = async () => {
    if (busy || !phone.trim()) return;
    setBusy(true);
    try {
      const r = await schedule<{ phone: string }>({ action: "call_now", agent_id: agentId, channel, phone: phone.trim() });
      toast.success(`Calling ${r.phone}`);
      setPhone("");
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ["quick-calls", agentId] });
  };
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"><PhoneOutgoing className="h-5 w-5" /></span>
        <div><h2 className="font-semibold">Quick test call</h2><p className="text-xs text-muted-foreground">She calls this number right away.</p></div>
      </div>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void call(); }}>
        <Label htmlFor="quick-number" className="sr-only">Number to call</Label>
        <Input id="quick-number" type="tel" inputMode="tel" autoComplete="off" className="tabular min-w-0" placeholder="077 123 4567" value={phone} disabled={disabled} onChange={(e) => setPhone(e.target.value)} />
        <Button type="submit" disabled={disabled || busy || !phone.trim()}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Call</Button>
      </form>
      {Boolean(data?.length) && (
        <ul className="mt-4 space-y-2.5 border-t pt-4" aria-label="Last test calls">
          {data!.map((n) => (
            <li key={n.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {n.call_id ? <Link to={`/app/calls?open=${n.call_id}`} className="tabular hover:underline">{n.phone_e164}</Link> : <span className="tabular">{n.phone_e164}</span>}
                {n.note && <span className="block truncate text-xs text-muted-foreground" title={n.note}>{n.note}</span>}
              </span>
              <StatusChip status={n.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
