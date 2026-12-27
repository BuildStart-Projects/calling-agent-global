import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { compileCalling, compileMessaging, engineConfig, ensureShortTexts, loadCompileContext, sha256 } from "./compiler.ts";
import { turnOnReadyHelpers } from "./agent-skills.ts";
import { engine } from "./engine.ts";
import { chargeUsage } from "./credits.ts";
import { ensureSalesPlaybook } from "./skills/sales/playbook-writer.ts";
import { applyElevenLabs, isElevenLabsVoice } from "./elevenlabs.ts";

/** Compiles both agents' prompts and (when the agent is registered with the engine) pushes the voice config. */
export async function compileAgent(db: SupabaseClient, agentId: string, opts: { pushEngine?: boolean } = {}) {
  let ctx = await loadCompileContext(db, agentId);
  // Not live yet: a helper skill whose setup is complete switches on by itself.
  if (await turnOnReadyHelpers(db, ctx.agent)) ctx = await loadCompileContext(db, agentId);
  const short = await ensureShortTexts(db, ctx);
  if (short.updated) ctx = await loadCompileContext(db, agentId);
  if (short.usage.input_tokens) {
    await chargeUsage(db, { workspaceId: ctx.workspace.id, agentId, agentKind: "orchestrator", meter: "orchestrator_tokens", usage: short.usage, refType: "compile", refId: agentId });
  }
  // Main skills with a playbook (Sales): draft it once setup is done and there is none yet (owner reviews it later).
  if (ctx.skills.main.skill.playbook && !short.standard) {
    const pb = await ensureSalesPlaybook(db, ctx);
    if (pb.updated) ctx = await loadCompileContext(db, agentId);
    if (pb.usage.input_tokens) {
      await chargeUsage(db, { workspaceId: ctx.workspace.id, agentId, agentKind: "orchestrator", meter: "orchestrator_tokens", usage: pb.usage, refType: "compile", refId: agentId });
    }
  }
  const calling = await compileCalling(db, ctx);
  const messaging = await compileMessaging(db, ctx);
  const now = new Date().toISOString();
  const callingHash = await sha256(calling.prompt);
  await db.from("channel_configs").update({ compiled_prompt: calling.prompt, compiled_hash: callingHash, template_version: calling.version, compiled_at: now }).eq("agent_id", agentId).eq("channel", "calling");
  await db.from("channel_configs").update({ compiled_prompt: messaging.prompt, compiled_hash: await sha256(messaging.prompt), template_version: messaging.version, compiled_at: now }).eq("agent_id", agentId).eq("channel", "messaging");
  await db.from("agent_blueprints").update({ pending_compile: short.standard === "ai_down" }).eq("agent_id", agentId); // the sweep asks the AI again

  let engineSynced = false;
  let engineError: string | null = null;
  let voiceError: string | null = null; // the local voice could not be set up completely
  // Agents that answer a landline need their engine config even without a WhatsApp session.
  const landlineAgent = !ctx.agent.engine_session_id && opts.pushEngine === undefined
    ? Boolean((await db.from("landline_lines").select("id", { count: "exact", head: true }).eq("agent_id", agentId).eq("enabled", true)).count)
    : false;
  const shouldPush = opts.pushEngine ?? (Boolean(ctx.agent.engine_session_id) || landlineAgent);
  if (shouldPush && Deno.env.get("ENGINE_BASE_URL")) {
    try {
      const cfg = engineConfig(ctx, calling.prompt);
      // Local workspaces only: the local voice (Hasini) when switched on. Global configs are sent exactly as before.
      if (ctx.workspace.market === "local") voiceError = (await applyElevenLabs(db, ctx, calling.prompt, cfg)).error ?? null;
      else if (isElevenLabsVoice(cfg.voice_model)) cfg.voice_model = "Aoede"; // ElevenLabs voices are local-only
      await engine.putAgentConfig(agentId, cfg);
      engineSynced = true;
    } catch (e) {
      engineError = (e as Error).message;
    }
    await db.from("agents").update({ engine_synced_at: engineSynced ? now : ctx.agent.engine_synced_at, engine_sync_error: engineError }).eq("id", agentId);
  }
  return { callingChars: calling.prompt.length, messagingChars: messaging.prompt.length, engineSynced, engineError, voiceError };
}
