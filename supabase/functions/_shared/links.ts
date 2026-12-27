// Which call or chat a lead, booking or order came from, and which lead became which booking or order.
// Links are extra: if saving one fails, the booking, order or lead itself is still fine.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type From = { db: SupabaseClient; agentId: string; contactId: string | null; callId?: string | null; conversationId?: string | null; sandbox?: boolean };
export const fromCtx = (c: { db: SupabaseClient; agent: Record<string, any>; contact: { id: string } | null; callId?: string | null; conversationId?: string | null; sandbox?: boolean }): From =>
  ({ db: c.db, agentId: c.agent.id, contactId: c.contact?.id ?? null, callId: c.callId, conversationId: c.conversationId, sandbox: c.sandbox });

const DAY = 86_400_000;
const failed = (what: string, agent: string, error: { message: string } | null) => { if (error) console.error(JSON.stringify({ where: "links", what, agent, error: error.message })); };
/** Where a row came from. */
export const origin = (f: From) => ({ ...(f.callId ? { engine_call_id: f.callId } : {}), ...(f.conversationId ? { conversation_id: f.conversationId } : {}) });

/** A booking or order was made: remember its call or chat, and mark the customer's newest open lead (up to 30 days old) as won. */
export async function linkResult(f: From, table: "bookings" | "orders", id: string): Promise<void> {
  try {
    if (f.callId || f.conversationId) failed(table, f.agentId, (await f.db.from(table).update(origin(f)).eq("id", id)).error);
    if (!f.contactId) return;
    const { data: lead } = await f.db.from("leads").select("id").eq("agent_id", f.agentId).eq("contact_id", f.contactId).eq("is_test", Boolean(f.sandbox))
      .in("status", ["new", "contacted", "qualified"]).gte("created_at", new Date(Date.now() - 30 * DAY).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (lead) failed("lead", f.agentId, (await f.db.from("leads").update({ status: "won", [table === "bookings" ? "booking_id" : "order_id"]: id }).eq("id", lead.id)).error);
  } catch (e) { failed(table, f.agentId, e as Error); }
}

/** Requests that a booking or order made in the same conversation has already answered. Questions, quotes and calls back stay open. */
const ANSWERED = /^(ready_to_buy|interested|booking|order|booking_request|order_request|appointment|purchase|call_request)$/;

/** For a lead saved after the booking or order in the same call or chat: what it became, and the lead that already has it. */
export async function madeBefore(f: From, intent: string): Promise<{ values: Record<string, unknown>; leadId: string | null }> {
  const none = { values: {}, leadId: null };
  if (!f.contactId || (!f.callId && !f.conversationId) || !ANSWERED.test(intent)) return none;
  try {
    const newest = async (table: "bookings" | "orders") => {
      let q = f.db.from(table).select("id").eq("agent_id", f.agentId).eq("contact_id", f.contactId!).neq("status", "cancelled");
      // A chat goes on for months; a call doesn't.
      q = f.callId ? q.eq("engine_call_id", f.callId) : q.eq("conversation_id", f.conversationId!).gte("created_at", new Date(Date.now() - DAY).toISOString());
      return (await q.order("created_at", { ascending: false }).limit(1).maybeSingle()).data?.id as string | undefined;
    };
    const [booking, order] = [await newest("bookings"), await newest("orders")];
    if (!booking && !order) return none;
    const own = async (column: string, id?: string) => (id ? (await f.db.from("leads").select("id").eq("agent_id", f.agentId).eq(column, id).limit(1).maybeSingle()).data?.id as string | undefined : undefined);
    return { values: { status: "won", ...(booking ? { booking_id: booking } : {}), ...(order ? { order_id: order } : {}) }, leadId: await own("booking_id", booking) ?? await own("order_id", order) ?? null };
  } catch (e) { failed("lead", f.agentId, e as Error); return none; }
}
