// Adding a skill in three small steps: what she'll do, what she needs, turn on. Until it is on, nothing changes for callers.
import { useState } from "react";
import { ArrowRight, Check, CheckCircle2, Circle, Loader2, MessageCircle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { minutesFor, useSkillActions, type AgentSetup } from "@/features/agents/useAgentSetup";
import { savedToast } from "@/features/knowledge/useChanges";
import type { CardId, OpenCard } from "@/features/knowledge/cards";
import { SkillChat } from "./SkillChatSheet";
import { SKILLS, helpersFor, skillMeta } from "./meta";

/** `skill` "": choose one first. */
export function AddSkillSheet({ agentId, live, data, skill, onSkill, onClose, onCard }: { agentId: string; live: boolean; data: AgentSetup; skill: string | null; onSkill: (k: string) => void; onClose: () => void; onCard: (o: OpenCard) => void }) {
  const qc = useQueryClient(), actions = useSkillActions(agentId);
  const [busy, setBusy] = useState(false), [chat, setChat] = useState(false);
  const main = data.skills.find((s) => s.role === "main")?.key ?? "", row = data.skills.find((s) => s.key === skill), m = skill ? skillMeta(skill) : null;
  const items = data.setup.groups.find((g) => g.key === skill)?.items ?? [], missing = items.filter((i) => i.required && !i.done);
  const step = !skill ? 0 : !row || row.state === "off" ? 1 : missing.length ? 2 : 3;
  const close = () => { setChat(false); onClose(); };
  const run = async (what: "add" | "on") => {
    setBusy(true);
    try {
      const r = what === "add" ? await actions.add(skill!) : await actions.turnOn(skill!);
      if (what === "on") { savedToast(qc, agentId, `${m!.name} is on`, r.change_id, r.live); close(); }
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet open={skill !== null} onOpenChange={(o) => !o && close()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle>{m ? `Add ${m.name}` : "Add a skill"}</SheetTitle>
          <SheetDescription className="text-xs">{step === 0 ? "What else should she do?" : `Step ${step} of 3 · ${["", "What she'll do", "What she needs", "Turn on"][step]}`}</SheetDescription>
        </SheetHeader>
        {step === 0 && (
          <div className="space-y-3 overflow-y-auto p-5">
            {SKILLS.filter((s) => s.key !== main).map((s) => {
              const there = data.skills.find((x) => x.key === s.key), used = there && there.state !== "off", ok = helpersFor(main).some((h) => h.key === s.key) && !used;
              return (
                <button key={s.key} disabled={!ok} onClick={() => onSkill(s.key)} className={cn("flex w-full items-center gap-3 rounded-2xl border p-4 text-left", ok ? "hover:border-brand-500/60" : "opacity-60")}>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground"><s.icon className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1"><span className="block font-medium">{s.name}</span><span className="block text-xs text-muted-foreground">{used ? "Already added" : ok ? s.does : !s.helper ? `${s.name} can only be the main skill` : `Can't be added next to ${skillMeta(main).name}`}</span></span>
                  {ok && <ArrowRight className="h-4 w-4 text-muted-foreground" />}
                </button>
              );
            })}
          </div>
        )}
        {step === 1 && m && (
          <>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
              <p>{m.does}</p>
              <div className="space-y-2 rounded-2xl bg-muted/50 p-4 text-sm">
                <p className="text-xs text-muted-foreground">On a call</p>
                {m.callExample.map((l, i) => <p key={i} className={cn("w-fit max-w-[85%] rounded-2xl px-3.5 py-2", l.who === "agent" ? "ml-auto bg-primary text-primary-foreground" : "border bg-card")}>{l.text}</p>)}
              </div>
              <p className="text-sm text-muted-foreground">Her main job stays {skillMeta(main).name.toLowerCase()}. Nothing changes for callers until you turn it on.</p>
            </div>
            <Foot><Button onClick={() => void run(row ? "on" : "add")} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{row ? "Turn on again" : "Next"}</Button></Foot>
          </>
        )}
        {(step === 2 || (step === 3 && chat)) && skill && (chat ? (
          <>
            <button onClick={() => setChat(false)} className="border-b px-5 py-2 text-left text-xs text-brand-700 hover:underline dark:text-brand-300">Back to the list</button>
            <div className="min-h-0 flex-1"><SkillChat agentId={agentId} skill={skill} guided cardsHint=" in the list" /></div>
            {step === 3 && <Foot><span className="mr-auto self-center text-sm text-success">She has what she needs</span><Button onClick={() => setChat(false)}>Next</Button></Foot>}
          </>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <p className="text-sm text-muted-foreground">{missing.length === 1 ? "One thing" : `${missing.length} things`} before she can start · {minutesFor(missing.length)}</p>
              <ul className="space-y-2">{items.map((i) => (
                <li key={i.key} className="flex items-center gap-3 rounded-xl border p-3.5">
                  {i.done ? <CheckCircle2 className="h-5 w-5 text-brand-500" /> : <Circle className="h-5 w-5 text-muted-foreground" />}
                  <span className="min-w-0 flex-1 text-sm first-letter:uppercase">{i.label}{!i.required && <span className="text-muted-foreground"> (optional)</span>}</span>
                  <Button size="sm" variant={i.done || !i.required ? "ghost" : "outline"} onClick={() => onCard({ card: i.card as CardId, skill })}>{i.done ? "Change" : "Add"}</Button>
                </li>))}
              </ul>
              <Button variant="outline" className="w-full" onClick={() => setChat(true)}><MessageCircle className="mr-2 h-4 w-4" />Answer in the chat instead</Button>
            </div>
            <Foot><Button variant="ghost" onClick={close}>Finish later</Button></Foot>
          </>
        ))}
        {step === 3 && !chat && m && (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <p className="flex items-center gap-2 font-medium"><Check className="h-5 w-5 text-brand-500" />{m.name} is ready</p>
              <p className="text-sm text-muted-foreground">{row?.state === "on" ? "It's already on." : live ? `When you turn it on, she uses it from the next call and chat: ${m.does.charAt(0).toLowerCase()}${m.does.slice(1)}` : "She'll use it as soon as she goes live."} You can switch it off at any time.</p>
              {items.some((i) => !i.done) && <p className="text-sm text-muted-foreground">Nice to have: {items.filter((i) => !i.done).map((i) => i.label).join(", ")}. You can add this later.</p>}
            </div>
            <Foot>{row?.state === "on" ? <Button onClick={close}>Done</Button> : <Button onClick={() => void run("on")} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Turn on {m.name}</Button>}</Foot>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
const Foot = ({ children }: { children: React.ReactNode }) => <div className="flex justify-end gap-2 border-t px-5 py-3">{children}</div>;
