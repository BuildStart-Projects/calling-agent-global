import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, CloudOff, FileText, Loader2, Paperclip, RotateCcw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/brand/Logo";
import { ACCEPT } from "@/features/documents/extract";
import type { UploadItem } from "@/features/documents/useDocumentUpload";
import { ConfirmCard, PlaybookChoiceCard, Receipt, SuggestionsCard, WhyWeAsk } from "./ChatCards";
import { eventOf, type ChatMessage, type Orchestrator } from "./useOrchestrator";

/** Longer pasted text than this is attached as a file. */
const LONG_PASTE = 1500;
export const UPLOAD_CHIP = "Upload a price list";

type Props = {
  agentId: string;
  chat: Orchestrator;
  uploads: { items: UploadItem[]; add: (f: File[]) => void; remove: (k: string) => void; clearDone: () => void; ready: Array<{ id: string; filename: string }>; failed: string[]; busy: boolean };
  placeholder?: string;
  starterChips?: string[];
  doneCard?: React.ReactNode;
  /** Setup asks its own questions: a counter, and "Skip for now". */
  guided?: boolean;
  /** Show a place to choose a file; called when a file was chosen or it was closed. */
  askFile?: () => void;
  /** Where the cards are, for the text when the AI can't be reached. */
  cardsHint?: string;
};

export function OrchestratorChat({ agentId, chat, ...p }: Props) {
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [stuckToBottom, setStuckToBottom] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (stuckToBottom) scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [chat.messages, chat.stream, chat.done, chat.aiDown, stuckToBottom]);

  const addFiles = (files: File[]) => { if (files.length) { p.uploads.add(files); p.askFile?.(); } };
  const last = chat.messages.at(-1);
  const suggestions = chat.streaming || last?.role !== "assistant" ? [] : last.suggestions ?? [];
  const canSend = (text.trim().length > 0 || p.uploads.ready.length > 0) && !chat.streaming && !p.uploads.busy;

  const submit = (value?: string) => {
    const v = (value ?? text).trim();
    if ((!v && !p.uploads.ready.length) || chat.streaming) return;
    chat.send(v || null, p.uploads.ready, p.uploads.failed);
    p.uploads.clearDone();
    setText("");
    setStuckToBottom(true);
  };

  // Setup asks one question at a time; each one can be left for later.
  const skippable = Boolean(p.guided) && !chat.streaming && !chat.done && last?.role === "assistant" && Boolean(last.questionIndex);
  /** "Upload a price list" opens the files; a chip that ends in "…" is the start of a sentence, for the owner to finish. */
  const tap = (s: string) => {
    if (s === UPLOAD_CHIP) fileInput.current?.click();
    else if (s.endsWith("…")) { setText(`${s.slice(0, -1).trimEnd()} `); box.current?.focus(); }
    else submit(s);
  };

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]); }}
    >
      <AnimatePresence>
        {dragging && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-2 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brand-500 bg-background/90 backdrop-blur">
            <FileText className="h-8 w-8 text-brand-600" />
            <p className="mt-2 font-medium">Drop your price list, menu or brochure</p>
            <p className="text-sm text-muted-foreground">PDF, photo, Word or text · up to 10 MB</p>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setStuckToBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
        }}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-6 sm:px-6"
        aria-live="polite"
      >
        {!p.guided && !chat.loadingHistory && !chat.messages.length && !chat.streaming && !chat.aiDown && !chat.error && (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <Sparkles className="h-6 w-6 text-brand-600 dark:text-brand-300" />
            <p className="mt-3 font-medium">What should I add or change?</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">Write it like you'd tell a person, or drop in a price list. You see everything I save, and you can undo it.</p>
          </div>
        )}
        {chat.messages.map((m) => <Bubble key={m.id} m={m} agentId={agentId} chat={chat} counter={p.guided} />)}

        {chat.streaming && (
          <div className="flex gap-3">
            <AssistantAvatar />
            <div className="min-w-0 max-w-[85%] space-y-2">
              {chat.stream.text || chat.stream.question ? (
                <div className="rounded-2xl rounded-tl-md border bg-card px-4 py-3 text-sm leading-relaxed shadow-sm">
                  <span className="whitespace-pre-wrap">{chat.stream.text}</span>
                  {chat.stream.question && <p className="mt-2 font-medium">{chat.stream.question.text}</p>}
                  <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse rounded-sm bg-brand-500" />
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                  <span className="flex gap-1">{[0, 1, 2].map((i) => <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-brand-500" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1, delay: i * 0.15 }} />)}</span>
                  Thinking…
                </div>
              )}
            </div>
          </div>
        )}

        {chat.done && p.doneCard}

        {chat.aiDown && !chat.streaming && (
          <div className="flex items-start gap-3 rounded-xl border bg-muted/50 px-4 py-3 text-sm">
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="flex-1">The AI helper isn't available right now. {chat.messages.length ? "Your message is saved" : "You don't have to wait"}{chat.aiDown === "retrying" ? " and I'll try again by myself." : "."} You can keep going with the cards{p.cardsHint ?? " on the right"}.</div>
            {chat.aiDown === "gave_up" && <Button size="sm" variant="outline" onClick={chat.retry}><RotateCcw className="mr-1 h-3.5 w-3.5" />Try again</Button>}
          </div>
        )}

        {chat.error && !chat.streaming && (
          <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="flex-1">{chat.error}</div>
            <Button size="sm" variant="outline" onClick={chat.retry}><RotateCcw className="mr-1 h-3.5 w-3.5" />Try again</Button>
          </div>
        )}
      </div>

      {!stuckToBottom && (
        <button onClick={() => { setStuckToBottom(true); scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }}
          className="absolute bottom-36 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-background px-3 py-1.5 text-xs shadow-soft">
          <ArrowDown className="h-3.5 w-3.5" /> New messages
        </button>
      )}

      <div className="border-t bg-background/80 px-3 pb-3 pt-2 backdrop-blur sm:px-5">
        {(suggestions.length > 0 || skippable || Boolean(p.starterChips?.length && chat.messages.length === 0)) && (
          <div className="mb-2 flex flex-wrap gap-2">
            {(suggestions.length ? suggestions : p.starterChips ?? []).map((s) => (
              <button key={s} onClick={() => tap(s)} className="rounded-full border bg-card px-3 py-1.5 text-sm shadow-sm transition-colors hover:border-brand-500/60 hover:bg-accent">{s}</button>
            ))}
            {skippable && (
              <button onClick={() => submit("Skip for now — I'll add this later.")} className="rounded-full px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Skip for now</button>
            )}
          </div>
        )}

        {p.askFile && (
          <div className="relative mb-2 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-dashed border-brand-500/60 bg-accent/40 p-4 pr-10">
            <FileText className="h-6 w-6 text-brand-600 dark:text-brand-300" />
            <div className="min-w-0 flex-1 text-sm"><p className="font-medium">Add your price list, menu or brochure</p><p className="text-xs text-muted-foreground">PDF, photo, Word or text · up to 10 MB. Then press send: I read it and save what is in it.</p></div>
            <Button size="sm" onClick={() => fileInput.current?.click()}>Choose a file</Button>
            <button type="button" onClick={p.askFile} aria-label="Close" className="absolute right-2 top-2 rounded-full p-1.5 text-muted-foreground hover:bg-muted"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {p.uploads.items.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {p.uploads.items.map((u) => (
              <div key={u.key} className={cn("flex max-w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs", u.status === "failed" && "border-destructive/40 bg-destructive/5", u.status === "ready" && "border-brand-500/40 bg-accent")}>
                {u.status === "ready" ? <CheckCircle2 className="h-3.5 w-3.5 text-brand-600" /> : u.status === "failed" ? <AlertCircle className="h-3.5 w-3.5 text-destructive" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span className="max-w-[140px] truncate font-medium">{u.filename}</span>
                <span className={cn("text-muted-foreground", u.status !== "failed" && "truncate")}>· {u.label}{u.pct != null && u.status === "reading" ? ` ${Math.round(u.pct)}%` : ""}</span>
                <button onClick={() => p.uploads.remove(u.key)} aria-label="Remove file" className="text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring">
          <input ref={fileInput} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <Button variant="ghost" size="icon" className="shrink-0" onClick={() => fileInput.current?.click()} aria-label="Attach a file"><Paperclip className="h-5 w-5" /></Button>
          <Textarea
            ref={box}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (files.length) { e.preventDefault(); return addFiles(files); }
              // A long list becomes a file: it is read once, and isn't sent again with every message.
              const pasted = e.clipboardData.getData("text/plain");
              if (pasted.length > LONG_PASTE) { e.preventDefault(); addFiles([new File([pasted], "Pasted text.txt", { type: "text/plain" })]); }
            }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (canSend) submit(); } }}
            placeholder={p.placeholder ?? "Type your answer…"}
            rows={1}
            className="max-h-40 min-h-[40px] flex-1 resize-none border-0 bg-transparent px-1 py-2 shadow-none focus-visible:ring-0"
          />
          <Button size="icon" className="shrink-0 rounded-xl" disabled={!canSend} onClick={() => submit()} aria-label="Send">
            {chat.streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </Button>
        </div>
        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">Drop a photo, PDF or price list to save typing · Enter to send</p>
      </div>
    </div>
  );
}

function AssistantAvatar() {
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border bg-card shadow-sm">
      <Logo variant="icon" className="h-5 w-5" />
    </div>
  );
}

function Bubble({ m, agentId, chat, counter }: { m: ChatMessage; agentId: string; chat: Orchestrator; counter?: boolean }) {
  const max = chat.readiness?.max_questions;
  if (m.role === "user") {
    return (
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
        <div className="max-w-[85%] space-y-1.5">
          {m.attachments?.map((a) => (
            <div key={a.id} className="ml-auto flex w-fit items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-xs"><FileText className="h-3.5 w-3.5 text-brand-600" />{a.filename}</div>
          ))}
          {m.content && <div className="whitespace-pre-wrap rounded-2xl rounded-tr-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">{m.content}</div>}
        </div>
      </motion.div>
    );
  }
  const why = eventOf(m, "why");
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex gap-3">
      <AssistantAvatar />
      <div className="min-w-0 max-w-[85%] space-y-1.5">
        {counter && m.questionIndex ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
            <Sparkles className="h-3 w-3" /> Question {m.questionIndex}{max ? ` of up to ${max}` : ""}
          </span>
        ) : null}
        {m.content && (
          <div className={cn("rounded-2xl rounded-tl-md px-4 py-3 text-sm leading-relaxed", m.refused ? "bg-muted text-muted-foreground" : "border bg-card shadow-sm")}>
            <p className="whitespace-pre-wrap">{m.content}</p>
            {why && <WhyWeAsk text={why.text} />}
          </div>
        )}
        {m.events.map((e, i) => e.type === "saved" ? <Receipt key={i} agentId={agentId} e={e} onUndone={() => chat.patchEvent((x) => x === e, (x) => ({ ...x, undone: true }))} />
          : e.type === "confirm" ? <ConfirmCard key={i} e={e} disabled={chat.streaming} onAnswer={chat.answerLocked} />
          : e.type === "playbook_choice" && m.stored ? <PlaybookChoiceCard key={i} e={e} disabled={chat.streaming} onAnswer={(answers) => chat.answerPlaybook(m, answers)} />
          : e.type === "suggestions" && m.stored ? <SuggestionsCard key={i} agentId={agentId} messageId={m.id} e={e} onAdded={(picks) => chat.patchEvent((x) => x === e, (x) => ({ ...x, items: x.items.map((it: object, j: number) => (picks.includes(j) ? { ...it, added: true } : it)) }))} />
          : null)}
      </div>
    </motion.div>
  );
}
