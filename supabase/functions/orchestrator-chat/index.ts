// One turn of the setup chat, streamed as events.
//   token · blueprint_patch · confirm · playbook_choice · playbook_answers · suggestions · question · refused · saved · done · readiness · live · ai_unavailable · error · end
// "readiness" is always the last event of the reply itself; "live" may follow when a live agent has been updated.
import { z } from "npm:zod@3.25.76";
import { serveHandler, corsHeaders, HttpError, readJson } from "../_shared/http.ts";
import { requireAgentAccess } from "../_shared/supabase.ts";
import { MODELS } from "../_shared/llm.ts";
import { requireGate } from "../_shared/entitlements.ts";
import { enforceRateLimit } from "../_shared/ratelimit.ts";
import { openSession, runTurn } from "../_shared/setup-chat.ts";

const Body = z.object({
  agent_id: z.string().uuid(),
  session_id: z.string().uuid().optional(),
  mode: z.enum(["onboarding", "knowledge", "campaign_script", "skill"]).optional(),
  skill_key: z.string().regex(/^[a-z_]{2,40}$/).optional(),
  /** Null: start the conversation, or try the last message again. */
  message: z.string().max(8000).nullable().optional(),
  attachment_ids: z.array(z.string().uuid()).max(5).optional(),
  /** Files the page couldn't read, so she doesn't talk as if she had seen them. */
  failed_files: z.array(z.string().max(200)).max(5).optional(),
  /** The buttons under "You set this yourself": replace it or keep it. */
  confirm_change: z.boolean().optional(),
  /** The buttons under "Your playbook says something else": one answer for each line, in the order shown (null: not now), and the message they are under. */
  playbook_choices: z.array(z.enum(["new", "playbook"]).nullable()).min(1).max(200).optional(),
  playbook_message_id: z.string().uuid().optional(),
});

serveHandler("orchestrator-chat", async (req, { requestId }) => {
  if (req.method !== "POST") throw new HttpError(405, "method", "POST only");
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "invalid", "Invalid request.");
  const body = parsed.data;
  const { agent, workspace, db, user } = await requireAgentAccess(req, body.agent_id);
  await enforceRateLimit(db, `orchestrator:${user.id}`, 20, 60, "You're sending messages very quickly. Please wait a moment.");

  const { data: settingsRows } = await db.from("platform_settings").select("key,value").in("key", ["models", "orchestrator_max_questions", "orchestrator_questions_per_helper", "first_agent_setup_free"]);
  const settings = Object.fromEntries((settingsRows ?? []).map((r) => [r.key, r.value]));
  const session = await openSession(db, agent, {
    sessionId: body.session_id, mode: body.mode, skillKey: body.skill_key,
    questions: { main: Number(settings.orchestrator_max_questions ?? 5), helper: Number(settings.orchestrator_questions_per_helper ?? 3) },
  });

  // First onboarding session for the workspace's first agent is free (setting).
  const { count: earlier } = await db.from("agents").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).lt("created_at", agent.created_at);
  const free = Boolean(settings.first_agent_setup_free) && session.mode === "onboarding" && (earlier ?? 0) === 0;
  if (!free) await requireGate(db, workspace.id, "orchestrator", 0.05, "You're out of credits. Top up or upgrade to keep going.");

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      // Everything is saved even when the owner closes the page in the middle.
      const send = (event: string, data: unknown) => { try { controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { /* page closed */ } };
      try {
        await runTurn({
          send, db, agent, workspace, session, message: body.message ?? null, attachmentIds: body.attachment_ids ?? [], failedFiles: body.failed_files ?? [], confirm: body.confirm_change ?? null, choices: body.playbook_choices ?? null, choicesFor: body.playbook_message_id ?? null,
          model: (settings.models?.orchestrator as string) ?? MODELS.orchestrator, free, requestId,
        });
      } catch (err) {
        console.error(JSON.stringify({ fn: "orchestrator-chat", requestId, level: "error", error: String(err) }));
        send("error", { message: err instanceof HttpError ? err.message : "Something went wrong. Please try again." });
      } finally {
        send("end", {});
        try { controller.close(); } catch { /* page closed */ }
      }
    },
  });
  return new Response(stream, { headers: { ...corsHeaders(req), "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
});
