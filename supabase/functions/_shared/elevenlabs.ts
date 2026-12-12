// ElevenLabs voice for LOCAL workspaces only (reports/GEMINI_ELEVENLABS_MIGRATION_LOCAL.md).
// Global workspaces never reach this code: compile-agent calls it only when workspaces.market = 'local'.
//
// One ElevenLabs agent per BuildStart agent holds the compiled calling prompt (+ emotion rules), our client tools,
// the Yasiru voice and the turn-taking settings. The engine starts each call with a signed URL and passes the live
// call context and the opening line as dynamic variables. Tool calls still run through engine-tools.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { CALLING_TOOL_DECLARATIONS } from "./runtime-tools.ts";
import { render, template } from "./templating.ts";
import { sha256, type CompileContext } from "./compiler.ts";
import type { AgentConfigPayload } from "./engine.ts";
import { playbookFile } from "./sales-playbook.ts";
import { annotateAround, annotateNumbers, annotateNumbersDeep, speakDigits } from "./sinhala-speech.ts";

const API = "https://api.elevenlabs.io";

export type ElevenLabsVoice = { name: string; voice_id: string; label: string };
export type PronunciationWord = { word: string; say: string };
export type ElevenLabsSettings = {
  enabled_for_local?: boolean;
  language?: string;
  tts_model?: string;
  llm?: string;
  reasoning_effort?: string;
  /** "fast" = ElevenLabs' priority LLM tier (lower latency, higher token price). */
  service_tier?: "standard" | "fast";
  temperature?: number;
  asr_quality?: string;
  turn_timeout?: number;
  turn_eagerness?: string;
  speculative_turn?: boolean;
  voices?: ElevenLabsVoice[];
  default_voice?: string;
  fallback_gemini_voice?: string;
  expressive?: {
    enabled?: boolean;
    stability?: number;
    similarity_boost?: number;
    speed?: number;
    tags_by_type?: Record<string, string[]>;
    /** How to say words the voice gets wrong, for every local Sinhala agent. Edited in Superadmin → Settings. */
    pronunciation_words?: PronunciationWord[];
    /** A fixed ElevenLabs dictionary to use instead of the word list above (normally null). */
    pronunciation_dictionary?: { id: string; version_id: string } | null;
  };
};
type Row = {
  agent_id: string; el_agent_id: string | null; voice_id: string | null; synced_hash: string | null;
  provider_override: "elevenlabs" | "gemini" | null; expressive_override: boolean | null;
};

/** Voice names of ElevenLabs voices start with "el:" (Gemini voices are plain names like "Aoede"). */
export const isElevenLabsVoice = (name: string | null | undefined) => Boolean(name && name.startsWith("el:"));

/**
 * What the engine reads from voice_model: "elevenlabs:<agent id>:<Gemini fallback voice>[:<speed>]". The engine plays the
 * voice faster itself (1–1.5x, same pitch), because the eleven_v4 models ignore ElevenLabs' own speed setting.
 */
export const engineVoiceModel = (elAgentId: string, fallbackVoice: string, speed?: number) =>
  `elevenlabs:${elAgentId}:${fallbackVoice}${speed && speed > 1 ? `:${Math.min(1.5, speed)}` : ""}`;

const TAG_HINTS: Record<string, string> = {
  understanding: "The caller shares a problem, worry or objection.",
  pleased: "The caller agrees, books, orders or shares good news.",
  "laughs softly": "Only after the caller laughs or jokes first.",
  curious: "Rarely, on a genuine discovery question about their business.",
  sighs: "Softly, only in sympathy with the caller's own problem.",
};

export async function loadElevenLabsSettings(db: SupabaseClient): Promise<ElevenLabsSettings> {
  const { data } = await db.from("platform_settings").select("value").eq("key", "elevenlabs").maybeSingle();
  return (data?.value ?? {}) as ElevenLabsSettings;
}

function apiKey(): string | null {
  return Deno.env.get("ELEVENLABS_API_KEY") ?? null;
}

async function el<T>(method: string, path: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
  const key = apiKey();
  if (!key) throw new Error("ElevenLabs is not configured");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`ElevenLabs ${method} ${path.split("?")[0]} failed (${res.status}): ${text.slice(0, 300)}`);
      (err as Error & { status: number }).status = res.status;
      throw err;
    }
    return (text ? JSON.parse(text) : {}) as T;
  } finally {
    clearTimeout(t);
  }
}

/** The ElevenLabs voice for an agent: its chosen "el:" voice, else the default one. */
export function voiceFor(settings: ElevenLabsSettings, voiceName: string | null | undefined): ElevenLabsVoice | null {
  const voices = settings.voices ?? [];
  return voices.find((v) => v.name === voiceName) ?? voices.find((v) => v.name === settings.default_voice) ?? voices[0] ?? null;
}

/** Gemini voice used if ElevenLabs can't be reached when a call starts (and for local agents with ElevenLabs off). */
export function geminiFallbackVoice(settings: ElevenLabsSettings, voiceName: string | null | undefined): string {
  if (voiceName && !isElevenLabsVoice(voiceName)) return voiceName;
  return settings.fallback_gemini_voice || "Orus";
}

/** "si-LK" → "si". ElevenLabs agent languages are base codes. */
export function baseLanguage(code: string | null | undefined, fallback = "si"): string {
  const b = (code ?? "").split(/[-_]/)[0]?.toLowerCase();
  return b && /^[a-z]{2,3}$/.test(b) ? b : fallback;
}

/** Our tool parameter schemas, made acceptable for ElevenLabs (every property needs a description). */
export function normalizeSchema(schema: unknown, name = "value"): Record<string, unknown> {
  const s = (schema && typeof schema === "object" ? structuredClone(schema) : { type: "object", properties: {} }) as Record<string, unknown>;
  const fix = (node: Record<string, unknown>, key: string) => {
    if (!node.description) node.description = key.replace(/_/g, " ");
    if (node.type === "object") {
      const props = (node.properties ?? {}) as Record<string, Record<string, unknown>>;
      for (const [k, v] of Object.entries(props)) fix(v, k);
      node.properties = props;
    }
    if (node.type === "array" && node.items && typeof node.items === "object") fix(node.items as Record<string, unknown>, `${key} item`);
  };
  if (!s.type) s.type = "object";
  fix(s, name);
  return s;
}

/** ElevenLabs dynamic variables use {{name}}; literal braces in our prompt must not be read as variables. */
export function escapeBraces(text: string): string {
  return text.replace(/\{\{/g, "{ {").replace(/\}\}/g, "} }");
}

/** Business and product names help Scribe recognise them in Sinhala speech. */
function asrKeywords(ctx: CompileContext): string[] {
  const out = new Set<string>();
  const add = (s: unknown) => {
    const v = typeof s === "string" ? s.trim() : "";
    if (v && v.length <= 50) out.add(v);
  };
  add(ctx.blueprint.business?.name);
  for (const c of ctx.catalog as Array<{ name?: string }>) add(c.name);
  return [...out].slice(0, 50);
}

/** Should this agent talk through ElevenLabs? Only local workspaces, then the admin switch / per-agent override. */
export function useElevenLabs(settings: ElevenLabsSettings, row: Pick<Row, "provider_override"> | null): boolean {
  if (row?.provider_override === "gemini") return false;
  if (row?.provider_override === "elevenlabs") return true;
  return settings.enabled_for_local === true;
}

export function expressiveOn(settings: ElevenLabsSettings, row: Pick<Row, "expressive_override"> | null): boolean {
  if (row?.expressive_override === false) return false;
  return settings.expressive?.enabled !== false;
}

/** Client tool definitions for our calling tools (same names, so engine-tools handles them unchanged). */
export function clientToolConfigs(agentType: string) {
  return CALLING_TOOL_DECLARATIONS(agentType).map((t) => ({
    type: "client",
    name: t.name,
    description: t.description,
    parameters: normalizeSchema(t.parameters, t.name),
    expects_response: true,
    response_timeout_secs: 12,
  }));
}

/** Creates each client tool once per distinct definition and returns their ids (shared between agents). */
async function ensureTools(db: SupabaseClient, agentType: string): Promise<string[]> {
  const ids: string[] = [];
  for (const cfg of clientToolConfigs(agentType)) {
    const hash = await sha256(JSON.stringify(cfg));
    const { data: hit } = await db.from("elevenlabs_tools").select("tool_id").eq("hash", hash).maybeSingle();
    if (hit?.tool_id) { ids.push(hit.tool_id); continue; }
    const created = await el<{ id: string }>("POST", "/v1/convai/tools", { tool_config: cfg });
    await db.from("elevenlabs_tools").upsert({ hash, name: cfg.name, tool_id: created.id });
    ids.push(created.id);
  }
  return ids;
}

type DictionaryRef = { id: string; version_id: string };

/** The word list as ElevenLabs rules: whole words in any letter case, longest first ("WhatsApp number" before "WhatsApp"). */
export function pronunciationRules(words: PronunciationWord[] | undefined) {
  const seen = new Set<string>();
  return (Array.isArray(words) ? words : [])
    .map((w) => ({ word: String(w?.word ?? "").trim(), say: String(w?.say ?? "").trim() }))
    .filter((w) => w.word && w.say && !seen.has(w.word.toLowerCase()) && seen.add(w.word.toLowerCase()))
    .sort((a, b) => b.word.length - a.word.length || (a.word < b.word ? -1 : 1))
    .map((w) => ({ type: "alias", string_to_replace: w.word, alias: w.say, case_sensitive: false, word_boundaries: true }));
}

/**
 * The shared pronunciation dictionary for the current word list, created once per distinct list (a changed list gets a new
 * one). Null = none.
 */
async function ensureDictionary(db: SupabaseClient, settings: ElevenLabsSettings): Promise<DictionaryRef | null> {
  const fixed = settings.expressive?.pronunciation_dictionary;
  if (fixed?.id) return fixed;
  const rules = pronunciationRules(settings.expressive?.pronunciation_words);
  if (!rules.length) return null;
  const hash = await sha256(`pronunciation|${JSON.stringify(rules)}`);
  const { data: hit } = await db.from("elevenlabs_tools").select("tool_id").eq("hash", hash).maybeSingle();
  let ref = String(hit?.tool_id ?? "");
  if (!ref) {
    const d = await el<DictionaryRef>("POST", "/v1/pronunciation-dictionaries/add-from-rules", { name: `BuildStart local Sinhala ${hash.slice(0, 8)}`, rules });
    ref = `${d.id}:${d.version_id}`;
    await db.from("elevenlabs_tools").upsert({ hash, name: "pronunciation_dictionary", tool_id: ref });
  }
  const [id, version_id] = ref.split(":");
  return id && version_id ? { id, version_id } : null;
}

/** Full ElevenLabs agent body (everything except tool ids, which are added after the tools exist). */
export async function agentBody(db: SupabaseClient, ctx: CompileContext, callingPrompt: string, settings: ElevenLabsSettings, row: Row | null, dictionary: DictionaryRef | null = null) {
  const voice = voiceFor(settings, ctx.calling?.voice_name);
  if (!voice) throw new Error("No ElevenLabs voice configured");
  const ex = settings.expressive ?? {};
  const emotion = expressiveOn(settings, row);
  const tags = emotion ? (ex.tags_by_type?.[ctx.agent.type] ?? []) : [];
  const language = baseLanguage(ctx.calling?.language, settings.language ?? "si");
  const sinhala = language === "si";
  // Sinhala: every price carries its Sinhala words, so the model copies them instead of working them out.
  // An uploaded sales playbook stays as written; its amounts are listed after the prompt.
  const ownFile = ctx.agent.type === "sales" ? playbookFile(ctx.blueprint)?.content ?? null : null;
  let prompt = `{{live_call_context}}\n\n${escapeBraces(sinhala ? annotateAround(callingPrompt, ownFile) : callingPrompt)}`;
  if (emotion && tags.length) {
    const rules = render((await template(db, "elevenlabs.expressive_rules")).body, { allowed_tags: tags.map((t) => `[${t}]`).join(", ") });
    prompt += `\n\n${rules}`;
  }
  if (sinhala) {
    const speech = (await template(db, "elevenlabs.sinhala_speech")).body.trim();
    if (speech) prompt += `\n\n${speech}`;
  }
  const planMax = Number(ctx.planLimits.max_call_seconds ?? 900);
  const greeting = ctx.calling?.greeting ?? "";
  const tts: Record<string, unknown> = {
    model_id: settings.tts_model ?? "eleven_v4_turbo",
    voice_id: voice.voice_id,
    agent_output_audio_format: "pcm_16000",
    stability: ex.stability ?? 0.5,
    similarity_boost: ex.similarity_boost ?? 0.75,
    speed: 1.0, // expressive.speed is applied by the engine, see engineVoiceModel
    expressive_mode: emotion,
    suggested_audio_tags: tags.map((tag) => ({ tag, description: TAG_HINTS[tag] ?? undefined })),
  };
  // Always sent, so a removed dictionary is also removed from the ElevenLabs agent.
  tts.pronunciation_dictionary_locators = dictionary ? [{ pronunciation_dictionary_id: dictionary.id, version_id: dictionary.version_id }] : [];
  return {
    voice,
    body: {
      name: `BuildStart · ${String(ctx.blueprint.business?.name ?? ctx.agent.name).slice(0, 60)} · ${ctx.agent.type}`,
      tags: ["buildstart", "local", `agent:${ctx.agent.id}`],
      conversation_config: {
        agent: {
          first_message: "{{first_message}}",
          language,
          dynamic_variables: { dynamic_variable_placeholders: { live_call_context: "", first_message: greeting } },
          prompt: {
            prompt,
            llm: settings.llm ?? "gemini-3.8-flash",
            temperature: settings.temperature ?? 0.4,
            reasoning_effort: settings.reasoning_effort ?? "low",
            service_tier: settings.service_tier === "fast" ? "fast" : "standard",
            backup_llm_config: { preference: "default" },
          },
        },
        asr: { quality: settings.asr_quality ?? "high", user_input_audio_format: "pcm_16000", keywords: asrKeywords(ctx) },
        tts,
        turn: {
          turn_timeout: settings.turn_timeout ?? 7,
          turn_eagerness: settings.turn_eagerness ?? "normal",
          speculative_turn: settings.speculative_turn ?? true,
        },
        conversation: {
          // The engine enforces the real limit (minutes left); this only stops ElevenLabs cutting calls at its 600 s default.
          max_duration_seconds: Math.min(7200, Math.max(60, planMax + 120)),
          client_events: [
            "conversation_initiation_metadata", "audio", "interruption", "user_transcript", "agent_response",
            "agent_response_correction", "agent_response_complete", "client_tool_call", "ping", "client_error",
          ],
        },
      },
      platform_settings: { auth: { enable_auth: true } },
    } as Record<string, any>,
  };
}

/**
 * Local workspaces only. Decides the provider for this agent, creates/updates its ElevenLabs agent when needed and
 * sets cfg.voice_model accordingly. Never throws: on an ElevenLabs error the agent keeps its last good ElevenLabs agent,
 * or (if it never had one) stays on Gemini, and the error is saved for the app and Superadmin.
 */
export async function applyElevenLabs(db: SupabaseClient, ctx: CompileContext, callingPrompt: string, cfg: AgentConfigPayload) {
  const settings = await loadElevenLabsSettings(db);
  const { data: rowData } = await db.from("elevenlabs_agents").select("*").eq("agent_id", ctx.agent.id).maybeSingle();
  const row = (rowData ?? null) as Row | null;
  const fallback = geminiFallbackVoice(settings, ctx.calling?.voice_name);

  if (!useElevenLabs(settings, row) || !apiKey()) {
    // Gemini for this local agent. An "el:" voice name means nothing to Gemini, so use the fallback voice.
    if (isElevenLabsVoice(cfg.voice_model)) cfg.voice_model = fallback;
    return { provider: "gemini" as const };
  }

  const sinhala = baseLanguage(ctx.calling?.language, settings.language ?? "si") === "si";
  if (sinhala) {
    // The opening lines are spoken word for word; the voice misreads digits in them.
    cfg.greeting_message = speakDigits(cfg.greeting_message);
    if (cfg.callback_greeting) cfg.callback_greeting = speakDigits(cfg.callback_greeting);
  }

  try {
    const dictionary = sinhala ? await ensureDictionary(db, settings).catch((e) => {
      if (row?.el_agent_id) throw e; // keep the last good agent
      console.error(JSON.stringify({ where: "elevenlabs-dictionary", error: String(e).slice(0, 300) }));
      return null; // a new agent still gets its voice; the next compile adds the dictionary
    }) : null;
    const { voice, body } = await agentBody(db, ctx, callingPrompt, settings, row, dictionary);
    const hash = await sha256(JSON.stringify(body) + JSON.stringify(clientToolConfigs(ctx.agent.type)));
    let elAgentId = row?.el_agent_id ?? null;
    if (!elAgentId || row?.synced_hash !== hash) {
      body.conversation_config.agent.prompt.tool_ids = await ensureTools(db, ctx.agent.type);
      if (elAgentId) {
        try {
          await el("PATCH", `/v1/convai/agents/${elAgentId}`, body);
        } catch (e) {
          if ((e as { status?: number }).status !== 404) throw e;
          elAgentId = null; // deleted on ElevenLabs: create a new one
        }
      }
      if (!elAgentId) elAgentId = (await el<{ agent_id: string }>("POST", "/v1/convai/agents/create", body)).agent_id;
      await db.from("elevenlabs_agents").upsert({
        agent_id: ctx.agent.id, el_agent_id: elAgentId, voice_id: voice.voice_id, synced_hash: hash,
        synced_at: new Date().toISOString(), sync_error: null, updated_at: new Date().toISOString(),
      });
    } else if (rowData?.sync_error) {
      await db.from("elevenlabs_agents").update({ sync_error: null, updated_at: new Date().toISOString() }).eq("agent_id", ctx.agent.id);
    }
    cfg.voice_model = engineVoiceModel(elAgentId, fallback, settings.expressive?.speed);
    return { provider: "elevenlabs" as const, elAgentId };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    await db.from("elevenlabs_agents").upsert({ agent_id: ctx.agent.id, sync_error: msg, updated_at: new Date().toISOString() });
    if (row?.el_agent_id) {
      cfg.voice_model = engineVoiceModel(row.el_agent_id, fallback, settings.expressive?.speed); // last good ElevenLabs agent keeps answering
      return { provider: "elevenlabs" as const, elAgentId: row.el_agent_id, error: msg };
    }
    if (isElevenLabsVoice(cfg.voice_model)) cfg.voice_model = fallback;
    return { provider: "gemini" as const, error: msg };
  }
}

type AgentRef = { id: string; workspace_id: string } | Record<string, any>;

/** True for a local agent that talks Sinhala through ElevenLabs. False on any doubt, so nothing changes for other agents. */
async function speaksSinhala(db: SupabaseClient, agent: AgentRef): Promise<boolean> {
  try {
    const { data: ws } = await db.from("workspaces").select("market").eq("id", agent.workspace_id).maybeSingle();
    if (ws?.market !== "local" || !apiKey()) return false;
    const [settings, { data: row }, { data: ch }] = await Promise.all([
      loadElevenLabsSettings(db),
      db.from("elevenlabs_agents").select("provider_override").eq("agent_id", agent.id).maybeSingle(),
      db.from("channel_configs").select("language").eq("agent_id", agent.id).eq("channel", "calling").maybeSingle(),
    ]);
    return useElevenLabs(settings, (row ?? null) as Pick<Row, "provider_override"> | null) && baseLanguage(ch?.language, settings.language ?? "si") === "si";
  } catch {
    return false;
  }
}

/** An outgoing call's opening line and notes with Sinhala number words (campaigns, callbacks, confirmations). */
export async function speakableCall<T extends { greeting?: string; context?: string }>(db: SupabaseClient, agent: AgentRef, p: T): Promise<T> {
  if (!/\d/.test(`${p.greeting ?? ""}${p.context ?? ""}`) || !(await speaksSinhala(db, agent))) return p;
  return { ...p, ...(p.greeting ? { greeting: speakDigits(p.greeting) } : {}), ...(p.context ? { context: annotateNumbers(p.context) } : {}) };
}

/** A live call's tool result (quotes, totals, prices) with the Sinhala words added to every amount. */
export async function speakableResult<T>(db: SupabaseClient, agent: AgentRef, result: T): Promise<T> {
  const spoken = annotateNumbersDeep(result);
  if (JSON.stringify(spoken) === JSON.stringify(result)) return result; // no amounts: no lookups during the call
  return (await speaksSinhala(db, agent)) ? spoken : result;
}

/** Deletes the agent's ElevenLabs agent (agent deleted, or workspace purged). Best effort. */
export async function deleteElevenLabsAgent(db: SupabaseClient, agentId: string) {
  const { data } = await db.from("elevenlabs_agents").select("el_agent_id").eq("agent_id", agentId).maybeSingle();
  if (!data?.el_agent_id || !apiKey()) return;
  try { await el("DELETE", `/v1/convai/agents/${data.el_agent_id}`); } catch { /* already gone */ }
}

/** Voice preview with an ElevenLabs voice (16 kHz PCM, 16-bit little endian). */
export async function previewPcm(voiceId: string, text: string, language: string, settings: ElevenLabsSettings): Promise<Uint8Array> {
  const key = apiKey();
  if (!key) throw new Error("ElevenLabs is not configured");
  const ex = settings.expressive ?? {};
  const res = await fetch(`${API}/v1/text-to-speech/${voiceId}?output_format=pcm_16000`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      text, model_id: settings.tts_model ?? "eleven_v4_turbo", language_code: baseLanguage(language, settings.language ?? "si"),
      voice_settings: { stability: ex.stability ?? 0.5, similarity_boost: ex.similarity_boost ?? 0.75 },
    }),
  });
  if (!res.ok) throw new Error(`ElevenLabs preview failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
