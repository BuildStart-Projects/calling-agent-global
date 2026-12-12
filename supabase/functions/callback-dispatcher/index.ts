// Runs every minute (pg_cron bs-callback-dispatcher). Places the callbacks customers asked for, at the promised time.
// Uses the line the customer called on (WhatsApp or landline) and falls back to the other line if that one is down.
// Retries unanswered calls; if the callback can't be made, the owner is alerted on WhatsApp to call the customer.
import { serveHandler, HttpError, json, log } from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { isServiceOrCron } from "../_shared/cron.ts";
import { engine } from "../_shared/engine.ts";
import { speakableCall } from "../_shared/elevenlabs.ts";
import { hasCredits } from "../_shared/credits.ts";
import { getMarket, localState } from "../_shared/entitlements.ts";
import { landlineFor } from "../_shared/landline.ts";
import { agentProfile, renderCampaignContext } from "../_shared/campaigns.ts";
import { UNAVAILABLE_GIVE_UP_MINUTES } from "../_shared/callbacks.ts";
import { failScheduledCall } from "../_shared/callback-results.ts";

const STALE_DIAL_MS = 20 * 60_000;

serveHandler("callback-dispatcher", async (req, { requestId }) => {
  if (!isServiceOrCron(req)) throw new HttpError(401, "unauthorized", "Service only.");
  const db = serviceClient();
  const now = new Date();
  const stats = { due: 0, dialed: 0, waiting: 0, failed: 0, cancelled: 0 };

  // A dial with no result webhook for 20 minutes: treat as unanswered and retry.
  await db.from("scheduled_calls").update({ status: "scheduled", locked_at: null, next_attempt_at: now.toISOString(), last_error: "No result from the call", updated_at: now.toISOString() })
    .eq("status", "dialing").lt("locked_at", new Date(+now - STALE_DIAL_MS).toISOString());

  const { data: due } = await db.from("scheduled_calls").select("*").eq("status", "scheduled").lte("due_at", now.toISOString()).order("due_at").limit(50);
  for (const row of due ?? []) {
    if (row.next_attempt_at && new Date(row.next_attempt_at) > now) continue;
    stats.due++;
    // Claim it (another run may be working on it).
    const { data: claimed } = await db.from("scheduled_calls").update({ status: "dialing", locked_at: now.toISOString(), updated_at: now.toISOString() })
      .eq("id", row.id).eq("status", "scheduled").select("id").maybeSingle();
    if (!claimed) continue;
    const { data: agent } = await db.from("agents").select("*").eq("id", row.agent_id).maybeSingle();
    if (!agent) { await db.from("scheduled_calls").update({ status: "cancelled", last_error: "Agent deleted", locked_at: null }).eq("id", row.id); stats.cancelled++; continue; }

    const wait = async (why: string, minutes: number) => {
      // Can't call right now: keep trying for an hour past the promised time, then hand it to the owner.
      if (+now - +new Date(row.due_at) > UNAVAILABLE_GIVE_UP_MINUTES * 60_000) { await failScheduledCall(db, row, agent, why); stats.failed++; return; }
      await db.from("scheduled_calls").update({ status: "scheduled", locked_at: null, last_error: why.slice(0, 300), next_attempt_at: new Date(+now + minutes * 60_000).toISOString(), updated_at: now.toISOString() }).eq("id", row.id);
      stats.waiting++;
    };

    try {
      // The customer opted out since: don't call.
      const [{ data: dnc }, { data: contact }] = await Promise.all([
        db.from("dnc_list").select("phone_e164").eq("workspace_id", row.workspace_id).eq("phone_e164", row.phone_e164).maybeSingle(),
        row.contact_id ? db.from("contacts").select("name,do_not_contact").eq("id", row.contact_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      if (dnc || contact?.do_not_contact) {
        await db.from("scheduled_calls").update({ status: "cancelled", last_error: "The customer asked not to be contacted", locked_at: null }).eq("id", row.id);
        stats.cancelled++; continue;
      }
      const { data: ws } = await db.from("workspaces").select("status").eq("id", row.workspace_id).maybeSingle();
      if (ws?.status !== "active") { await wait("The account isn't active.", 5); continue; }

      // Minutes (local packages) or credits (global).
      const market = await getMarket(db, row.workspace_id);
      let maxSeconds: number | undefined;
      if (market === "local") {
        const st = await localState(db, row.workspace_id);
        if (!st.active) { await wait("The package has ended.", 5); continue; }
        if ((st.call_seconds_remaining ?? 0) <= 0) { await wait("No call minutes are left.", 5); continue; }
        maxSeconds = Math.max(1, Math.min(900, st.call_seconds_remaining ?? 0));
      } else if (!(await hasCredits(db, row.workspace_id, 1))) { await wait("The account is out of credits.", 5); continue; }

      if (agent.status !== "live") { await wait("The agent isn't live.", 5); continue; }
      // Which line: the one the customer used, else the other one.
      const { line } = await landlineFor(db, row.workspace_id);
      const landlineOk = Boolean(line && line.outbound_enabled && line.agent_id === agent.id && row.phone_e164.startsWith("+94"));
      const whatsappOk = agent.wa_status === "connected" && Boolean(agent.engine_session_id);
      const via = row.channel === "landline" ? (landlineOk ? "landline" : whatsappOk ? "whatsapp" : null) : (whatsappOk ? "whatsapp" : landlineOk ? "landline" : null);
      if (!via) { await wait(row.channel === "landline" ? "The landline isn't available." : "WhatsApp is disconnected.", 5); continue; }

      const p = await speakableCall(db, agent, { phone: row.phone_e164, greeting: await callbackGreeting(db, agent.id), context: await callbackContext(db, row, agent), ...(maxSeconds ? { max_call_seconds: maxSeconds } : {}) });
      try {
        const r = via === "landline" ? await engine.startLandlineCall({ agent_id: agent.id, ...p }) : await engine.startCall(agent.engine_session_id, p);
        await db.from("scheduled_calls").update({ attempts: row.attempts + 1, last_engine_call_id: r.call_id ?? null, locked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", row.id);
        stats.dialed++;
      } catch (e) {
        const msg = `${String(e)} ${String((e as { detail?: string }).detail ?? "")}`;
        if (/invalid_phone|invalid|not.?on.?whatsapp/i.test(msg) && !/busy/i.test(msg)) { await failScheduledCall(db, row, agent, "The number can't be called."); stats.failed++; continue; }
        // Line full / engine busy: try again shortly.
        await wait(/line_busy|busy|409|in.?call/i.test(msg) ? "The line was busy." : "The call couldn't be placed.", /line_busy|busy|409/i.test(msg) ? 1 : 3);
        log("callback-dispatcher", requestId, { scheduled_call: row.id, dial_error: msg.slice(0, 200) });
      }
    } catch (e) {
      log("callback-dispatcher", requestId, { scheduled_call: row.id, error: String(e).slice(0, 300) });
      await db.from("scheduled_calls").update({ status: "scheduled", locked_at: null, next_attempt_at: new Date(+now + 2 * 60_000).toISOString() }).eq("id", row.id).eq("status", "dialing");
    }
  }
  return json(req, stats);
});

/** The agent's "returning your call" line (already in the agent's language). */
async function callbackGreeting(db: ReturnType<typeof serviceClient>, agentId: string): Promise<string> {
  const { data } = await db.from("channel_configs").select("callback_greeting").eq("agent_id", agentId).eq("channel", "calling").maybeSingle();
  return (data?.callback_greeting as string | null)?.trim() ?? "";
}

async function callbackContext(db: ReturnType<typeof serviceClient>, row: Record<string, any>, agent: Record<string, any>): Promise<string> {
  const parts = ["SCHEDULED CALLBACK: the customer asked us to call them back at this time, and we promised to. Start by saying you're calling back as promised, then help them."];
  if (row.requested_text) parts.push(`What they said about the time: "${row.requested_text}".`);
  if (row.note) parts.push(`What to talk about: ${row.note}`);
  if (row.origin_call_id) {
    const { data: prev } = await db.from("calls").select("summary").eq("engine_call_id", row.origin_call_id).maybeSingle();
    if (prev?.summary) parts.push(`Summary of the earlier call: ${String(prev.summary).slice(0, 800)}`);
  }
  if (row.campaign_target_id) {
    const { data: t } = await db.from("campaign_targets").select("*, campaign:campaigns(*)").eq("id", row.campaign_target_id).maybeSingle();
    if (t?.campaign) {
      try { parts.push(await renderCampaignContext(db, t.campaign, t, (await agentProfile(db, agent)).name)); } catch { /* the callback still goes ahead */ }
    }
  }
  parts.push("If they ask to be called later again, use schedule_callback.");
  return parts.join("\n");
}
