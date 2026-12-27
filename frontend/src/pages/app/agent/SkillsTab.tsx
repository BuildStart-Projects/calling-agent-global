// The skill map, and below it the cards of the box that is selected.
import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2, MoreHorizontal, Sparkles } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import type { AgentSummary } from "@/features/agents/useAgents";
import { useSkillActions, type AgentSetup } from "@/features/agents/useAgentSetup";
import { cardGroups, cardOfPath, type OpenCard } from "@/features/knowledge/cards";
import { CardRow } from "@/features/knowledge/KnowledgePanel";
import { savedToast } from "@/features/knowledge/useChanges";
import type { Knowledge } from "@/features/knowledge/useAgentKnowledge";
import { AGENT_BOX, SkillMap } from "@/features/skills/SkillMap";
import { MainSkillDialog } from "@/features/skills/MainSkillDialog";
import { SkillChatSheet } from "@/features/skills/SkillChatSheet";
import { SKILLS, helpersFor, skillMeta } from "@/features/skills/meta";

export function SkillsTab({ agent, data, k, canChange, onCard, onAdd }: { agent: AgentSummary; data: AgentSetup | undefined; k: Knowledge | undefined; canChange: boolean; onCard: (o: OpenCard) => void; onAdd: (skill: string) => void }) {
  const qc = useQueryClient(), actions = useSkillActions(agent.id), [params, setParams] = useSearchParams();
  const [ask, setAsk] = useState<string | null>(null), [off, setOff] = useState<string | null>(null), [main, setMain] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [patched, setPatched] = useState<Record<string, number>>({});
  const onPatched = useCallback((p: Record<string, number>) => setPatched(p), []);
  if (!data || !k) return <div className="space-y-4"><Skeleton className="h-72 rounded-3xl" /><Skeleton className="h-40 rounded-2xl" /></div>;

  const used = data.skills.filter((s) => s.state !== "off"), mainKey = used.find((s) => s.role === "main")?.key ?? "";
  const sel = params.get("sel"), selected = sel === AGENT_BOX || used.some((s) => s.key === sel) ? sel! : mainKey;
  const skill = used.find((s) => s.key === selected), meta = skill ? skillMeta(skill.key) : null;
  const groups = cardGroups(k, data.skills, data.setup, true), cards = groups.filter((g) => (skill ? g.key === skill.key : !g.skill)).flatMap((g) => g.cards);
  const canAdd = canChange && helpersFor(mainKey).some((h) => !used.some((s) => s.key === h.key));
  const select = (key: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("sel", key); return n; }, { replace: true });
  const flash = (card: string) => Math.max(0, ...Object.entries(patched).filter(([p]) => cardOfPath(p) === card).map(([, t]) => t));
  const turnOff = async () => {
    setBusy(true);
    try { const r = await actions.turnOff(off!); savedToast(qc, agent.id, `${skillMeta(off!).name} is off`, r.change_id, r.live); setOff(null); select(mainKey); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <SkillMap name={k.blueprint.business?.name || agent.name} skills={data.skills} selected={selected} onSelect={select} onAdd={() => onAdd("")} canAdd={canAdd}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{skill ? `${skill.name}: what she knows` : "What every skill uses"}</h2>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {skill?.state === "setting_up" && canChange && <Button size="sm" onClick={() => onAdd(skill.key)}>{skill.missing.length ? "Finish setup" : "Turn on"}</Button>}
            {skill ? <Button size="sm" variant="outline" onClick={() => setAsk(skill.key)}><Sparkles className="mr-1.5 h-3.5 w-3.5" />Ask AI about {skill.name}</Button>
              : <Button size="sm" variant="outline" asChild><Link to={`/app/agents/${agent.id}/knowledge`}><Sparkles className="mr-1.5 h-3.5 w-3.5" />Ask AI</Link></Button>}
            {meta && <Link to={`${meta.results.to}?agent=${agent.id}`} className="px-1 text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">{meta.results.label} →</Link>}
            {skill?.role === "helper" && canChange && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`More for ${skill.name}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {meta?.main && <DropdownMenuItem onClick={() => setMain(skill.key)}>Make this the main skill</DropdownMenuItem>}
                  <DropdownMenuItem onClick={() => setOff(skill.key)}>{skill.state === "setting_up" ? "Remove" : "Switch off"}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {skill?.role === "main" && canChange && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`More for ${skill.name}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">{SKILLS.filter((x) => x.main && x.key !== mainKey).map((x) => <DropdownMenuItem key={x.key} onClick={() => setMain(x.key)}>Make {x.name} the main skill</DropdownMenuItem>)}</DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map((c) => <CardRow key={c.id} c={c} boxed flash={flash(c.open.card)} onOpen={onCard} />)}</div>
      </SkillMap>
      <SkillChatSheet agentId={agent.id} skill={ask} onClose={() => setAsk(null)} onPatched={onPatched} />
      <MainSkillDialog agentId={agent.id} live={agent.status === "live"} to={main} from={mainKey} onClose={() => setMain(null)} />
      <AlertDialog open={Boolean(off)} onOpenChange={(o) => !o && !busy && setOff(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{used.find((s) => s.key === off)?.state === "setting_up" ? `Remove ${skillMeta(off ?? "").name}?` : `Switch off ${skillMeta(off ?? "").name}?`}</AlertDialogTitle>
            <AlertDialogDescription>{used.find((s) => s.key === off)?.state === "setting_up" ? "She hasn't used it yet. What you filled in is kept." : `She stops taking new ${skillMeta(off ?? "").name.toLowerCase()}, and confirmation calls that are waiting are cancelled. Everything you have stays in the list, and you can switch it on again.`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><Button onClick={() => void turnOff()} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{used.find((s) => s.key === off)?.state === "setting_up" ? "Remove" : "Switch off"}</Button></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
