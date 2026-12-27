// Every form saves here: one server function (agent-change) checks the values, keeps the history and brings them live.
// The message afterwards says what changed, with Undo for 10 seconds.
import { useCallback, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { callFunction } from "@/lib/supabase";
import { refreshAgent, setSetup, type Live, type Setup } from "@/features/agents/useAgentSetup";

export type ChangeInput = { target: "field" | "item" | "faq" | "booking_hours" | "day_off" | "booking_rules" | "handoff_phone" | "channel" | "skill_setting"; key?: string | null; value: unknown };
export type ChangeLine = { target: string; key: string; label: string; text: string };
type Saved = { ok: true; change_id: string | null; live: Live; changes: ChangeLine[]; skipped: string[]; setup: Setup };
type Reply = Saved | { ok: false; conflict: Array<{ label: string; text: string }> };

export const LIVE_TEXT: Record<string, string | undefined> = {
  now: "She uses this from the next call or chat.",
  soon: "Saved. She'll start using it within 5 minutes.",
};
export const field = (key: string, value: unknown): ChangeInput => ({ target: "field", key, value: value === "" ? null : value });

function done(qc: QueryClient, agentId: string, r: Saved) {
  setSetup(qc, agentId, r.setup);
  refreshAgent(qc, agentId);
}

/** Undo (one change) or go back to before a change. If the same thing was changed again since, the owner decides. */
export async function putBack(qc: QueryClient, agentId: string, changeId: string, action: "undo" | "restore" = "undo", force = false): Promise<boolean> {
  try {
    const r = await callFunction<Reply>("agent-change", { action, agent_id: agentId, change_id: changeId, force });
    if ("conflict" in r) {
      toast.warning("This was changed again since then", {
        description: r.conflict.map((c) => c.text).join(" · "), duration: 15_000,
        action: { label: "Put it back anyway", onClick: () => void putBack(qc, agentId, changeId, action, true) },
      });
      return false;
    }
    done(qc, agentId, r);
    toast.success(action === "undo" ? "Undone" : "Put back", { description: LIVE_TEXT[r.live ?? ""] });
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}

/** The message after a change, with Undo. */
export function savedToast(qc: QueryClient, agentId: string, title: string, changeId: string | null, live: Live) {
  toast.success(title, {
    description: LIVE_TEXT[live ?? ""], duration: 10_000,
    ...(changeId ? { action: { label: "Undo", onClick: () => void putBack(qc, agentId, changeId) } } : {}),
  });
}

export function useChanges(agentId: string) {
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  /** True when saved. Problems are shown to the owner here. */
  const save = useCallback(async (changes: ChangeInput[], title?: string): Promise<boolean> => {
    if (!changes.length) return true;
    setSaving(true);
    try {
      const r = await callFunction<Reply>("agent-change", { action: "save", agent_id: agentId, changes });
      if ("conflict" in r) return false;
      done(qc, agentId, r);
      if (r.changes.length) savedToast(qc, agentId, title ?? (r.changes.length === 1 ? r.changes[0]!.text : `Saved ${r.changes.length} changes`), r.change_id, r.live);
      return true;
    } catch (e) {
      toast.error((e as Error).message || "Couldn't save. Check your connection and try again.");
      return false;
    } finally { setSaving(false); }
  }, [agentId, qc]);

  const acceptSuggestions = useCallback(async (messageId: string, picks: number[]): Promise<boolean> => {
    try {
      const r = await callFunction<Reply>("agent-change", { action: "accept_suggestions", agent_id: agentId, message_id: messageId, picks });
      if ("conflict" in r) return false;
      done(qc, agentId, r);
      savedToast(qc, agentId, r.changes.length ? `Added ${r.changes.length}` : "Nothing new to add", r.change_id, r.live);
      if (r.skipped.length) toast.info("Some were left as they are", { description: `You set these yourself: ${r.skipped.slice(0, 5).join(", ")}` });
      return true;
    } catch (e) { toast.error((e as Error).message); return false; }
  }, [agentId, qc]);

  return { save, saving, acceptSuggestions };
}
