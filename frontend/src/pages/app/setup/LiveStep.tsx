// Step 5: a final check with "Fix" buttons, then the QR code and Go live. Only the business part and the main skill can
// stop it; the server checks the same.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { SetupShell, setupPath } from "@/features/setup/SetupShell";
import { ConnectPanel } from "@/features/setup/ConnectPanel";
import { useCatalogs, useChannelConfigs } from "@/features/setup/hooks";
import { LoadError } from "@/components/common/LoadError";
import { useAgentSetup } from "@/features/agents/useAgentSetup";
import { useAgentKnowledge } from "@/features/knowledge/useAgentKnowledge";
import { CardSheet } from "@/features/knowledge/CardSheet";
import type { CardId, OpenCard } from "@/features/knowledge/cards";

export default function LiveStep() {
  const { id = "" } = useParams();
  const { data, isError, refetch } = useAgentSetup(id), { data: k } = useAgentKnowledge(id), { data: cfg } = useChannelConfigs(id), { data: catalogs } = useCatalogs();
  const [open, setOpen] = useState<OpenCard | null>(null);
  const live = k?.agent.status === "live";
  const voice = catalogs?.voices.find((v) => v.name === cfg?.calling?.voice_name)?.display_name, language = catalogs?.languages.find((l) => l.code === cfg?.calling?.language)?.label;
  const blocking = data?.setup.blocking ?? [];
  const rows = data ? [
    ...data.setup.groups.filter((g) => g.key !== "handoff").map((g) => {
      const missing = g.items.filter((i) => i.required && !i.done), helper = g.role === "helper";
      return {
        key: g.key, ok: !missing.length, text: missing.length ? `${g.name}: ${missing.map((m) => m.label).join(" and ")} missing` : g.name,
        note: missing.length ? (helper ? `${g.name} stays off until it's ready. She can go live without it.` : "She needs this before she can go live.") : null, soft: helper,
        fix: missing[0] ? () => setOpen({ card: missing[0]!.card as CardId, skill: g.role ? g.key : null }) : null,
      };
    }),
    { key: "handoff", ok: Boolean(k?.agent.handoff_phone_e164), text: k?.agent.handoff_phone_e164 ? "Alerts when a customer wants a person" : "No number for alerts when a customer wants a person", note: null, soft: true, fix: k?.agent.handoff_phone_e164 ? null : () => setOpen({ card: "handoff" }) },
  ] : [];
  return (
    <SetupShell agentId={id} step="live" title={live ? "She's live" : "Ready to go live?"} description={live ? "You can change anything from her page." : "A last look, then link the WhatsApp number your customers already use."} done={live}>
      {!data && isError ? <LoadError what="the check" onRetry={() => void refetch()} /> : !data ? <Skeleton className="h-40 rounded-2xl" /> : (
        <ul className="divide-y rounded-2xl border bg-card">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center gap-3 px-4 py-3">
              {r.ok ? <CheckCircle2 className="h-5 w-5 shrink-0 text-brand-500" /> : <AlertCircle className={cn("h-5 w-5 shrink-0", r.soft ? "text-warning" : "text-destructive")} />}
              <div className="min-w-0 flex-1"><p className="text-sm font-medium first-letter:uppercase">{r.text}</p>{r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}</div>
              {r.fix && <Button size="sm" variant="outline" onClick={r.fix}>Fix</Button>}
            </li>
          ))}
          <li className="flex items-center gap-3 px-4 py-3">
            {voice ? <CheckCircle2 className="h-5 w-5 shrink-0 text-brand-500" /> : <AlertCircle className="h-5 w-5 shrink-0 text-warning" />}
            <p className="flex-1 text-sm font-medium">{voice ? `Voice: ${[voice, language].filter(Boolean).join(", ")}` : "No voice chosen yet"}</p>
            {!voice && <Button size="sm" variant="outline" asChild><Link to={setupPath(id, "voice")}>Fix</Link></Button>}
          </li>
        </ul>
      )}
      <div className="mt-8"><ConnectPanel agentId={id} blocked={blocking.length ? `First add ${blocking.map((m) => m.label).join(" and ")}.` : null} /></div>
      <CardSheet k={k} skills={data?.skills ?? []} open={open} onClose={() => setOpen(null)} />
    </SetupShell>
  );
}
