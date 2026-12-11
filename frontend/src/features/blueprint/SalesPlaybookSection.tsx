import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { callFunction } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import type { Knowledge, NextStepAction, SalesPlaybook } from "@/features/knowledge/useAgentKnowledge";
import { Section, SourceBadge } from "./fields";

const NEXT_STEPS: Array<[NextStepAction, string]> = [
  ["pay", "Make the payment"], ["order", "Place an order"], ["register", "Register / sign up"], ["visit", "Visit us"],
  ["demo", "Book a demo"], ["callback", "Get a call back"], ["whatsapp_details", "Get details on WhatsApp"],
];
const NEXT_STEP_LABEL = Object.fromEntries(NEXT_STEPS) as Record<NextStepAction, string>;

const EMPTY: SalesPlaybook = {
  customer_types: [{ name: "", how_to_spot: "", problems: [], pitch_points: [] }],
  discovery_questions: [], objections: [], proof: [], offer: null, next_step: { action: "callback", how: "" }, never_say: [],
};

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

/** Sales agents: who the customers are, what to pitch to each, answers to doubts and the next step. */
export function SalesPlaybookSection({ k, flashStamp }: { k: Knowledge; flashStamp?: number }) {
  const qc = useQueryClient();
  const pb = k.blueprint.sales_playbook;
  const [editing, setEditing] = useState<SalesPlaybook | null>(null);
  const [busy, setBusy] = useState<"save" | "approve" | "regenerate" | null>(null);
  const [confirmRedraft, setConfirmRedraft] = useState(false);
  const approved = pb?.meta?.status === "approved";

  const run = async (kind: "save" | "approve" | "regenerate", playbook?: SalesPlaybook) => {
    setBusy(kind);
    try {
      await callFunction("sales-playbook", kind === "regenerate"
        ? { agent_id: k.agent.id, action: "regenerate" }
        : { agent_id: k.agent.id, action: "save", playbook, approve: kind === "approve" });
      toast.success(kind === "regenerate" ? "New playbook drafted" : kind === "approve" ? "Playbook approved" : "Saved",
        { description: kind === "regenerate" ? "Review it and approve when it looks right." : "Your agent uses this from the next conversation." });
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["knowledge", k.agent.id] });
    } catch (e) {
      toast.error((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <div className="flex items-center gap-2">
      {pb && <SourceBadge source={pb.meta?.source === "user" ? "user" : "ai"} />}
      {pb && (approved
        ? <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success"><CheckCircle2 className="h-3 w-3" />Approved</span>
        : <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">Draft</span>)}
    </div>
  );

  if (editing) return <Editor value={editing} onChange={setEditing} busy={busy} onCancel={() => setEditing(null)} onSave={(p) => run("save", p)} onApprove={(p) => run("approve", p)} />;

  return (
    <div className="space-y-4">
      <Section title="Sales playbook" action={header} flashStamp={flashStamp}>
        {!pb ? (
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>Your agent uses this to understand each caller and pitch what fits them. It's drafted automatically from your business details after setup, or you can draft it now.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => run("regenerate")} disabled={busy !== null}>{busy === "regenerate" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Draft with AI</Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(structuredClone(EMPTY))}><Pencil className="mr-1 h-3.5 w-3.5" />Write it myself</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            {!approved && <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">Your agent is already using this draft. Check it reads right for your business, edit anything, then approve it.</p>}
            <div className="space-y-3">
              {pb.customer_types.map((t, i) => (
                <div key={i} className="rounded-lg border p-3">
                  <p className="font-medium">{t.name}</p>
                  {t.how_to_spot && <p className="mt-0.5 text-xs text-muted-foreground">You can tell when: {t.how_to_spot}</p>}
                  {t.problems.length > 0 && <p className="mt-2 text-xs"><span className="text-muted-foreground">Problems: </span>{t.problems.join(" · ")}</p>}
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4">{t.pitch_points.map((p, j) => <li key={j}>{p}</li>)}</ul>
                </div>
              ))}
            </div>
            <List title="Questions to understand the customer" items={pb.discovery_questions} />
            {pb.objections.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Doubts and answers</p>
                <div className="space-y-1.5">{pb.objections.map((o, i) => <p key={i}><span className="font-medium">"{o.objection}"</span> <span className="text-muted-foreground">→</span> {o.answer}</p>)}</div>
              </div>
            )}
            <List title="Proof" items={pb.proof} />
            {pb.offer && <p><span className="text-xs font-medium text-muted-foreground">Current offer: </span>{pb.offer}</p>}
            <p><span className="text-xs font-medium text-muted-foreground">Next step: </span>{NEXT_STEP_LABEL[pb.next_step.action] ?? pb.next_step.action}{pb.next_step.how ? ` — ${pb.next_step.how}` : ""}</p>
            <List title="Never say" items={pb.never_say} />
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {!approved && <Button size="sm" onClick={() => run("approve", pb)} disabled={busy !== null}>{busy === "approve" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}Approve</Button>}
              <Button size="sm" variant="outline" onClick={() => setEditing(structuredClone({ ...EMPTY, ...pb }))} disabled={busy !== null}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRedraft(true)} disabled={busy !== null}>{busy === "regenerate" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Redraft with AI</Button>
            </div>
          </div>
        )}
      </Section>
      <AlertDialog open={confirmRedraft} onOpenChange={setConfirmRedraft}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Redraft the sales playbook?</AlertDialogTitle>
            <AlertDialogDescription>AI writes a new draft from your current business details. It replaces this playbook, including your edits.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => run("regenerate")}>Redraft</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="list-disc space-y-0.5 pl-4">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

function LinesField({ label, hint, value, onChange, rows = 3 }: { label: string; hint?: string; value: string[]; onChange: (v: string[]) => void; rows?: number }) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}{hint && <span className="ml-1 font-normal text-muted-foreground">{hint}</span>}</Label>
      <Textarea rows={rows} value={text} onChange={(e) => { setText(e.target.value); onChange(lines(e.target.value)); }} />
    </div>
  );
}

function Editor({ value, onChange, busy, onCancel, onSave, onApprove }: {
  value: SalesPlaybook; onChange: (v: SalesPlaybook) => void; busy: string | null;
  onCancel: () => void; onSave: (v: SalesPlaybook) => void; onApprove: (v: SalesPlaybook) => void;
}) {
  const set = (patch: Partial<SalesPlaybook>) => onChange({ ...value, ...patch });
  const setType = (i: number, patch: Partial<SalesPlaybook["customer_types"][number]>) =>
    set({ customer_types: value.customer_types.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const valid = value.customer_types.some((t) => t.name.trim() && t.pitch_points.length);

  return (
    <Section title="Edit sales playbook" action={<Button size="sm" variant="ghost" onClick={onCancel}><X className="mr-1 h-3.5 w-3.5" />Cancel</Button>}>
      <div className="space-y-5 text-sm">
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">Customer types (up to 5)</p>
          {value.customer_types.map((t, i) => (
            <div key={i} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <Input placeholder="e.g. Parents of O/L students" value={t.name} onChange={(e) => setType(i, { name: e.target.value })} />
                <Button size="icon" variant="ghost" aria-label="Remove customer type" onClick={() => set({ customer_types: value.customer_types.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <Input placeholder="How to spot them (what they say or ask)" value={t.how_to_spot} onChange={(e) => setType(i, { how_to_spot: e.target.value })} />
              <LinesField label="Their problems" hint="one per line, up to 3" value={t.problems} onChange={(v) => setType(i, { problems: v })} rows={2} />
              <LinesField label="What to pitch to them" hint="one per line, up to 3" value={t.pitch_points} onChange={(v) => setType(i, { pitch_points: v })} rows={3} />
            </div>
          ))}
          {value.customer_types.length < 5 && (
            <Button size="sm" variant="outline" onClick={() => set({ customer_types: [...value.customer_types, { name: "", how_to_spot: "", problems: [], pitch_points: [] }] })}><Plus className="mr-1 h-3.5 w-3.5" />Add customer type</Button>
          )}
        </div>

        <LinesField label="Questions to understand the customer" hint="one per line, up to 5" value={value.discovery_questions} onChange={(v) => set({ discovery_questions: v })} />

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Doubts and answers (up to 8)</p>
          {value.objections.map((o, i) => (
            <div key={i} className="flex items-start gap-2">
              <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_2fr]">
                <Input placeholder="e.g. It's too expensive" value={o.objection} onChange={(e) => set({ objections: value.objections.map((x, j) => (j === i ? { ...x, objection: e.target.value } : x)) })} />
                <Input placeholder="Your answer" value={o.answer} onChange={(e) => set({ objections: value.objections.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} />
              </div>
              <Button size="icon" variant="ghost" aria-label="Remove doubt" onClick={() => set({ objections: value.objections.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          {value.objections.length < 8 && <Button size="sm" variant="outline" onClick={() => set({ objections: [...value.objections, { objection: "", answer: "" }] })}><Plus className="mr-1 h-3.5 w-3.5" />Add doubt</Button>}
        </div>

        <LinesField label="Proof" hint="results, reviews, years in business — one per line" value={value.proof} onChange={(v) => set({ proof: v })} rows={2} />

        <div className="space-y-1">
          <Label className="text-xs">Current offer <span className="font-normal text-muted-foreground">(leave empty if none)</span></Label>
          <Input value={value.offer ?? ""} onChange={(e) => set({ offer: e.target.value || null })} />
        </div>

        <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
          <div className="space-y-1">
            <Label className="text-xs">Next step</Label>
            <Select value={value.next_step.action} onValueChange={(v) => set({ next_step: { ...value.next_step, action: v as NextStepAction } })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{NEXT_STEPS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">How it works</Label>
            <Input placeholder="e.g. Pay by bank transfer and send the slip on WhatsApp" value={value.next_step.how} onChange={(e) => set({ next_step: { ...value.next_step, how: e.target.value } })} />
          </div>
        </div>

        <LinesField label="Never say" hint="one per line" value={value.never_say} onChange={(v) => set({ never_say: v })} rows={2} />

        <div className={cn("flex flex-wrap gap-2 border-t pt-3")}>
          <Button size="sm" onClick={() => onApprove(value)} disabled={!valid || busy !== null}>{busy === "approve" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}Save & approve</Button>
          <Button size="sm" variant="outline" onClick={() => onSave(value)} disabled={!valid || busy !== null}>{busy === "save" && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Save</Button>
          {!valid && <p className="self-center text-xs text-muted-foreground">Add at least one customer type with something to pitch.</p>}
        </div>
      </div>
    </Section>
  );
}
