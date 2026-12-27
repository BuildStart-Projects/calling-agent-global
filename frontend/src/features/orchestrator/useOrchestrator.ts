// The setup chat: loads the conversation, sends a message and reads the reply as it is written. What was saved, what
// needs a yes or no, and what was found in a file come as events and are kept with the message.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { refreshAgent, setSetup, type Live, type Setup } from "@/features/agents/useAgentSetup";

export type OrchestratorMode = "onboarding" | "knowledge" | "campaign_script" | "skill";
export type Line = { label: string; text: string };
export type SavedEvent = { type: "saved"; change_id: string | null; lines: Line[]; live: Live; undone?: boolean };
export type ConfirmEvent = { type: "confirm"; lines: Line[]; answer?: "yes" | "no" };
export type SuggestionsEvent = { type: "suggestions"; source: string; items: Array<{ label: string; text: string; added?: boolean }> };
export type PlaybookAnswer = "new" | "playbook";
/** A new detail that says something else than the sales playbook: the owner chooses. "replaced": asked again later. */
export type PlaybookItem = { label: string; playbook_says: string; new_says: string; places: Array<{ from: string; to: string }>; answer?: PlaybookAnswer | "replaced" };
export type PlaybookChoiceEvent = { type: "playbook_choice"; items: PlaybookItem[] };
export type DoneInfo = { summary: string; defaults_applied: string[]; recommended_next: string[] };
export type ChatEvent = SavedEvent | ConfirmEvent | PlaybookChoiceEvent | SuggestionsEvent | { type: "why"; text: string } | ({ type: "done" } & DoneInfo) | { type: "blueprint_patch"; path: string };
export type ChatMessage = {
  id: string; role: "user" | "assistant"; content: string; suggestions?: string[]; questionIndex?: number | null; refused?: boolean;
  attachments?: Array<{ id: string; filename: string }>; events: ChatEvent[]; /** Saved on the server under this id. */ stored?: boolean;
};
export type Readiness = { score: number; setup: Setup | null; questions_asked: number; max_questions: number; completed: boolean };
type Reply = { text: string; question: { text: string; suggestions: string[]; index: number | null } | null; refused: boolean; events: ChatEvent[] };
type Outgoing = { message: string | null; attachments: Array<{ id: string; filename: string }>; failed?: string[]; confirm?: boolean; choices?: { messageId: string; answers: Array<PlaybookAnswer | null> } };

const EMPTY: Reply = { text: "", question: null, refused: false, events: [] };
const RETRY_EVERY = 30_000, RETRIES = 10;
export const eventOf = <T extends ChatEvent["type"]>(m: Pick<ChatMessage, "events"> | undefined, type: T) => m?.events.find((e): e is Extract<ChatEvent, { type: T }> => e.type === type);
const lastAssistant = (l: ChatMessage[]) => [...l].reverse().find((m) => m.role === "assistant");

/** Reads the events from the reply's stream, one block at a time. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- every event has its own shape
export async function readEvents(body: ReadableStream<Uint8Array>, on: (event: string, data: any) => void) {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += decoder.decode(value, { stream: true });
    for (let i; (i = buf.indexOf("\n\n")) >= 0;) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1];
      if (event && data != null) on(event, JSON.parse(data));
    }
  }
}

export function useOrchestrator(agentId: string, mode: OrchestratorMode, o: { skillKey?: string; autoStart?: boolean } = {}) {
  const { skillKey, autoStart = mode === "onboarding" } = o;
  const qc = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [stream, setStream] = useState<Reply>(EMPTY);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The AI can't be reached: tried again by itself, then with a button. */
  const [aiDown, setAiDown] = useState<"retrying" | "gave_up" | null>(null);
  const [patchedPaths, setPatchedPaths] = useState<Record<string, number>>({});
  const sessionId = useRef<string | null>(null), busy = useRef(false), started = useRef(false), tries = useRef(0), alive = useRef(true), turn = useRef(0);
  const retryTimer = useRef<number>(), refreshTimer = useRef<number>();
  /** What the button after an error sends again. */
  const again = useRef<Outgoing | null>(null);

  const refresh = useCallback(() => {
    window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => refreshAgent(qc, agentId), 250);
  }, [qc, agentId]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; window.clearTimeout(retryTimer.current); }; }, []);

  const findSession = useCallback(async () => {
    let q = supabase.from("orchestrator_sessions").select("id,status,questions_asked,max_questions").eq("agent_id", agentId).eq("mode", mode);
    if (skillKey) q = q.eq("skill_key", skillKey);
    return (await q.order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  }, [agentId, mode, skillKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingHistory(true);
      const session = await findSession();
      if (cancelled) return;
      if (session) {
        sessionId.current = session.id;
        const { data: rows } = await supabase.from("orchestrator_messages").select("id,role,content,suggestions,question_index,refused,attachments,events")
          .eq("session_id", session.id).order("created_at", { ascending: true });
        if (cancelled) return;
        setMessages((rows ?? []).filter((r) => r.role !== "system_note").map((r) => ({
          id: r.id, stored: true, role: r.role as ChatMessage["role"], content: r.content, suggestions: (r.suggestions ?? []) as string[],
          questionIndex: r.question_index, refused: r.refused, attachments: r.attachments as ChatMessage["attachments"], events: (Array.isArray(r.events) ? r.events : []) as ChatEvent[],
        })));
        setReadiness({ score: 0, setup: null, questions_asked: session.questions_asked, max_questions: session.max_questions, completed: session.status === "completed" });
      }
      setLoadingHistory(false);
    })();
    return () => { cancelled = true; };
  }, [findSession]);

  /** Changes a saved event on the page (undone, answered, added). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers know which event they match
  const patchEvent = useCallback((match: (e: ChatEvent, m: ChatMessage) => boolean, change: (e: any) => ChatEvent) =>
    setMessages((l) => l.map((m) => (m.events.some((e) => match(e, m)) ? { ...m, events: m.events.map((e) => (match(e, m) ? change(e) : e)) } : m))), []);

  const run = useCallback(async (out: Outgoing) => {
    if (busy.current) return;
    busy.current = true;
    const mine = ++turn.current;
    window.clearTimeout(retryTimer.current);
    setError(null); setStreaming(true); setStream(EMPTY);
    let reply = EMPTY, closed = false, down = false;
    const show = (r: Reply) => { reply = r; setStream(r); };
    /** The reply is complete: it becomes a message. */
    const close = (id: string | null) => {
      if (closed) return;
      closed = true;
      const content = [reply.text.trim(), reply.question?.text].filter(Boolean).join("\n\n");
      if (content || reply.events.length) {
        setMessages((l) => [...l, { id: id ?? `a-${Date.now()}`, stored: Boolean(id), role: "assistant", content, refused: reply.refused, suggestions: reply.question?.suggestions ?? [], questionIndex: reply.question?.index ?? null, events: reply.events }]);
      }
      setStream(EMPTY); setStreaming(false);
    };
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/orchestrator-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
        body: JSON.stringify({
          agent_id: agentId, session_id: sessionId.current ?? undefined, mode, ...(skillKey ? { skill_key: skillKey } : {}), message: out.message,
          attachment_ids: out.attachments.map((a) => a.id), ...(out.failed?.length ? { failed_files: out.failed.slice(0, 5) } : {}), ...(out.confirm === undefined ? {} : { confirm_change: out.confirm }),
          ...(out.choices ? { playbook_choices: out.choices.answers, playbook_message_id: out.choices.messageId } : {}),
        }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Couldn't reach the assistant. Please try again.");
      await readEvents(res.body, (event, data) => {
        switch (event) {
          case "token": show({ ...reply, text: reply.text + data.text }); break;
          case "question": show({ ...reply, question: data, events: data.why ? [...reply.events, { type: "why", text: data.why }] : reply.events }); break;
          case "refused": show({ ...reply, refused: true, text: data.text }); break;
          case "saved": case "confirm": case "suggestions": case "playbook_choice": show({ ...reply, events: [...reply.events, { ...data, type: event }] }); break;
          case "done": show({ ...reply, events: [...reply.events, { ...data, type: "done" }] }); void qc.invalidateQueries({ queryKey: ["agents"] }); break;
          case "blueprint_patch":
            setPatchedPaths((p) => ({ ...p, [String(data.path)]: Date.now() }));
            // The voice page must load the new greeting, not a cached one it could save back over it.
            if (String(data.path).startsWith("calling.")) qc.removeQueries({ queryKey: ["channel-configs", agentId] });
            refresh();
            break;
          case "playbook_answers": patchEvent((e, m) => e.type === "playbook_choice" && m.id === data.message_id, (e) => ({ ...e, items: e.items.map((x: PlaybookItem, i: number) => ({ ...x, answer: data.answers[i] ?? undefined })) })); break;
          case "live": patchEvent((e) => e.type === "saved" && e.change_id === data.change_id, (e) => ({ ...e, live: data.live })); break;
          case "ai_unavailable": down = true; break;
          case "readiness": setReadiness(data); if (data.setup) setSetup(qc, agentId, data.setup); close(data.message_id ?? null); busy.current = false; break; // the owner can already answer
          case "error": again.current = { message: null, attachments: [] }; setError(data.message); break;
        }
      });
      if (!sessionId.current) sessionId.current = (await findSession())?.id ?? null;
    } catch (e) {
      again.current = out;
      setError((e as Error).message);
    } finally {
      close(null);
      if (turn.current === mine) busy.current = false;
      refresh();
    }
    if (!alive.current || turn.current !== mine) return;
    if (!down) { tries.current = 0; setAiDown(null); return; }
    // The message is saved. Try again every 30 seconds for 5 minutes.
    if (tries.current++ < RETRIES) { setAiDown("retrying"); retryTimer.current = window.setTimeout(() => void run({ message: null, attachments: [] }), RETRY_EVERY); }
    else setAiDown("gave_up");
  }, [agentId, mode, skillKey, qc, refresh, findSession, patchEvent]);

  const send = useCallback((message: string | null, attachments: Outgoing["attachments"] = [], failed: string[] = []) => {
    if (busy.current) return;
    if (message || attachments.length) setMessages((l) => [...l, { id: `u-${Date.now()}`, role: "user", content: message ?? "", attachments, events: [] }]);
    void run({ message, attachments, failed });
  }, [run]);
  /** The buttons under "You set this yourself". */
  const answerLocked = useCallback((yes: boolean) => {
    if (busy.current) return;
    patchEvent((e) => e.type === "confirm" && !e.answer, (e) => ({ ...e, answer: yes ? "yes" : "no" }));
    setMessages((l) => [...l, { id: `u-${Date.now()}`, role: "user", content: yes ? "Yes, change it" : "No, keep it", events: [] }]);
    void run({ message: null, attachments: [], confirm: yes });
  }, [run, patchEvent]);
  /** The buttons under "Your playbook says something else": one answer for each line (null: not answered now). */
  const answerPlaybook = useCallback((m: ChatMessage, answers: Array<PlaybookAnswer | null>) => {
    const e = eventOf(m, "playbook_choice");
    if (busy.current || !e) return;
    patchEvent((x) => x === e, (x) => ({ ...x, items: x.items.map((it: PlaybookItem, i: number) => (it.answer || !answers[i] ? it : { ...it, answer: answers[i] })) }));
    const of = (a: PlaybookAnswer) => e.items.flatMap((x, i) => (!x.answer && answers[i] === a ? [x.label] : [])), use = of("new"), keep = of("playbook");
    // The same words the server saves (choiceText in setup-chat.ts).
    const content = !keep.length ? "Use the new one" : !use.length ? "Keep the playbook" : `Use the new one for: ${use.join(", ")}. Keep the playbook for: ${keep.join(", ")}.`;
    setMessages((l) => [...l, { id: `u-${Date.now()}`, role: "user", content, events: [] }]);
    void run({ message: null, attachments: [], choices: { messageId: m.id, answers } });
  }, [run, patchEvent]);
  const retry = useCallback(() => { tries.current = 0; const out = aiDown ? null : again.current; again.current = null; void run(out ?? { message: null, attachments: [] }); }, [run, aiDown]);

  useEffect(() => {
    if (loadingHistory || !autoStart || messages.length || started.current) return;
    started.current = true;
    void run({ message: null, attachments: [] });
  }, [loadingHistory, autoStart, messages.length, run]);

  const done = useMemo(() => (streaming ? null : eventOf(lastAssistant(messages), "done") ?? null), [messages, streaming]);
  return { messages, loadingHistory, streaming, stream, readiness, done, error, aiDown, patchedPaths, send, answerLocked, answerPlaybook, retry, patchEvent };
}
export type Orchestrator = ReturnType<typeof useOrchestrator>;
