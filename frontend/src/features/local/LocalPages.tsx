// Usage and Billing pages for local accounts (reports/LOCAL_INTEGRATION.md §8). Global accounts never see these.
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Mail, MessageCircle } from "lucide-react";
import { PageBody, PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthProvider";
import { useSupportContacts } from "@/features/account/AccountGuards";
import { supabase } from "@/lib/supabase";
import { LandlineCard, LocalUsageBreakdown } from "./LocalUsage";
import { minutes, renewDay } from "./format";

type CycleRow = { id: string; starts_at: string; ends_at: string; status: string; limits: Record<string, number>;
  wa_call_seconds: number; landline_call_seconds: number; contacts_used: number; extra_call_seconds: number; extra_contacts: number };

function useCycles() {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: ["local-cycles", workspace?.id],
    enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const { data } = await supabase.from("local_cycles")
        .select("id,starts_at,ends_at,status,limits,wa_call_seconds,landline_call_seconds,contacts_used,extra_call_seconds,extra_contacts")
        .eq("workspace_id", workspace!.id).order("starts_at", { ascending: false }).limit(12);
      return (data ?? []) as CycleRow[];
    },
  });
}

export function LocalUsagePage() {
  const { local } = useAuth();
  const { data: cycles } = useCycles();
  return (
    <>
      <PageHeader title="Usage" description="Call minutes and WhatsApp contacts in your package. Chats are kept for 90 days." />
      <PageBody>
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="surface p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">{local?.plan_name ?? "Your package"}</h2>
              {local?.active && <span className="text-sm text-muted-foreground">{renewDay(local.starts_at)} – renews on {renewDay(local.ends_at)} ({local.days_left} days left)</span>}
            </div>
            {local && <LocalUsageBreakdown s={local} />}
            <p className="mt-4 text-xs text-muted-foreground">
              A contact counts the first time we send them a WhatsApp message in a cycle. Calls are counted by the second, WhatsApp and landline together.
            </p>
          </div>
          <LandlineCard />
        </div>

        <div className="surface mt-6 overflow-hidden">
          <h2 className="border-b px-4 py-3 font-semibold">Past cycles</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr><th className="px-4 py-2">Cycle</th><th className="px-4 py-2">Minutes used</th><th className="px-4 py-2">Contacts used</th><th className="px-4 py-2">Status</th></tr>
              </thead>
              <tbody>
                {(cycles ?? []).map((c) => {
                  const limitS = (c.limits?.call_minutes ?? 0) * 60 + c.extra_call_seconds;
                  return (
                    <tr key={c.id} className="border-t">
                      <td className="px-4 py-2 tabular">{format(new Date(c.starts_at), "d MMM yyyy")} – {format(new Date(c.ends_at), "d MMM yyyy")}</td>
                      <td className="px-4 py-2 tabular">{minutes(c.wa_call_seconds + c.landline_call_seconds, "ceil")} / {minutes(limitS)}</td>
                      <td className="px-4 py-2 tabular">{c.contacts_used} / {(c.limits?.wa_contacts ?? 0) + c.extra_contacts}</td>
                      <td className="px-4 py-2 capitalize text-muted-foreground">{c.status === "superseded" ? "renewed" : c.status}</td>
                    </tr>
                  );
                })}
                {!cycles?.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">No cycles yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </PageBody>
    </>
  );
}

export function LocalBillingPage() {
  const { local } = useAuth();
  const { data: support } = useSupportContacts();
  const s = support as { email?: string; priority_whatsapp?: string | null } | undefined;
  return (
    <>
      <PageHeader title="Package" description="Your package is managed by BuildStart." />
      <PageBody>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="surface p-5">
            <p className="text-sm text-muted-foreground">Current package</p>
            <p className="mt-1 font-display text-2xl font-semibold">{local?.plan_name ?? "—"}</p>
            {local?.active ? (
              <p className="mt-1 text-sm text-muted-foreground">Renews on {renewDay(local.ends_at)}. Your agents pause at 00:00 that day unless it's renewed.</p>
            ) : (
              <p className="mt-1 text-sm text-destructive">Your package has ended. Your agents are paused until it's renewed.</p>
            )}
            <div className="mt-5">{local && <LocalUsageBreakdown s={local} />}</div>
          </div>
          <div className="surface p-5">
            <h2 className="font-semibold">Renew or change your package</h2>
            <p className="mt-1 text-sm text-muted-foreground">Contact BuildStart to renew, change your package, or add more minutes or contacts.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {s?.priority_whatsapp && <Button asChild><a href={`https://wa.me/${String(s.priority_whatsapp).replace(/\D/g, "")}`} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 h-4 w-4" />WhatsApp us</a></Button>}
              <Button variant="outline" asChild><a href={`mailto:${s?.email ?? "hello@buildstart.io"}`}><Mail className="mr-2 h-4 w-4" />Email us</a></Button>
            </div>
          </div>
        </div>
      </PageBody>
    </>
  );
}
