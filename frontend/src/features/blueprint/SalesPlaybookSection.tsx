import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileText, Loader2, Pencil, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MarkdownView } from "@/components/MarkdownView";
import { callFunction } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { refreshAgent } from "@/features/agents/useAgentSetup";
import { putBack } from "@/features/knowledge/useChanges";
import type { Knowledge, NextStepAction, PlaybookFile, SalesPlaybook } from "@/features/knowledge/useAgentKnowledge";
import { Section, SourceBadge } from "./fields";

export const NEXT_STEPS: Array<[NextStepAction, string]> = [
  ["pay", "Make the payment"], ["order", "Place an order"], ["register", "Register / sign up"], ["visit", "Visit us"],
  ["demo", "Book a demo"], ["callback", "Get a call back"], ["whatsapp_details", "Get details on WhatsApp"],
];
export const NEXT_STEP_LABEL = Object.fromEntries(NEXT_STEPS) as Record<NextStepAction, string>;

const EMPTY: SalesPlaybook = {
  customer_types: [{ name: "", how_to_spot: "", problems: [], pitch_points: [] }],
  discovery_questions: [], objections: [], proof: [], offer: null, next_step: { action: "callback", how: "" }, never_say: [],
};

const PART_TITLE: Record<PlaybookPart, string> = {
  customer_types: "Customer types", discovery_questions: "Questions she asks", objections: "Handling doubts", proof: "Proof", offer: "Current offer", next_step: "Next step", never_say: "Never say",
};

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

const FILE_MAX = 35_000; // characters, same as PLAYBOOK_FILE_MAX in the sales-playbook function

/** Uploads a .md file as the playbook. The text is sent exactly as it is in the file. */
function UploadButton({ agentId, label, variant = "outline", disabled, onDone }: { agentId: string; label: string; variant?: "outline" | "ghost"; disabled?: boolean; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (file: File) => {
    if (!/\.(md|markdown)$/i.test(file.name)) { toast.error("Please upload a Markdown file (.md)."); return; }
    setBusy(true);
    try {
      const content = await file.text();
      if (!content.trim()) throw new Error("This file is empty.");
      if (content.length > FILE_MAX) throw new Error(`This file is too long (${content.length.toLocaleString()} characters). The limit is ${FILE_MAX.toLocaleString()}.`);
      const r = await callFunction<{ applied: boolean }>("sales-playbook", { agent_id: agentId, action: "upload", filename: file.name, content });
      if (r.applied) toast.success("Playbook uploaded", { description: "Your agent uses it from the next call or chat." });
      else toast.warning("Playbook saved, but not live yet", { description: "We couldn't update your agent just now. We'll try again within 5 minutes." });
      onDone();
    } catch (e) {
      toast.error((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input ref={input} type="file" accept=".md,.markdown,text/markdown" hidden aria-label="Playbook file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      <Button type="button" size="sm" variant={variant} onClick={() => input.current?.click()} disabled={disabled || busy}>{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />}{label}</Button>
    </>
  );
}

/** The owner's uploaded playbook, shown as written. The drafted playbook is kept and comes back when this is removed. */
function UploadedPlaybook({ agentId, file, flashStamp, onDone }: { agentId: string; file: PlaybookFile; flashStamp?: number; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      const r = await callFunction<{ applied: boolean }>("sales-playbook", { agent_id: agentId, action: "remove_upload" });
      if (r.applied) toast.success("Uploaded playbook removed", { description: "Your agent uses the default playbook from the next call or chat." });
      else toast.warning("Removed, but your agent isn't updated yet", { description: "We'll try again within 5 minutes." });
      onDone();
    } catch (e) {
      toast.error((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([file.content], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = file.filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const badge: ReactNode = <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success"><CheckCircle2 className="h-3 w-3" />Your file</span>;
  return (
    <Section title="Sales playbook" action={badge} flashStamp={flashStamp}>
      <div className="space-y-4">
        <p className="flex flex-wrap items-center gap-1.5 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          <FileText className="h-3.5 w-3.5" /><span className="font-medium text-foreground">{file.filename}</span>
          <span>uploaded {new Date(file.uploaded_at).toLocaleString()}. {file.edited_at ? `Changed in the chat ${new Date(file.edited_at).toLocaleString()}. ` : ""}Your agent follows this file instead of the default playbook.</span>
        </p>
        <MarkdownView text={file.content} />
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <UploadButton agentId={agentId} label="Replace file" disabled={busy} onDone={onDone} />
          <Button type="button" size="sm" variant="ghost" onClick={download}><Download className="mr-1 h-3.5 w-3.5" />Download</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(true)} disabled={busy}>{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1 h-3.5 w-3.5" />}Remove</Button>
        </div>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your playbook file?</AlertDialogTitle>
            <AlertDialogDescription>Your agent goes back to the default playbook. Download the file first if you want to keep a copy.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

/** One part of the playbook, edited on its own. */
export type PlaybookPart = "customer_types" | "discovery_questions" | "objections" | "proof" | "offer" | "next_step" | "never_say";

/** Sales: who the customers are, what to pitch to each, answers to doubts and the next step. With `part`, only that part. */
export function SalesPlaybookSection({ k, part, onSaved, flashStamp }: { k: Knowledge; part?: PlaybookPart; onSaved?: () => void; flashStamp?: number }) {
  const qc = useQueryClient();
  const pb = k.blueprint.sales_playbook;
  const [editing, setEditing] = useState<SalesPlaybook | null>(() => (part && pb ? structuredClone({ ...EMPTY, ...pb }) : null));
  const [busy, setBusy] = useState<"save" | "approve" | "regenerate" | null>(null);
  const [confirmRedraft, setConfirmRedraft] = useState(false);
  const approved = pb?.meta?.status === "approved";

  const run = async (kind: "save" | "approve" | "regenerate", playbook?: SalesPlaybook) => {
    setBusy(kind);
    try {
      const r = await callFunction<{ change_id?: string | null }>("sales-playbook", kind === "regenerate"
        ? { agent_id: k.agent.id, action: "regenerate" }
        : { agent_id: k.agent.id, action: "save", playbook, approve: kind === "approve" });
      toast.success(kind === "regenerate" ? "New playbook written" : kind === "approve" ? "Playbook approved" : "Saved", {
        description: kind === "regenerate" ? "Read it and approve it when it looks right." : "Your agent uses this from the next conversation.", duration: 10_000,
        ...(r.change_id ? { action: { label: "Undo", onClick: () => void putBack(qc, k.agent.id, r.change_id!) } } : {}),
      });
      setEditing(null);
      refreshAgent(qc, k.agent.id);
      onSaved?.();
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

  const refresh = () => { setEditing(null); refreshAgent(qc, k.agent.id); };
  const file = k.blueprint.sales_playbook_file;
  if (file?.content) return <UploadedPlaybook agentId={k.agent.id} file={file} flashStamp={flashStamp} onDone={refresh} />;

  if (editing) return <Editor part={part} value={editing} onChange={setEditing} busy={busy} onCancel={() => (part ? onSaved?.() : setEditing(null))} onSave={(p) => run("save", p)} onApprove={(p) => run("approve", p)} />;

  return (
    <div className="space-y-4">
      <Section title="Sales playbook" action={header} flashStamp={flashStamp}>
        {!pb ? (
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>Your agent uses this to understand each caller and pitch what fits them. It's drafted automatically from your business details after setup, or you can draft it now.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => run("regenerate")} disabled={busy !== null}>{busy === "regenerate" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Draft with AI</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setEditing(structuredClone(EMPTY))}><Pencil className="mr-1 h-3.5 w-3.5" />Write it myself</Button>
              <UploadButton agentId={k.agent.id} label="Upload .md file" disabled={busy !== null} onDone={refresh} />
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
              {!approved && <Button type="button" size="sm" onClick={() => run("approve", pb)} disabled={busy !== null}>{busy === "approve" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}Approve</Button>}
              <Button type="button" size="sm" variant="outline" onClick={() => setEditing(structuredClone({ ...EMPTY, ...pb }))} disabled={busy !== null}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRedraft(true)} disabled={busy !== null}>{busy === "regenerate" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Redraft with AI</Button>
              <UploadButton agentId={k.agent.id} label="Upload .md file" variant="ghost" disabled={busy !== null} onDone={refresh} />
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

function Editor({ part, value, onChange, busy, onCancel, onSave, onApprove }: {
  part?: PlaybookPart;
  value: SalesPlaybook; onChange: (v: SalesPlaybook) => void; busy: string | null;
  onCancel: () => void; onSave: (v: SalesPlaybook) => void; onApprove: (v: SalesPlaybook) => void;
}) {
  const set = (patch: Partial<SalesPlaybook>) => onChange({ ...value, ...patch });
  const setType = (i: number, patch: Partial<SalesPlaybook["customer_types"][number]>) =>
    set({ customer_types: value.customer_types.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const valid = value.customer_types.some((t) => t.name.trim() && t.pitch_points.length);
  const show = (p: PlaybookPart) => !part || part === p;

  return (
    <Section title={part ? PART_TITLE[part] : "Edit sales playbook"} action={<Button type="button" size="sm" variant="ghost" onClick={onCancel}><X className="mr-1 h-3.5 w-3.5" />Cancel</Button>}>
      <div className="space-y-5 text-sm">
        {show("customer_types") && <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">Customer types (up to 5)</p>
          {value.customer_types.map((t, i) => (
            <div key={i} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <Input placeholder="e.g. Parents of O/L students" value={t.name} onChange={(e) => setType(i, { name: e.target.value })} />
                <Button type="button" size="icon" variant="ghost" aria-label="Remove customer type" onClick={() => set({ customer_types: value.customer_types.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <Input placeholder="How to spot them (what they say or ask)" value={t.how_to_spot} onChange={(e) => setType(i, { how_to_spot: e.target.value })} />
              <LinesField label="Their problems" hint="one per line, up to 3" value={t.problems} onChange={(v) => setType(i, { problems: v })} rows={2} />
              <LinesField label="What to pitch to them" hint="one per line, up to 3" value={t.pitch_points} onChange={(v) => setType(i, { pitch_points: v })} rows={3} />
            </div>
          ))}
          {value.customer_types.length < 5 && (
            <Button type="button" size="sm" variant="outline" onClick={() => set({ customer_types: [...value.customer_types, { name: "", how_to_spot: "", problems: [], pitch_points: [] }] })}><Plus className="mr-1 h-3.5 w-3.5" />Add customer type</Button>
          )}
        </div>}

        {show("discovery_questions") && <LinesField label="Questions to understand the customer" hint="one per line, up to 5" value={value.discovery_questions} onChange={(v) => set({ discovery_questions: v })} />}

        {show("objections") && <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Doubts and answers (up to 8)</p>
          {value.objections.map((o, i) => (
            <div key={i} className="flex items-start gap-2">
              <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_2fr]">
                <Input placeholder="e.g. It's too expensive" value={o.objection} onChange={(e) => set({ objections: value.objections.map((x, j) => (j === i ? { ...x, objection: e.target.value } : x)) })} />
                <Input placeholder="Your answer" value={o.answer} onChange={(e) => set({ objections: value.objections.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} />
              </div>
              <Button type="button" size="icon" variant="ghost" aria-label="Remove doubt" onClick={() => set({ objections: value.objections.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          {value.objections.length < 8 && <Button type="button" size="sm" variant="outline" onClick={() => set({ objections: [...value.objections, { objection: "", answer: "" }] })}><Plus className="mr-1 h-3.5 w-3.5" />Add doubt</Button>}
        </div>}

        {show("proof") && <LinesField label="Proof" hint="results, reviews, years in business — one per line" value={value.proof} onChange={(v) => set({ proof: v })} rows={2} />}

        {show("offer") && <div className="space-y-1">
          <Label className="text-xs">Current offer <span className="font-normal text-muted-foreground">(leave empty if none)</span></Label>
          <Input value={value.offer ?? ""} onChange={(e) => set({ offer: e.target.value || null })} />
        </div>}

        {show("next_step") && <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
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
        </div>}

        {show("never_say") && <LinesField label="Never say" hint="one per line" value={value.never_say} onChange={(v) => set({ never_say: v })} rows={2} />}

        <div className={cn("flex flex-wrap gap-2 border-t pt-3")}>
          <Button type="button" size="sm" onClick={() => onApprove(value)} disabled={!valid || busy !== null}>{busy === "approve" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}Save & approve</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onSave(value)} disabled={!valid || busy !== null}>{busy === "save" && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Save</Button>
          {!valid && <p className="self-center text-xs text-muted-foreground">Add at least one customer type with something to pitch.</p>}
        </div>
      </div>
    </Section>
  );
}
