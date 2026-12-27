// "Confirm by call" / "Confirm all by call" from the Bookings and Orders pages. Queues confirmation calls; the
// confirmation-dispatcher places them in priority order within calling hours.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess, requireUser, serviceClient } from "../_shared/supabase.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";
import { agentsConfirming } from "../_shared/skills/registry.ts";
import { enqueueBooking, enqueueOrder, setConfirmStatus } from "../_shared/confirmations.ts";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enqueue"), kind: z.enum(["booking", "order"]), id: z.string().uuid() }),
  z.object({ action: z.literal("preview_all"), kind: z.enum(["booking", "order"]), agent_id: z.string().uuid().optional() }),
  z.object({ action: z.literal("enqueue_all"), kind: z.enum(["booking", "order"]), agent_id: z.string().uuid().optional() }),
  z.object({ action: z.literal("cancel"), kind: z.enum(["booking", "order"]), id: z.string().uuid() }),
  z.object({ action: z.literal("cancel_all"), kind: z.enum(["booking", "order"]), agent_id: z.string().uuid().optional() }),
]);

const REASONS: Record<string, string> = {
  no_phone: "There's no phone number for this customer.",
  already_confirmed: "The customer already confirmed.",
  not_active: "This booking isn't active.",
  not_new: "Only new orders can be confirmed by call.",
  too_soon: "The booking starts too soon to call about it.",
  test_booking: "Test bookings aren't called.",
  test_order: "Test orders aren't called.",
  skill_off: "This agent no longer has the skill for this, so it doesn't make these calls.",
};

const BULK_DAYS = 7; // "Confirm all": bookings in the next 7 days, orders from the last 7 days

serveHandler("confirmation-calls", async (req) => {
  const body = Body.parse(await readJson(req));
  const table = body.kind === "booking" ? "bookings" : "orders";

  if (body.action === "enqueue" || body.action === "cancel") {
    const db = serviceClient();
    const { data: item } = await db.from(table).select("*").eq("id", body.id).maybeSingle();
    if (!item) throw new HttpError(404, "not_found", "Not found.");
    const { user } = await requireAgentAccess(req, item.agent_id);
    if (body.action === "cancel") {
      const { data: open } = await db.from("confirmation_calls").select("*").eq(body.kind === "booking" ? "booking_id" : "order_id", item.id).eq("status", "queued").maybeSingle();
      if (open) await setConfirmStatus(db, open, { status: "skipped", last_error: "Stopped by your team." });
      return json(req, { stopped: Boolean(open) });
    }
    await enforceRateLimit(db, `confirm-call:${user.id}`, 60, 3600, "Too many confirmation calls requested. Try again later.");
    if (!(await agentsConfirming(db, body.kind, [item.agent_id])).has(item.agent_id)) throw new HttpError(400, "skill_off", REASONS.skill_off!);
    const r = body.kind === "booking" ? await enqueueBooking(db, item, "manual", { userId: user.id }) : await enqueueOrder(db, item, "manual", { userId: user.id });
    if (!r.ok) throw new HttpError(400, r.reason, REASONS[r.reason] ?? "This can't be confirmed by call.");
    return json(req, { queued: true, id: r.id, existing: Boolean(r.existing) });
  }

  // Bulk: scoped to one agent (bookings) or the caller's workspace (orders).
  const user = await requireUser(req);
  const db = serviceClient();
  let workspaceId: string;
  if (body.agent_id) {
    workspaceId = (await requireAgentAccess(req, body.agent_id)).workspace.id;
  } else {
    const { data: m } = await db.from("workspace_members").select("workspace_id").eq("user_id", user.id).order("created_at").limit(1).maybeSingle();
    if (!m) throw new HttpError(404, "not_found", "No workspace.");
    workspaceId = m.workspace_id;
    const { data: ws } = await db.from("workspaces").select("status").eq("id", workspaceId).single();
    if (ws?.status !== "active") throw new HttpError(403, "workspace_suspended", "This workspace isn't active.");
  }

  if (body.action === "cancel_all") {
    let q = db.from("confirmation_calls").select("*").eq("workspace_id", workspaceId).eq("kind", body.kind).eq("status", "queued");
    if (body.agent_id) q = q.eq("agent_id", body.agent_id);
    const { data: rows } = await q.limit(1000);
    for (const r of rows ?? []) await setConfirmStatus(db, r, { status: "skipped", last_error: "Stopped by your team." });
    return json(req, { stopped: rows?.length ?? 0 });
  }

  const now = Date.now();
  let q = db.from(table).select("*").eq("workspace_id", workspaceId).eq("is_test", false);
  if (body.agent_id) q = q.eq("agent_id", body.agent_id);
  q = body.kind === "booking"
    ? q.in("status", ["pending", "confirmed"]).is("customer_confirmed_at", null).gte("starts_at", new Date(now + 2 * 3600_000).toISOString()).lt("starts_at", new Date(now + BULK_DAYS * 86_400_000).toISOString()).order("starts_at")
    : q.eq("status", "new").gte("created_at", new Date(now - BULK_DAYS * 86_400_000).toISOString()).order("created_at");
  const { data: items } = await q.limit(500);
  const { data: open } = await db.from("confirmation_calls").select("booking_id,order_id").eq("workspace_id", workspaceId).eq("kind", body.kind).in("status", ["queued", "calling"]);
  const openIds = new Set((open ?? []).map((o) => o.booking_id ?? o.order_id));
  const able = await agentsConfirming(db, body.kind, (items ?? []).map((i) => i.agent_id));
  const candidates = (items ?? []).filter((i) => able.has(i.agent_id) && !openIds.has(i.id) && (i.customer_phone || i.contact_id));

  if (body.action === "preview_all") return json(req, { count: candidates.length, already_queued: openIds.size });

  await enforceRateLimit(db, `confirm-all:${user.id}`, 10, 3600, "Too many requests. Try again later.");
  let queued = 0, skipped = 0;
  for (const item of candidates) {
    const r = body.kind === "booking" ? await enqueueBooking(db, item, "bulk", { userId: user.id }) : await enqueueOrder(db, item, "bulk", { userId: user.id });
    if (r.ok && !r.existing) queued++; else skipped++;
  }
  return json(req, { queued, skipped });
});
