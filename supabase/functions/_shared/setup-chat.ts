// The setup chat: what it is about (the whole agent, or one skill), how many questions it may ask, one turn with the AI,
// and what is saved with every message so the page shows the same after a reload.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError, log } from "./http.ts";
import { aiGenerate, addUsage, parseJsonObject, type ChatMessage, type Usage } from "./llm.ts";
import { template, render } from "./templating.ts";
import { compactBlueprint, type KnowledgeSnapshot } from "./blueprint.ts";
import { ORCHESTRATOR_TOOLS, TALK_TOOLS, actionSpecText, runOrchestratorTool, setupActions, type Suggestion, type ToolContext, type ToolEvent } from "./orchestrator-tools.ts";
import { applyChanges, recordChanges, type Change, type ChangeInput, type LockedChange } from "./agent-changes.ts";
import { applyNow, type Live } from "./apply-now.ts";
import { loadSetup, loadSkillRows, refreshReadiness, stateOf, type Setup } from "./setup.ts";
import { skillByKey, type SkillRow } from "./skills/registry.ts";
import { Provenance } from "./provenance.ts";
import { chargeUsage } from "./credits.ts";
import { FIXED } from "./fixed-messages.ts";
import { PROTOCOL, type Envelope } from "./orchestrator-protocol.ts";

type Row = Record<string, any>;
type Line = { label: string; text: string };
/** Saved with the assistant's message (orchestrator_messages.events). */
export type ChatEvent =
  | ToolEvent
  | { type: "saved"; change_id: string | null; lines: Line[]; live: Live }
  | { type: "confirm"; lines: Line[]; inputs: ChangeInput[]; answer?: "yes" | "no" }
  | { type: "suggestions"; source: string; items: Array<Suggestion & { added?: boolean }> }
  | { type: "why"; text: string }
  | { type: "done"; summary: string; defaults_applied: string[]; recommended_next: string[] };

/** Questions the first setup may ask: the main skill's budget and a few for every helper. */
export const questionBudget = (rows: SkillRow[], q: { main: number; helper: number }) => q.main + q.helper * rows.filter((r) => r.role === "helper" && stateOf(r) !== "off").length;

export async function openSession(db: SupabaseClient, agent: Row, o: { sessionId?: string; mode?: string; skillKey?: string; questions: { main: number; helper: number } }): Promise<Row> {
  const mode = o.mode ?? (agent.status === "draft" ? "onboarding" : "knowledge");
  if ((mode === "skill") !== Boolean(o.skillKey) && !o.sessionId) throw new HttpError(400, "invalid", "Invalid request.");
  const rows = await loadSkillRows(db, agent.id);
  let session: Row | null = null;
  if (o.sessionId) ({ data: session } = await db.from("orchestrator_sessions").select("*").eq("id", o.sessionId).eq("agent_id", agent.id).maybeSingle());
  if (!session) {
    let q = db.from("orchestrator_sessions").select("*").eq("agent_id", agent.id).eq("mode", mode);
    if (mode === "skill") {
      if (!rows.some((r) => r.skill_key === o.skillKey)) throw new HttpError(404, "not_added", "That skill isn't added to this agent.");
      q = q.eq("skill_key", o.skillKey!);
    }
    ({ data: session } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle());
  }
  // Skills can be added or removed while the first setup is still going on.
  const max = mode === "onboarding" ? questionBudget(rows, o.questions) : mode === "skill" ? o.questions.helper : o.questions.main;
  if (!session) {
    const r = await db.from("orchestrator_sessions").insert({ agent_id: agent.id, mode, status: "active", questions_asked: 0, max_questions: max, ...(mode === "skill" ? { skill_key: o.skillKey } : {}) }).select("*").single();
    if (r.error || !r.data) throw new HttpError(500, "save_failed", "Couldn't start the chat. Please try again.");
    session = r.data as Row;
  } else if (session.mode === "onboarding" && session.status === "active") {
    const now = Math.max(questionBudget(rows, o.questions), session.questions_asked);
    if (now !== session.max_questions) { await db.from("orchestrator_sessions").update({ max_questions: now }).eq("id", session.id); session.max_questions = now; }
  }
  return session!;
}

export type TurnArgs = {
  send: (event: string, data: unknown) => void;
  db: SupabaseClient; agent: Row; workspace: Row; session: Row;
  message: string | null; attachmentIds: string[]; confirm: boolean | null;
  model: string; free: boolean; requestId: string;
};

const linesOf = (l: Array<Change | LockedChange | Suggestion>): Line[] => l.map((c) => ({ label: c.label, text: c.text }));
const unique = <T extends { text: string }>(l: T[]) => l.filter((x, i) => l.findIndex((y) => y.text === x.text) === i);

export async function runTurn(a: TurnArgs) {
  const { db, agent, workspace, session, send } = a;
  const skillMode = session.mode === "skill", rows = await loadSkillRows(db, agent.id);
  const settingUp = skillMode && rows.some((r) => r.skill_key === session.skill_key && stateOf(r) === "setting_up");
  /** Asks its own questions, up to a limit; otherwise the owner says what to change. */
  const guided = session.mode === "onboarding" || settingUp;

  // ── the owner's message ──
  const past = async (n: number) => ((await db.from("orchestrator_messages").select("id,role,content,attachments,events").eq("session_id", session.id).order("created_at", { ascending: false }).limit(n)).data ?? []) as Row[];
  let latest = await past(8);
  const retry = !a.message?.trim() && !a.attachmentIds.length && a.confirm === null && latest[0]?.role === "user";
  const docIds = retry ? ((latest[0]!.attachments ?? []) as Row[]).map((d) => d.id) : a.attachmentIds;
  const docs = docIds.length ? ((await db.from("documents").select("id,filename,digest_summary,status").eq("agent_id", agent.id).in("id", docIds)).data ?? []) as Row[] : [];
  const readable = docs.filter((d) => d.status === "ready" && d.digest_summary);
  const content = a.message?.trim() || (a.confirm === null ? "" : a.confirm ? "Yes, change it" : "No, keep it");
  if (!retry && (content || readable.length)) {
    await db.from("orchestrator_messages").insert({ session_id: session.id, role: "user", content, attachments: docs.map((d) => ({ id: d.id, filename: d.filename })) });
    latest = await past(8);
  } else if (!retry && latest.length) {
    // The page was opened again: the conversation is already there.
    const setup = await refreshReadiness(db, agent as { id: string; status: string });
    return send("readiness", { score: setup.score, setup, questions_asked: session.questions_asked, max_questions: session.max_questions, completed: session.status === "completed" });
  }

  const changes: Change[] = [], locked: LockedChange[] = [], suggestions: Suggestion[] = [], events: ChatEvent[] = [];
  const emit = (e: ToolEvent) => { events.push(e); send(e.type, e); };

  // ── "You set this yourself. Change it?" was the last thing asked ──
  const asked = latest.find((m) => m.role === "assistant");
  const pending = ((asked?.events ?? []) as ChatEvent[]).find((e): e is Extract<ChatEvent, { type: "confirm" }> => e.type === "confirm" && !e.answer);
  const answerPending = async (yes: boolean) => {
    if (!pending || !asked) return;
    if (yes) {
      const r = await applyChanges(db, agent.id, pending.inputs, "ai", true);
      for (const c of r.changes) { changes.push(c); emit({ type: "blueprint_patch", path: c.target === "field" ? c.key : c.target, source: "ai" }); }
    }
    pending.answer = yes ? "yes" : "no";
    await db.from("orchestrator_messages").update({ events: asked.events }).eq("id", asked.id);
  };
  const answered = a.confirm !== null && Boolean(pending);
  if (answered) await answerPending(a.confirm!);

  let asking: number = session.questions_asked, completed = session.status === "completed", refused = false, reply = "";
  let question: { text: string; suggestions: string[]; why: string | null; index: number | null } | null = null;
  let finish: NonNullable<Envelope["finish"]> | null = null;
  let usage: Usage = { input_tokens: 0, output_tokens: 0, estimated: false }, aiDown = false;

  // Outside of setup a button needs no answer from the AI.
  if (a.confirm !== null && (completed || !guided)) {
    reply = !answered ? "That was already settled." : a.confirm ? "Done." : "Kept as it was.";
  } else {
    const ordered = [...latest].reverse();
    const { data: readyDocs } = await db.from("documents").select("digest_summary,raw_text").eq("agent_id", agent.id).eq("status", "ready");
    const { data: allUserMsgs } = await db.from("orchestrator_messages").select("content").eq("session_id", session.id).eq("role", "user");
    // Numbers she saves must be in the owner's words or files.
    const provenance = new Provenance([...(allUserMsgs ?? []).map((m) => m.content), ...(readyDocs ?? []).map((d) => `${d.digest_summary ?? ""}\n${(d.raw_text ?? "").slice(0, 20000)}`)].join("\n"));
    const notes = readable.map((d) => `[DOCUMENT ${d.filename}]\n${d.digest_summary}`);
    const convo: ChatMessage[] = [];
    ordered.forEach((m, i) => {
      const last = i === ordered.length - 1;
      if (m.role === "user") convo.push({ role: "user", content: (m.content || "(uploaded files)") + (last && notes.length ? `\n\n${notes.join("\n\n")}` : "") + (last && answered ? `\n(${a.confirm ? "Already saved by the system" : "Nothing was changed"}: ${pending!.lines.map((l) => l.text).join("; ")}. Continue.)` : "") });
      else if (m.role === "assistant" && m.content) convo.push({ role: "assistant", content: m.content });
    });
    if (!convo.length) convo.push({ role: "user", content: "(The owner just opened the chat. Start the conversation.)" });

    const ctx: ToolContext = { db, agentId: agent.id, workspace: { currency: workspace.currency, timezone: workspace.timezone }, provenance, source: notes.length ? "document" : "ai", emit, changes, locked, suggestions };
    try {
      for (let round = 0; round < 2; round++) {
        const [snapshot, setup] = await Promise.all([loadSnapshot(db, agent), loadSetup(db, agent.id)]);
        // Prices default to the business's chosen currency (set by the owner or stated in chat), else the workspace's.
        ctx.workspace.currency = snapshot.blueprint.business?.currency ?? workspace.currency;
        const remaining = Math.max(0, session.max_questions - asking);
        const mayAsk = !guided || (!completed && remaining > 0), mayFinish = guided && !completed;
        const about = rows.filter((r) => (skillMode ? r.skill_key === session.skill_key : stateOf(r) !== "off")).sort((x, y) => Number(y.role === "main") - Number(x.role === "main"));
        const actions = setupActions(about.map((r) => r.skill_key), skillMode);
        const open = pending && !answered && !pending.answer ? pending.lines.map((l) => l.text) : [];
        const system = await buildSystemPrompt(db, { agent, workspace, session, snapshot, setup, about, actions, asking, remaining, completed, settingUp }) + "\n" + PROTOCOL(actionSpecText(actions), mayAsk, mayFinish, open);

        let env: Envelope | null = null;
        for (let attempt = 0; attempt < 2 && !env; attempt++) {
          const res = await aiGenerate({ model: a.model, messages: [{ role: "system", content: system }, ...convo], maxTokens: 1500, temperature: 0.3 });
          usage = addUsage(usage, res.usage);
          env = parseJsonObject<Envelope>(res.text);
          if (!env) convo.push({ role: "assistant", content: res.text.slice(0, 2000) }, { role: "user", content: "That was not valid JSON. Reply again with ONLY the JSON object in the required format." });
        }
        if (!env) throw new HttpError(502, "bad_reply", "The assistant had trouble replying. Please try again.");
        if (env.off_topic) { refused = true; break; }
        if (open.length && typeof env.confirm_locked === "boolean") await answerPending(env.confirm_locked);

        const results: Array<{ tool: string; result: Row }> = [];
        for (const act of (env.actions ?? []).slice(0, 8)) {
          if (!act?.tool || !Object.hasOwn(ORCHESTRATOR_TOOLS, act.tool) || TALK_TOOLS.includes(act.tool) || !actions.includes(act.tool)) continue;
          results.push({ tool: act.tool, result: await runOrchestratorTool(act.tool, act.args ?? {}, ctx) });
        }
        const problems = results.some(({ result }) => result.ok === false || result.rejected_not_from_owner?.length);
        if (problems && round === 0) {
          // Let it correct its reply (e.g. a value wasn't in the owner's words) before anything is shown.
          convo.push({ role: "assistant", content: JSON.stringify(env) },
            { role: "user", content: `ACTION RESULTS: ${JSON.stringify(results)}\nSome values were not saved. Do not claim they were saved. If something important is missing, ask for it (if allowed). Reply again with the JSON object; only include actions that still need to run.` });
          continue;
        }
        reply = String(env.reply ?? "").trim();
        if (env.question?.text && mayAsk && !locked.length) { // one thing to answer at a time
          if (guided) asking += 1;
          question = { text: String(env.question.text).trim(), suggestions: (env.question.suggestions ?? []).map(String).filter(Boolean).slice(0, 4), why: guided ? String(env.question.why ?? "").trim().slice(0, 200) || null : null, index: guided ? asking : null };
        }
        if (env.finish && mayFinish && !locked.length) finish = env.finish;
        break;
      }
    } catch (e) {
      // The AI can't be reached. The owner's message is saved and is tried again by the page (message: null).
      if (!(e instanceof HttpError) || !e.code.startsWith("llm_")) { await record(); throw e; }
      console.error(JSON.stringify({ fn: "orchestrator-chat", requestId: a.requestId, agent: agent.id, ai_unavailable: e.code }));
      aiDown = true;
    }
  }

  // ── what was saved: one line in the history for the whole turn ──
  async function record() {
    if (!changes.length) return;
    const change_id = await recordChanges(db, agent.id, "orchestrator", changes, { skill: skillMode ? session.skill_key : null });
    const e: ChatEvent = { type: "saved", change_id, lines: linesOf(changes), live: "saved" };
    events.push(e);
    send("saved", { ...e, live: null });
  }

  // Setup never goes past its questions without finishing.
  if (guided && !completed && !aiDown && !refused && !finish && !question && !locked.length && asking >= session.max_questions) finish = {};

  if (refused) {
    reply = FIXED.orchestrator_off_topic;
    send("refused", { text: reply });
  } else if (!aiDown) {
    if (locked.length && !changes.length && !suggestions.length) reply = ""; // the confirmation says it all
    if (reply) send("token", { text: reply });
  }
  await record();
  if (suggestions.length) {
    const e: ChatEvent = { type: "suggestions", source: readable.map((d) => d.filename).join(", "), items: unique(suggestions) };
    events.push(e); send("suggestions", e);
  }
  if (locked.length) {
    const l = unique(locked), e: ChatEvent = { type: "confirm", lines: linesOf(l), inputs: l.map((x) => x.input) };
    events.push(e); send("confirm", e);
  }
  if (question) {
    if (question.why) events.push({ type: "why", text: question.why });
    send("question", { ...question, max: guided ? session.max_questions : null });
  }
  if (finish) {
    completed = true;
    await db.from("orchestrator_sessions").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", session.id);
    const e: ChatEvent = { type: "done", summary: finish.summary ?? "", defaults_applied: finish.defaults_applied ?? [], recommended_next: finish.recommended_next ?? [] };
    events.push(e); send("done", e);
  }

  let messageId: string | null = null;
  if (!aiDown) {
    const { data } = await db.from("orchestrator_messages").insert({
      session_id: session.id, role: "assistant", content: [reply, question?.text].filter(Boolean).join("\n\n"), suggestions: question?.suggestions ?? [], events, question_index: question?.index ?? null, refused,
    }).select("id").single();
    messageId = data?.id ?? null;
  }
  if (asking !== session.questions_asked) await db.from("orchestrator_sessions").update({ questions_asked: asking }).eq("id", session.id);
  const setup = await refreshReadiness(db, agent as { id: string; status: string });
  if (usage.input_tokens || usage.output_tokens) {
    await chargeUsage(db, { workspaceId: workspace.id, agentId: agent.id, agentKind: "orchestrator", meter: "orchestrator_tokens", usage, model: a.model, refType: "orchestrator_session", refId: session.id, free: a.free });
  }
  if (aiDown) send("ai_unavailable", {});
  send("readiness", { score: setup.score, setup, message_id: messageId, questions_asked: asking, max_questions: session.max_questions, completed });

  // A live agent uses it right away; the reply above is already on the page.
  const saved = events.find((e): e is Extract<ChatEvent, { type: "saved" }> => e.type === "saved");
  if (saved) {
    saved.live = await applyNow(db, agent as { id: string; status: string }, "orchestrator-chat");
    send("live", { change_id: saved.change_id, live: saved.live });
    if (messageId && saved.live !== "saved") await db.from("orchestrator_messages").update({ events }).eq("id", messageId);
  }
  log("orchestrator-chat", a.requestId, { agent: agent.id, mode: session.mode, skill: session.skill_key ?? null, asked: asking, saved: changes.length, refused, aiDown, in: usage.input_tokens, out: usage.output_tokens });
}

async function loadSnapshot(db: SupabaseClient, agent: Row): Promise<KnowledgeSnapshot> {
  const [bp, cat, faqs, rules, ag, cc] = await Promise.all([
    db.from("agent_blueprints").select("data,field_meta").eq("agent_id", agent.id).single(),
    db.from("catalog_items").select("ref,kind,name,price_minor,price_from,currency,duration_minutes,description,locked").eq("agent_id", agent.id).order("sort").order("created_at"),
    db.from("faqs").select("question,answer,locked").eq("agent_id", agent.id).order("sort").order("created_at"),
    db.from("availability_rules").select("weekday,source").eq("agent_id", agent.id),
    db.from("agents").select("handoff_phone_e164").eq("id", agent.id).single(),
    db.from("channel_configs").select("greeting,callback_greeting").eq("agent_id", agent.id).eq("channel", "calling").maybeSingle(),
  ]);
  const meta = (bp.data?.field_meta ?? {}) as Record<string, { locked?: boolean }>;
  return {
    blueprint: bp.data?.data ?? {}, catalog: (cat.data ?? []) as KnowledgeSnapshot["catalog"], faqs: (faqs.data ?? []) as KnowledgeSnapshot["faqs"],
    availabilityDays: new Set((rules.data ?? []).map((r) => r.weekday)).size,
    handoffPhone: ag.data?.handoff_phone_e164 ?? null, callingGreeting: cc.data?.greeting ?? null, callbackGreeting: cc.data?.callback_greeting ?? null,
    lockedFields: [...Object.entries(meta).filter(([, m]) => m?.locked).map(([k]) => k), ...((rules.data ?? []).some((r) => r.source === "user") ? ["booking hours"] : [])],
  };
}

async function buildSystemPrompt(db: SupabaseClient, p: {
  agent: Row; workspace: Row; session: Row; snapshot: KnowledgeSnapshot; setup: Setup; about: SkillRow[]; actions: string[];
  asking: number; remaining: number; completed: boolean; settingUp: boolean;
}): Promise<string> {
  const b = p.snapshot.blueprint, industryKey = await matchPlaybook(db, b.business?.industry ?? b.business?.description ?? "");
  const skills = p.about.flatMap((r) => { const s = skillByKey(r.skill_key); return s ? [{ s, role: r.role }] : []; });
  const [base, modeT, playbook, texts] = await Promise.all([
    template(db, "orchestrator.base"), template(db, `orchestrator.mode.${p.session.mode}`), template(db, `playbook.${industryKey}`),
    Promise.all(skills.map(({ s }) => template(db, s.prompts.setup))),
  ]);
  if (industryKey !== p.agent.industry_key) await db.from("agents").update({ industry_key: industryKey }).eq("id", p.agent.id);
  const only = p.session.mode === "skill" ? p.session.skill_key : null, missing = p.setup.missing.filter((m) => !only || m.group === only);
  const perHelper = await db.from("platform_settings").select("value").eq("key", "orchestrator_questions_per_helper").maybeSingle();
  const special = skills.flatMap(({ s }) => s.setupTools ?? []).filter((t) => p.actions.includes(t));
  const vars = {
    max_questions: p.session.max_questions, questions_asked: p.asking, questions_remaining: p.remaining, questions_per_helper: Number(perHelper.data?.value ?? 3),
    workspace_currency: b.business?.currency ?? p.workspace.currency, workspace_timezone: p.workspace.timezone,
    workspace_country_name: p.workspace.country ? new Intl.DisplayNames(["en"], { type: "region" }).of(p.workspace.country) ?? p.workspace.country : "the owner's country",
    skills_list: skills.map(({ s, role }) => `${s.name}${skills.length > 1 ? ` (${role === "main" ? "main skill" : "helps"})` : ""}`).join(", ") || "none",
    has_helpers: skills.some((x) => x.role === "helper"), setup_tools: special.join(", "),
    skill_name: only ? skillByKey(only)?.name ?? only : "", setting_up: p.settingUp && !p.completed,
    missing_required: missing.length ? missing.map((m) => `${m.label}${skills.length > 1 && m.group !== "business" ? ` (${m.group_name})` : ""}`).join("; ") : "none — everything required is in place",
    locked_fields: p.snapshot.lockedFields.join(", ") || "none", blueprint_compact: compactBlueprint(p.snapshot),
    business_name: b.business?.name ?? "the business", agent_language_name: "the agent's language",
  };
  const mode_module = render(modeT.body, vars) + (p.completed && p.session.mode === "onboarding" ? "\nSETUP IS COMPLETE: act as an editor now; do not ask new questions." : "");
  return render(base.body, { ...vars, mode_module, skills_module: texts.map((t) => render(t.body, vars)).join("\n\n"), playbook_module: render(playbook.body, vars) });
}

async function matchPlaybook(db: SupabaseClient, text: string): Promise<string> {
  const t = text.toLowerCase();
  if (!t) return "generic";
  const { data } = await db.from("industry_playbooks").select("key,match_keywords").eq("active", true);
  for (const p of data ?? []) if ((p.match_keywords as string[]).some((k) => t.includes(k))) return p.key;
  return "generic";
}
