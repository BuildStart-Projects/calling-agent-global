// Outcomes of scheduled callbacks: applied from engine-webhook (call.completed / call.ended / call.missed) and the
// dispatcher. A callback that can't be completed always ends with the owner being told to call the customer.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { MAX_RING_ATTEMPTS, RETRY_MINUTES, ownerTimezone, speakable } from "./callbacks.ts";
import { alertOwner, notify } from "./runtime-tools.ts";

/** Marks the callback failed and alerts the owner on WhatsApp (and in the app) to call the customer themselves. */
export async function failScheduledCall(db: SupabaseClient, row: Record<string, any>, agent: Record<string, any>, why: string) {
  const now = new Date().toISOString();
  const { data: updated } = await db.from("scheduled_calls").update({ status: "failed", last_error: why.slice(0, 300), locked_at: null, updated_at: now })
    .eq("id", row.id).in("status", ["scheduled", "dialing"]).select("id").maybeSingle();
  if (!updated || row.owner_alerted_at) return;
  const tz = await ownerTimezone(db, row.workspace_id, row.agent_id);
  const { data: contact } = row.contact_id ? await db.from("contacts").select("name").eq("id", row.contact_id).maybeSingle() : { data: null };
  const who = contact?.name ? `${contact.name} (${row.phone_e164})` : row.phone_e164;
  const text = `*Scheduled callback not completed*\nCustomer: ${who}\nPromised for: ${speakable(new Date(row.due_at), tz)}\nWhy: ${why}\n` +
    `${row.note ? `About: ${row.note}\n` : ""}Please call them yourself.\n— BuildStart`;
  await alertOwner(db, row.workspace_id, agent, text);
  await db.from("scheduled_calls").update({ owner_alerted_at: now }).eq("id", row.id);
  await notify(db, row.workspace_id, "callback", "Scheduled callback not completed", `${who}: ${why} Please call them yourself.`, "/app/calls");
}

/** engine-webhook: the call placed for a scheduled callback finished. Connected → done; otherwise retry, then alert. */
export async function applyCallbackResult(db: SupabaseClient, agent: Record<string, any>, engineCallId: string, connected: boolean, callRowId: string | null, endReason?: string) {
  const { data: row } = await db.from("scheduled_calls").select("*").eq("last_engine_call_id", engineCallId).eq("agent_id", agent.id).maybeSingle();
  if (!row) return;
  if (callRowId) await db.from("calls").update({ scheduled_call_id: row.id }).eq("id", callRowId);
  if (row.status !== "dialing") return;
  const now = new Date();
  if (connected) {
    await db.from("scheduled_calls").update({ status: "completed", result_call_id: callRowId, locked_at: null, last_error: null, updated_at: now.toISOString() }).eq("id", row.id);
    return;
  }
  const reason = String(endReason ?? "no answer").replace(/_/g, " ");
  if (/invalid|not.?on.?whatsapp/i.test(reason)) return failScheduledCall(db, row, agent, `The number can't be called (${reason}).`);
  if (row.attempts >= MAX_RING_ATTEMPTS) return failScheduledCall(db, row, agent, `No answer after ${row.attempts} tries (${reason}).`);
  await db.from("scheduled_calls").update({
    status: "scheduled", locked_at: null, last_error: `Try ${row.attempts}: ${reason}`.slice(0, 300),
    next_attempt_at: new Date(+now + RETRY_MINUTES * 60_000).toISOString(), updated_at: now.toISOString(),
  }).eq("id", row.id).eq("status", "dialing");
}
