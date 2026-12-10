import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellRing, Loader2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";
import { cn } from "@/lib/utils";

/** "Owner's contact number": where "customer wants a person" WhatsApp alerts go, for every agent and every call. */
export function OwnerContactButton() {
  const { workspace, role, refresh } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const canEdit = role === "owner" || role === "admin";

  const { data: agents } = useQuery({
    queryKey: ["owner-contact-agents", workspace?.id],
    enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const { data } = await supabase.from("agents").select("id,wa_status,handoff_phone_e164").eq("workspace_id", workspace!.id);
      return (data ?? []) as Array<{ id: string; wa_status: string; handoff_phone_e164: string | null }>;
    },
  });
  // The account-wide number; older accounts may only have a number set on an agent during setup.
  const saved = workspace?.owner_phone_e164 ?? agents?.find((a) => a.handoff_phone_e164)?.handoff_phone_e164 ?? null;
  const noWhatsApp = agents !== undefined && !agents.some((a) => a.wa_status === "connected");

  useEffect(() => {
    if (open) setPhone(saved ? parsePhoneNumberFromString(saved)?.formatInternational() ?? saved : "");
  }, [open, saved]);

  const parsed = parsePhoneNumberFromString(phone, (workspace?.country ?? undefined) as CountryCode | undefined);
  const valid = Boolean(parsed?.isValid());

  const save = async () => {
    if (!valid || !workspace) return toast.error("Enter a valid phone number with country code.");
    setSaving(true);
    const { error } = await supabase.rpc("set_owner_contact", { p_workspace: workspace.id, p_phone: parsed!.number });
    setSaving(false);
    if (error) {
      return toast.error(error.message.includes("same_as_agent_number")
        ? "Use a different number from your agent's WhatsApp number. The alert is sent from that number."
        : "Couldn't save the number. Please try again.");
    }
    toast.success("Owner's contact number saved");
    setOpen(false);
    refresh();
    qc.invalidateQueries({ queryKey: ["owner-contact-agents"] });
    qc.invalidateQueries({ queryKey: ["knowledge"] });
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} className={cn(!saved && "border-warning/50 text-warning hover:text-warning")}>
        {saved ? <UserRound className="mr-1.5 h-4 w-4" /> : <AlertTriangle className="mr-1.5 h-4 w-4" />}
        Owner's contact no.{saved ? <span className="ml-1.5 tabular text-muted-foreground">{parsePhoneNumberFromString(saved)?.formatInternational() ?? saved}</span> : ": add"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Owner's contact number</DialogTitle>
            <DialogDescription>
              If a caller asks to talk to a real person, your agent tells them someone from your team will contact them soon.
              We then send a WhatsApp message to this number with the customer's name, number and a short summary of the call,
              so you can call them back quickly.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-3 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
              <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-info" />
              <span>It works on every call: inbound and campaign calls, WhatsApp and landline, for all your agents. We only use this number for these alerts.</span>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="owner-phone">Your WhatsApp number</Label>
              <Input id="owner-phone" className="h-11 tabular" value={phone} placeholder="+94 77 123 4567" inputMode="tel" autoComplete="tel" disabled={!canEdit}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s().-]/g, "").slice(0, 32))}
                onBlur={() => { if (parsed?.isValid()) setPhone(parsed.formatInternational()); }}
                onKeyDown={(e) => { if (e.key === "Enter" && valid && canEdit) save(); }} />
              <p className="text-xs text-muted-foreground">
                {!canEdit ? "Only the account owner or an admin can change this."
                  : phone && !valid ? "That doesn't look like a complete number yet."
                  : "Use a number with WhatsApp that's different from your agent's WhatsApp number."}
              </p>
            </div>
            {noWhatsApp && (
              <p className="flex gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                Alerts are sent from your connected WhatsApp number. Connect WhatsApp on an agent so we can send them.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            {canEdit && <Button onClick={save} disabled={saving || !valid}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save number</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
