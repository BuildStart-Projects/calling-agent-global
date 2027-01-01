// Finish setup, go live, pause and resume, WhatsApp messages on or off. Going live is all or nothing: when the last step fails she stays off.
// Pushes engine flags (voice_enabled, auto_callback) via compile.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { compileAgent } from "../_shared/compile-agent.ts";
import { turnOnReadyHelpers } from "../_shared/agent-skills.ts";
import { loadSetup, missingText, refreshReadiness } from "../_shared/setup.ts";
import { requireGate } from "../_shared/entitlements.ts";
import { isLandlineAgent } from "../_shared/landline.ts";
import { messagesOn } from "../_shared/engine.ts";

const Body = z.object({ agent_id: z.string().uuid(), action: z.enum(["finish_setup", "go_live", "pause", "resume", "messages_on", "messages_off"]) });

serveHandler("agent-control", async (req) => {
  const { agent_id, action } = Body.parse(await readJson(req));
  const { db, agent, workspace, user, role } = await requireAgentAccess(req, agent_id);
  // "I'll do this later" or "Continue": the setup chat asks nothing more. She stays a draft while something required is missing.
  if (action === "finish_setup" || action === "go_live") {
    await db.from("orchestrator_sessions").update({ status: "completed", completed_at: new Date().toISOString() }).eq("agent_id", agent_id).eq("mode", "onboarding").eq("status", "active");
  }
  if (action === "finish_setup") {
    const setup = await refreshReadiness(db, agent as { id: string; status: string });
    return json(req, { status: agent.status, setup });
  }

  if (action === "pause") {
    await db.from("agents").update({ status: "paused", pause_reason: "user" }).eq("id", agent_id);
    const result = await compileAgent(db, agent_id, { pushEngine: true });
    if (result.engineError) await db.from("agent_blueprints").update({ pending_compile: true }).eq("agent_id", agent_id); // the sweep tries again
    return json(req, { status: "paused", ...result });
  }

  // Calls stay as they are: the only thing the engine gets is the missed-call message, or none.
  if (action === "messages_on" || action === "messages_off") {
    if (role === "member") throw new HttpError(403, "forbidden", "Only the owner or an admin can change this.");
    const on = action === "messages_on";
    const save = async (v: boolean) => { const { error } = await db.from("agents").update({ messaging_enabled: v }).eq("id", agent_id); if (error) throw error; };
    await save(on);
    // Before she is live the engine has nothing to send; going live sends it the setting.
    if (agent.status !== "draft") {
      const problem = await compileAgent(db, agent_id).then((r) => r.engineError, (e) => String(e));
      if (problem) {
        console.error(JSON.stringify({ fn: "agent-control", agent: agent_id, action, error: problem }));
        await save(messagesOn(agent));
        throw new HttpError(502, "not_switched", "This couldn't be changed just now. Please try again in a minute.");
      }
    }
    return json(req, { messaging_enabled: on });
  }

  if (!user.email_confirmed_at) throw new HttpError(403, "email_unverified", "Verify your email to go live.");
  if (action === "go_live") {
    const { blocking } = await loadSetup(db, agent_id);
    if (blocking.length) throw new HttpError(409, "setup_missing", `Before she can go live, add ${missingText(blocking)}.`);
  }
  // Local packages with landline: the landline's agent can go live without WhatsApp (it answers the landline).
  if (agent.wa_status !== "connected" && !(await isLandlineAgent(db, workspace.id, agent.id))) {
    throw new HttpError(409, "not_connected", "Connect WhatsApp before going live.");
  }
  await requireGate(db, workspace.id, "go_live", 0.5, "You're out of credits. Top up or upgrade to go live.");
  await turnOnReadyHelpers(db, agent); // last moment before the first go-live
  await db.from("agents").update({ status: "live", pause_reason: null }).eq("id", agent_id);
  const back = async (why: string): Promise<never> => {
    console.error(JSON.stringify({ fn: "agent-control", agent: agent_id, action, error: why }));
    await db.from("agents").update({ status: agent.status, pause_reason: agent.pause_reason ?? null }).eq("id", agent_id);
    throw new HttpError(502, "not_switched_on", "She couldn't be switched on just now. Nothing was changed. Please try again in a minute.");
  };
  let result: Awaited<ReturnType<typeof compileAgent>>;
  try { result = await compileAgent(db, agent_id, { pushEngine: true }); } catch (e) { return back(String(e)); }
  if (result.engineError) return back(result.engineError);
  return json(req, { status: "live", ...result });
});
