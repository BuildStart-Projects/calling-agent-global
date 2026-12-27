// Runs every minute (pg_cron bs-confirmation-dispatcher). Confirmation calls for bookings and orders:
//  1. Queues automatic day-before confirmations for agents with the Bookings skill on (auto_confirm_calls, day window in business time).
//  2. Places queued calls in priority order (soonest booking / oldest order first), at most one new dial per agent per
//     run, only when the agent has no other automated call in progress (campaigns, callbacks, confirmations), with a
//     gap between dials and a daily cap, inside calling hours. Same line as the customer's last call (landline for
//     local accounts), else WhatsApp.
import { serveHandler, HttpError, json, log } from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { isServiceOrCron } from "../_shared/cron.ts";
import { engine } from "../_shared/engine.ts";
import { speakableCall } from "../_shared/elevenlabs.ts";
import { hasCredits } from "../_shared/credits.ts";
import { getMarket, localState } from "../_shared/entitlements.ts";
import { landlineFor } from "../_shared/landline.ts";
import { platformSetting } from "../_shared/campaigns.ts";
import { agentsConfirming } from "../_shared/skills/registry.ts";
import { validTz } from "../_shared/callbacks.ts";
import {
  autoConfirmWindow, callingWindow, confirmationContext, confirmationGreeting, confirmProfile, confirmSettings, enqueueBooking,
  inWindow, loadItem, nextWindowStart, setConfirmStatus, type ConfirmRow,
} from "../_shared/confirmations.ts";

const STALE_CALL_MS = 20 * 60_000;
type Db = ReturnType<typeof serviceClient>;

serveHandler("confirmation-dispatcher", async (req, { requestId }) => {
  if (!isServiceOrCron(req)) throw new HttpError(401, "unauthorized", "Service only.");
  const db = serviceClient();
  const now = new Date();
  const s = await confirmSettings(db);
  const quiet = await platformSetting(db, "campaign_safety", { quiet_start: "21:00", quiet_end: "08:00" });
  const stats = { auto_queued: 0, dialed: 0, waiting: 0, skipped: 0, expired: 0 };

  // A call with no result for 20 minutes: treat as unanswered (retry later).
  const { data: stale } = await db.from("confirmation_calls").select("*").eq("status", "calling").lt("locked_at", new Date(+now - STALE_CALL_MS).toISOString());
  for (const r of stale ?? []) await setConfirmStatus(db, r, { status: "queued", locked_at: null, next_attempt_at: new Date(+now + s.retry_minutes * 60_000).toISOString(), last_error: "No result from the call" });

  // 1. Automatic day-before booking confirmations.
  stats.auto_queued = await queueAutomatic(db, now, s).catch((e) => { log("confirmation-dispatcher", requestId, { auto_error: String(e).slice(0, 300) }); return 0; });

  // 2. Due calls, most urgent first.
  const { data: queued } = await db.from("confirmation_calls").select("*").eq("status", "queued").lte("not_before", now.toISOString()).order("priority_at").limit(300);
  const byAgent = new Map<string, ConfirmRow[]>();
  for (const r of queued ?? []) {
    if (r.next_attempt_at && new Date(r.next_attempt_at) > now) continue;
    if (r.not_after && new Date(r.not_after) <= now) {
      await setConfirmStatus(db, r, { status: r.attempts > 0 ? "no_answer" : "failed", locked_at: null, last_error: r.attempts > 0 ? `No answer after ${r.attempts} tries.` : (r.last_error ?? "Couldn't call in time.") });
      stats.expired++; continue;
    }
    byAgent.set(r.agent_id, [...(byAgent.get(r.agent_id) ?? []), r]);
  }

  for (const [agentId, rows] of byAgent) {
    try {
      const r = await dialNext(db, agentId, rows, now, s, quiet);
      stats[r]++;
    } catch (e) {
      log("confirmation-dispatcher", requestId, { agent: agentId, error: String(e).slice(0, 300) });
    }
  }
  return json(req, stats);
});

/** Queues today's day-before confirmations (agents with Bookings and auto_confirm_calls on). */
async function queueAutomatic(db: Db, now: Date, s: Awaited<ReturnType<typeof confirmSettings>>): Promise<number> {
  const { data: settings } = await db.from("booking_settings").select("agent_id,timezone,auto_confirm_calls, agent:agents!inner(id,workspace_id,status)").eq("auto_confirm_calls", true);
  const booking = await agentsConfirming(db, "booking"); // Bookings on, as the main skill or a helper
  let n = 0;
  for (const bs of settings ?? []) {
    const agent = (bs as any).agent;
    if (!agent || !booking.has(agent.id) || agent.status !== "live") continue;
    const tz = validTz(bs.timezone);
    const { data: bookings } = await db.from("bookings").select("*").eq("agent_id", bs.agent_id).eq("is_test", false).in("status", ["pending", "confirmed"])
      .is("customer_confirmed_at", null).gte("starts_at", new Date(+now + 2 * 3600_000).toISOString()).lt("starts_at", new Date(+now + 50 * 3600_000).toISOString()).limit(200);
    for (const b of bookings ?? []) {
      const w = autoConfirmWindow(b, now, tz, s);
      if (!w) continue;
      // Once per booking: skip if an automatic call was already queued for it (or any call is open).
      const { data: prior } = await db.from("confirmation_calls").select("id").eq("booking_id", b.id).or("trigger.eq.auto,status.in.(queued,calling)").limit(1);
      if (prior?.length) continue;
      const r = await enqueueBooking(db, b, "auto", { notBefore: w.notBefore, notAfter: w.notAfter });
      if (r.ok && !r.existing) n++;
    }
  }
  return n;
}

/** Dials the most urgent due call for one agent, if the agent is free. */
async function dialNext(db: Db, agentId: string, rows: ConfirmRow[], now: Date, s: Awaited<ReturnType<typeof confirmSettings>>, quiet: { quiet_start: string; quiet_end: string }): Promise<"dialed" | "waiting" | "skipped"> {
  const { data: agent } = await db.from("agents").select("*").eq("id", agentId).maybeSingle();
  if (!agent) return "waiting";
  const profile = await confirmProfile(db, agent);

  // Calling hours (per row: automatic calls use the day window). Rows outside their window wait for it to open.
  const ready: ConfirmRow[] = [];
  for (const r of rows) {
    const win = callingWindow(r.trigger, s, quiet);
    if (inWindow(now, profile.tz, win)) ready.push(r);
    else await db.from("confirmation_calls").update({ next_attempt_at: nextWindowStart(now, profile.tz, win).toISOString() }).eq("id", r.id).eq("status", "queued");
  }
  if (!ready.length) return "waiting";

  // Account and agent.
  const { data: ws } = await db.from("workspaces").select("status").eq("id", agent.workspace_id).maybeSingle();
  if (ws?.status !== "active" || agent.status !== "live") return hold(db, ready, "The agent isn't live.", 10);
  let maxSeconds = s.max_call_seconds;
  if ((await getMarket(db, agent.workspace_id)) === "local") {
    const st = await localState(db, agent.workspace_id);
    if (!st.active) return hold(db, ready, "The package has ended.", 30);
    if ((st.call_seconds_remaining ?? 0) <= 0) return hold(db, ready, "No call minutes are left.", 30);
    maxSeconds = Math.max(1, Math.min(maxSeconds, st.call_seconds_remaining ?? 0));
  } else if (!(await hasCredits(db, agent.workspace_id, 1))) return hold(db, ready, "The account is out of credits.", 30);

  // Rate limits: daily cap and the gap since this agent's last automated dial (confirmations and campaigns).
  const { count: today } = await db.from("confirmation_calls").select("id", { count: "exact", head: true }).eq("agent_id", agentId).gte("dialed_at", new Date(+now - 86_400_000).toISOString());
  if ((today ?? 0) >= s.daily_cap) return hold(db, ready, "Daily limit of confirmation calls reached.", 60);
  const [{ data: lastConfirm }, { data: lastCampaign }] = await Promise.all([
    db.from("confirmation_calls").select("dialed_at").eq("agent_id", agentId).not("dialed_at", "is", null).order("dialed_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("campaigns").select("last_dial_at").eq("agent_id", agentId).not("last_dial_at", "is", null).order("last_dial_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const last = Math.max(+new Date(lastConfirm?.dialed_at ?? 0), +new Date(lastCampaign?.last_dial_at ?? 0));
  if (+now - last < s.gap_seconds * 1000) return "waiting";

  // Lines and what's already in progress on this agent (campaign calls, callbacks, confirmations).
  const { line } = await landlineFor(db, agent.workspace_id);
  const landlineOk = Boolean(line && line.outbound_enabled && line.agent_id === agent.id);
  const whatsappOk = agent.wa_status === "connected" && Boolean(agent.engine_session_id);
  const busy = await inProgress(db, agentId);

  for (const row of ready) {
    const item = await loadItem(db, row);
    if (!item) { await setConfirmStatus(db, row, { status: "skipped", locked_at: null, last_error: "No longer needs confirming." }); continue; }
    const via = await pickLine(db, row, landlineOk, whatsappOk);
    if (!via) return hold(db, [row], "No line available (WhatsApp disconnected and no landline).", 10);
    // One automated WhatsApp call at a time per agent; the landline up to its call limit.
    if (via === "whatsapp" ? busy.whatsapp + busy.unknown > 0 : busy.landline >= (line?.max_calls ?? 1)) return "waiting";

    const { data: claimed } = await db.from("confirmation_calls").update({ status: "calling", locked_at: now.toISOString(), updated_at: now.toISOString() })
      .eq("id", row.id).eq("status", "queued").select("id").maybeSingle();
    if (!claimed) continue;
    await db.from(row.kind === "booking" ? "bookings" : "orders").update({ confirm_call_status: "calling" }).eq("id", item.id);
    const price = row.kind === "booking" && item.service_id ? await servicePrice(db, item.service_id) : null;
    const p = await speakableCall(db, agent, {
      phone: row.phone_e164,
      greeting: await confirmationGreeting(row, item, profile),
      context: confirmationContext(row, item, { business: profile.business, tz: profile.tz, price }),
      max_call_seconds: maxSeconds,
    });
    try {
      const r = via === "landline" ? await engine.startLandlineCall({ agent_id: agent.id, ...p }) : await engine.startCall(agent.engine_session_id, p);
      await db.from("confirmation_calls").update({ attempts: row.attempts + 1, dialed_at: new Date().toISOString(), channel: via, last_engine_call_id: r.call_id ?? null, last_error: null }).eq("id", row.id);
      return "dialed";
    } catch (e) {
      const msg = `${String(e)} ${String((e as { detail?: string }).detail ?? "")}`;
      if (/invalid_phone|not.?on.?whatsapp/i.test(msg) && !/busy/i.test(msg)) {
        // Not on WhatsApp: try the landline once if this account has one; otherwise give up.
        if (via === "whatsapp" && landlineOk && row.phone_e164.startsWith("+94")) {
          await setConfirmStatus(db, row, { status: "queued", locked_at: null, channel: "landline", last_error: "Not on WhatsApp, trying the landline." });
          return "waiting";
        }
        await setConfirmStatus(db, row, { status: "failed", locked_at: null, last_error: "The number can't be called." });
        return "skipped";
      }
      // Line full / engine busy / temporary error: back in the queue shortly (no attempt used).
      await setConfirmStatus(db, row, { status: "queued", locked_at: null, next_attempt_at: new Date(Date.now() + (/busy|409/i.test(msg) ? 60_000 : 3 * 60_000)).toISOString(), last_error: /busy|409/i.test(msg) ? "The line was busy." : "The call couldn't be placed." });
      return "waiting";
    }
  }
  return "skipped";
}

/** Keep rows queued and note why (they're retried; they expire at their deadline). */
async function hold(db: Db, rows: ConfirmRow[], why: string, minutes: number): Promise<"waiting"> {
  const at = new Date(Date.now() + minutes * 60_000).toISOString();
  for (const r of rows) await db.from("confirmation_calls").update({ last_error: why, next_attempt_at: at, updated_at: new Date().toISOString() }).eq("id", r.id).eq("status", "queued");
  return "waiting";
}

/** Same line as the customer's last call (landline only for local accounts with a line), else WhatsApp. */
async function pickLine(db: Db, row: ConfirmRow, landlineOk: boolean, whatsappOk: boolean): Promise<"whatsapp" | "landline" | null> {
  const canLandline = landlineOk && row.phone_e164.startsWith("+94");
  if (row.channel === "landline" && canLandline) return "landline"; // set after a "not on WhatsApp" failure
  let q = db.from("calls").select("channel").eq("workspace_id", row.workspace_id).order("created_at", { ascending: false }).limit(1);
  q = row.contact_id ? q.or(`contact_id.eq.${row.contact_id},caller_number.eq.${row.phone_e164}`) : q.eq("caller_number", row.phone_e164);
  const { data: last } = await q.maybeSingle();
  if (last?.channel === "landline" && canLandline) return "landline";
  if (whatsappOk) return "whatsapp";
  return canLandline ? "landline" : null;
}

/** Automated outbound calls in progress on this agent, by line. */
async function inProgress(db: Db, agentId: string): Promise<{ whatsapp: number; landline: number; unknown: number }> {
  const { data: camps } = await db.from("campaigns").select("id,channel").eq("agent_id", agentId).in("status", ["running", "paused"]);
  const ids = (camps ?? []).map((c) => c.id);
  const landlineCamps = new Set((camps ?? []).filter((c) => c.channel === "landline").map((c) => c.id));
  const [{ data: targets }, { data: confirms }, { count: callbacks }] = await Promise.all([
    ids.length ? db.from("campaign_targets").select("campaign_id").in("campaign_id", ids).eq("status", "calling") : Promise.resolve({ data: [] as Array<{ campaign_id: string }> }),
    db.from("confirmation_calls").select("channel").eq("agent_id", agentId).eq("status", "calling"),
    db.from("scheduled_calls").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("status", "dialing"),
  ]);
  const out = { whatsapp: 0, landline: 0, unknown: callbacks ?? 0 };
  for (const t of targets ?? []) out[landlineCamps.has(t.campaign_id) ? "landline" : "whatsapp"]++;
  for (const c of confirms ?? []) out[c.channel === "landline" ? "landline" : "whatsapp"]++;
  return out;
}

async function servicePrice(db: Db, serviceId: string): Promise<string | null> {
  const { data } = await db.from("catalog_items").select("price_minor,price_from,currency").eq("id", serviceId).maybeSingle();
  if (data?.price_minor == null) return null;
  return `${data.price_from ? "from " : ""}${(data.price_minor / 100).toFixed(data.price_minor % 100 ? 2 : 0)} ${data.currency}`;
}
