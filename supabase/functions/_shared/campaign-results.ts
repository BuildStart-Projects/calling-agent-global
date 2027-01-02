// Applies a campaign call result to its target: completes it, or schedules a retry / final no-answer message. Then saves what
// the customer answered, for the results table.
import { claimContact, getMarket } from "./entitlements.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { engine, messagesOn } from "./engine.ts";
import { agentProfile, fillVars, firstName, type Schedule } from "./campaigns.ts";
import { answersPrompt, cleanAnswer, collectFields, type Line } from "./campaign-fields.ts";
import { chargeUsage } from "./credits.ts";
import { aiGenerate, MODELS, parseJsonObject } from "./llm.ts";
import { isCampaignOutcome } from "./skills/registry.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function onCampaignCall(db: SupabaseClient, agent: Record<string, any>, targetId: string, result: "answered" | "no_answer" | "busy" | "failed", callId: string) {
  if (!UUID.test(targetId)) return;
  const { data: t } = await db.from("campaign_targets").select("*, campaign:campaigns(id,agent_id,schedule,status,channel)").eq("id", targetId).maybeSingle();
  if (!t || t.campaign?.agent_id !== agent.id) return; // client_ref must belong to this agent
  const s = (t.campaign.schedule ?? {}) as Schedule;
  if (result === "answered") {
    const callbackRetry = t.outcome === "callback_requested" && t.callback_at;
    await db.from("campaign_targets").update({
      status: callbackRetry ? "queued" : t.outcome === "do_not_call" ? "opted_out" : "completed",
      next_attempt_at: callbackRetry ? t.callback_at : t.next_attempt_at, last_call_id: callId, locked_at: null,
      outcome: t.outcome ?? "unknown",
    }).eq("id", t.id);
    return;
  }
  const maxAttempts = 1 + Math.min(3, Math.max(0, s.retries?.max ?? 1));
  const spacing = Math.max(30, s.retries?.spacing_minutes ?? 120) * 60_000;
  if (result !== "failed" && t.attempts < maxAttempts && t.campaign.status !== "cancelled") {
    await db.from("campaign_targets").update({ status: "queued", next_attempt_at: new Date(Date.now() + spacing).toISOString(), last_call_id: callId, locked_at: null }).eq("id", t.id);
    return;
  }
  await db.from("campaign_targets").update({ status: result === "failed" ? "failed" : result, last_call_id: callId, locked_at: null }).eq("id", t.id);
  const msg = s.no_answer_message;
  if (result !== "failed" && t.campaign.channel !== "landline" && msg?.enabled && msg.text && messagesOn(agent) && !t.final_message_sent && agent.engine_session_id && agent.wa_status === "connected") {
    try {
      // Local packages: the follow-up counts as a contact; skip it if the contact limit is reached (global: always allowed).
      if (!t.contact_id || !(await claimContact(db, agent.workspace_id, t.contact_id, "campaign_follow_up"))) {
        if ((await getMarket(db, agent.workspace_id)) === "local") { console.log(JSON.stringify({ where: "campaign_no_answer_msg", skipped: "contact_limit", target: t.id })); return; }
      }
      await engine.sendText(agent.engine_session_id, t.phone_e164, fillVars(msg.text, { first_name: firstName(t.name), business_name: (await agentProfile(db, agent)).name, ...(t.variables ?? {}) }));
      await db.from("campaign_targets").update({ final_message_sent: true }).eq("id", t.id);
    } catch (e) { console.error(JSON.stringify({ where: "campaign_no_answer_msg", error: String(e) })); }
  }
}

/**
 * After an answered campaign call (or the callback a customer asked for on one): saves their answers in the results table.
 * Runs after everything else about the call is saved; if it fails, the call's own result and note are still there.
 */
export async function saveAnswers(db: SupabaseClient, agent: Record<string, any>, d: Record<string, any>, ask: typeof aiGenerate = aiGenerate) {
  let id = d.client_ref as string | null | undefined;
  const isCallback = !id;
  if (!id) {
    if (d.direction === "inbound" || !d.call_id) return;
    const { data: back } = await db.from("scheduled_calls").select("campaign_target_id").eq("last_engine_call_id", d.call_id).eq("agent_id", agent.id).maybeSingle();
    id = back?.campaign_target_id;
  }
  if (!id || !UUID.test(id)) return;
  const { data: t } = await db.from("campaign_targets").select("*, campaign:campaigns(id,agent_id,script)").eq("id", id).maybeSingle();
  if (!t || t.campaign?.agent_id !== agent.id) return;

  let note = t.outcome_summary as string | null;
  if (isCallback) { // the callback is its own call: its result replaces "call back later"
    const said = ((d.tool_invocations ?? []) as Array<{ name: string; args?: any }>).filter((x) => x.name === "record_campaign_outcome").at(-1)?.args;
    if (isCampaignOutcome(said?.outcome) && said.outcome !== "unknown") {
      note = said.summary ? String(said.summary).slice(0, 500) : note;
      await db.from("campaign_targets").update({ outcome: said.outcome, outcome_summary: note, last_call_id: d.call_id, ...(said.outcome === "do_not_call" ? { status: "opted_out" } : {}) }).eq("id", t.id);
    }
  }

  const transcript = ((d.transcripts ?? []) as Line[]).filter((x) => x?.text?.trim());
  if (!transcript.some((x) => x.role !== "assistant")) {
    if (!note && Number(d.duration_seconds ?? 0) > 0) await db.from("campaign_targets").update({ outcome_summary: "Picked up but didn't say anything." }).eq("id", t.id);
    return;
  }
  const fields = collectFields(t.campaign.script?.collect_fields);
  if (!fields.length) return;
  const { tz } = await agentProfile(db, agent);
  const p = answersPrompt(fields, { at: new Date(d.started_at ?? Date.now()), tz, purpose: t.campaign.script?.purpose, summary: note, transcript });
  const res = await ask({ model: MODELS.summarizer, messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], maxTokens: 1000, temperature: 0 });
  await chargeUsage(db, { workspaceId: agent.workspace_id, agentId: agent.id, agentKind: "calling", meter: "call_analysis_tokens", usage: res.usage, refType: "call", refId: d.call_id });
  const j = parseJsonObject<Record<string, unknown>>(res.text);
  if (!j) return;
  const got = Object.fromEntries(fields.flatMap((f, i) => { const v = cleanAnswer(f.type, j[String(i + 1)]); return v === null ? [] : [[f.key, v]]; }));
  // An earlier call's answers stay unless this call gave a new one.
  if (Object.keys(got).length) await db.from("campaign_targets").update({ collected: { ...(t.collected ?? {}), ...got } }).eq("id", t.id);
}
