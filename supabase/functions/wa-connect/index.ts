// WhatsApp session lifecycle for an agent (engine owns the session; we only proxy, scoped to the caller's agent).
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { engine } from "../_shared/engine.ts";
import { compileAgent } from "../_shared/compile-agent.ts";
import { notify } from "../_shared/runtime-tools.ts";
import { isLandlineAgent } from "../_shared/landline.ts";
import { liveOnConnect } from "../_shared/live-on-connect.ts";

const Body = z.object({ agent_id: z.string().uuid(), action: z.enum(["start", "status", "regenerate", "disconnect", "remove"]) });

serveHandler("wa-connect", async (req) => {
  const { agent_id, action } = Body.parse(await readJson(req));
  const { db, agent, workspace, user, role } = await requireAgentAccess(req, agent_id);

  if (action === "start") {
    if (!user.email_confirmed_at) throw new HttpError(403, "email_unverified", "Verify your email before connecting WhatsApp.");
    // Register the agent config with the engine BEFORE creating the session (first call is never silent).
    const res = await compileAgent(db, agent_id, { pushEngine: true });
    if (res.engineError) throw new HttpError(502, "engine_sync", "Couldn't reach the voice engine. Please try again in a moment.");
    const s = await engine.createSession(agent_id);
    await db.from("agents").update({ engine_session_id: s.id, wa_status: "qr" }).eq("id", agent_id);
    return json(req, await currentStatus(db, { ...agent, engine_session_id: s.id }, workspace.id));
  }
  if (action === "status") return json(req, await currentStatus(db, agent, workspace.id));
  if (action === "disconnect") {
    if (role === "member") throw new HttpError(403, "forbidden", "Only the workspace owner or an admin can disconnect WhatsApp.");
    return json(req, await disconnect(db, agent, workspace.id));
  }
  if (!agent.engine_session_id) throw new HttpError(409, "no_session", "WhatsApp isn't connected yet.");
  if (action === "regenerate") {
    try { await engine.pair(agent.engine_session_id); } catch { /* already pairing */ }
    return json(req, await currentStatus(db, agent, workspace.id));
  }
  // remove
  try { await engine.deleteSession(agent.engine_session_id); } catch { /* already gone */ }
  await db.from("agents").update({ engine_session_id: null, wa_status: "not_connected", wa_jid: null, wa_phone: null }).eq("id", agent_id);
  return json(req, { state: "not_connected" });
});

/**
 * Unlinks the agent's WhatsApp number: the engine logs the device out on WhatsApp (it disappears from the phone's
 * Linked devices), deletes its keys and its session. Only then is the agent marked as not connected. If the engine
 * can't be reached nothing changes here, so the app never claims a number is disconnected while it's still linked.
 */
async function disconnect(db: any, agent: Record<string, any>, workspaceId: string) {
  const sids = new Set<string>(agent.engine_session_id ? [agent.engine_session_id] : []);
  const { sessions } = await engine.listSessions(agent.id).catch(() => {
    throw new HttpError(502, "engine_unreachable", "Couldn't reach the voice engine to disconnect WhatsApp. Please try again in a moment.");
  });
  for (const s of sessions ?? []) sids.add(s.id);
  for (const sid of sids) {
    try { await engine.deleteSession(sid); }
    catch (e) {
      if (e instanceof HttpError && e.status === 404) continue; // already gone on the engine
      throw new HttpError(502, "engine_unreachable", "Couldn't disconnect WhatsApp right now. Please try again in a moment.");
    }
  }
  // Without WhatsApp a live agent has nothing to answer, so it's paused until a number is connected again, except the landline agent
  // (it keeps answering the landline).
  const pause = agent.status === "live" && !(await isLandlineAgent(db, workspaceId, agent.id));
  await db.from("agents").update({
    wa_status: "not_connected", wa_jid: null, wa_phone: null, engine_session_id: null,
    ...(pause ? { status: "paused", pause_reason: "disconnected" } : {}),
  }).eq("id", agent.id);
  const number = agent.wa_phone ? ` (${agent.wa_phone})` : "";
  await notify(db, workspaceId, "whatsapp", "WhatsApp disconnected", `${agent.name}'s WhatsApp number${number} was disconnected. Connect WhatsApp again to answer customers there.`, `/app/agents/${agent.id}/connect`);
  return { state: "not_connected", paused: pause };
}

async function currentStatus(db: any, agent: Record<string, any>, workspaceId: string) {
  if (!agent.engine_session_id) return { state: "not_connected" };
  const { sessions } = await engine.listSessions(agent.id);
  let s: { id: string; state: string; paired: boolean; jid: string; qr?: string } | undefined = sessions.find((x) => x.id === agent.engine_session_id) ?? sessions[0];
  if (!s) {
    // Engine restarted while unpaired → it drops unpaired sessions. Recreate transparently.
    const created = await engine.createSession(agent.id);
    await db.from("agents").update({ engine_session_id: created.id, wa_status: "qr" }).eq("id", agent.id);
    s = (await engine.listSessions(agent.id)).sessions.find((x) => x.id === created.id);
    if (!s) return { state: "connecting" };
  }
  if (s.state === "open" || s.paired) {
    const phone = s.jid ? `+${s.jid.split(/[:@]/)[0]}` : null;
    if (agent.wa_status !== "connected") {
      await db.from("agents").update({ wa_status: "connected", wa_jid: s.jid, wa_phone: phone, wa_connected_at: new Date().toISOString(), engine_session_id: s.id }).eq("id", agent.id);
      await notify(db, workspaceId, "whatsapp", "WhatsApp connected", `${agent.name} is linked to ${phone}.`, `/app/agents/${agent.id}/test`);
    }
    return { state: "connected", phone, ...(await liveOnConnect(db, agent.id)) };
  }
  if (s.state === "qr" && s.qr) return { state: "qr", qr: s.qr };
  if (s.state === "logged_out") return { state: "expired" };
  return { state: "connecting" };
}
