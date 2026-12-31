// The local voice (Hasini) for LOCAL workspaces only (reports/GEMINI_PLUS_ELLEVENLABS.md).
// Global workspaces never reach this code: compile-agent calls it only when workspaces.market = 'local'.
//
// The Go engine runs the call: Gemini Transcribe listens, GPT-6 Luna (OpenRouter) thinks and ElevenLabs only speaks. This
// file gives the engine what it needs: the prompt with the spoken-output rules, and voice_model = "eltts:{settings}".
// Tool calls still run through engine-tools.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { render, template } from "./templating.ts";
import { sha256, type CompileContext } from "./compiler.ts";
import type { AgentConfigPayload } from "./engine.ts";
import { annotateAround, annotateNumbers, annotateNumbersDeep, speakDigits } from "./sinhala-speech.ts";

const API = "https://api.elevenlabs.io";

export type ElevenLabsVoice = { name: string; voice_id: string; label: string };
export type PronunciationWord = { word: string; say: string };
export type ElevenLabsSettings = {
  enabled_for_local?: boolean;
  language?: string;
  tts_model?: string;
  /** OpenRouter model ids. llm_backup answers when llm fails twice. */
  llm?: string;
  llm_backup?: string;
  reasoning_effort?: string;
  stt_model?: string;
  stt_backup?: string;
  stt_langs?: string[];
  /** The backup also gets the audio when the first model has no text after this long. */
  stt_backup_after_ms?: number;
  /** The caller has finished after this much silence; thinking already starts at speculative_ms. */
  end_silence_ms?: number;
  speculative_ms?: number;
  min_speech_ms?: number;
  /** The caller interrupts after this much speech, at barge_in_level % of the agent's own level. */
  barge_in_ms?: number;
  barge_in_level?: number;
  /** Seconds of silence before the agent speaks up. */
  turn_timeout?: number;
  voices?: ElevenLabsVoice[];
  default_voice?: string;
  fallback_gemini_voice?: string;
  expressive?: {
    stability?: number;
    similarity_boost?: number;
    speed?: number;
    /** How to say words the voice gets wrong, for every local Sinhala agent. Edited in Superadmin → Settings. */
    pronunciation_words?: PronunciationWord[];
    /** A fixed ElevenLabs dictionary to use instead of the word list above (normally null). */
    pronunciation_dictionary?: { id: string; version_id: string } | null;
  };
};
type Row = { agent_id: string; provider_override: "elevenlabs" | "gemini" | null; sync_error: string | null };

/** Voice names of ElevenLabs voices start with "el:" (Gemini voices are plain names like "Aoede"). */
export const isElevenLabsVoice = (name: string | null | undefined) => Boolean(name && name.startsWith("el:"));

/** What the engine reads from voice_model: "eltts:{json}" (cascade_config.go). Missing values get the engine's defaults. */
export function engineVoiceModel(
  settings: ElevenLabsSettings,
  p: { voice: ElevenLabsVoice; language: string; dictionary: DictionaryRef | null; vocabulary: string[]; fallback: string; officeSound?: boolean; naturalOpening?: boolean },
): string {
  const ex = settings.expressive ?? {};
  const lang = baseLanguage(p.language, settings.language ?? "si");
  const usual = settings.stt_langs?.length ? settings.stt_langs : ["si-LK", "ta-IN"];
  // The agent's own language first; the list is never empty (automatic detection misreads short answers).
  const langs = usual.some((l) => baseLanguage(l) === lang) ? [...usual].sort((a, b) => Number(baseLanguage(b) === lang) - Number(baseLanguage(a) === lang)) : [p.language, ...usual];
  return `eltts:${JSON.stringify({
    voice_id: p.voice.voice_id, tts_model: settings.tts_model, lang,
    speed: ex.speed, stability: ex.stability, similarity: ex.similarity_boost,
    dict: p.dictionary ? `${p.dictionary.id}:${p.dictionary.version_id}` : undefined,
    llm: settings.llm, llm_backup: settings.llm_backup, thinking: settings.reasoning_effort,
    stt_model: settings.stt_model, stt_backup: settings.stt_backup, stt_langs: langs, stt_backup_after_ms: settings.stt_backup_after_ms,
    vocab: p.vocabulary,
    end_silence_ms: settings.end_silence_ms, speculative_ms: settings.speculative_ms, min_speech_ms: settings.min_speech_ms,
    barge_in_ms: settings.barge_in_ms, barge_in_level: settings.barge_in_level, turn_timeout_s: settings.turn_timeout,
    office_sound: p.officeSound || undefined, // off: not sent at all
    natural_opening: p.naturalOpening || undefined, // a hello doesn't restart the greeting, silence after it isn't waited out
    fallback: p.fallback,
  })}`;
}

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

/** "si-LK" → "si". */
export function baseLanguage(code: string | null | undefined, fallback = "si"): string {
  const b = (code ?? "").split(/[-_]/)[0]?.toLowerCase();
  return b && /^[a-z]{2,3}$/.test(b) ? b : fallback;
}

/** Business and product names help the speech recognition write them correctly. */
export function vocabulary(ctx: Pick<CompileContext, "blueprint" | "catalog">): string[] {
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
  if (!ref) try {
    const d = await el<DictionaryRef>("POST", "/v1/pronunciation-dictionaries/add-from-rules", { name: `BuildStart local Sinhala ${hash.slice(0, 8)}`, rules });
    ref = `${d.id}:${d.version_id}`;
    await db.from("elevenlabs_tools").upsert({ hash, name: "pronunciation_dictionary", tool_id: ref });
  } catch (e) {
    // ElevenLabs can't be reached: the words of the previous list are better than none.
    const { data: last } = await db.from("elevenlabs_tools").select("tool_id").eq("name", "pronunciation_dictionary").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!last?.tool_id) throw e;
    ref = String(last.tool_id);
  }
  const [id, version_id] = ref.split(":");
  return id && version_id ? { id, version_id } : null;
}

/**
 * The calling prompt for the local voice. The model's text is spoken as it is, so the output rules come last.
 * Sinhala: every price carries its Sinhala words, so the model copies them instead of working them out. An uploaded sales
 * playbook stays as written; its amounts are listed after the prompt.
 * Agents with demo_answers (set in the database, off for everyone else) play the caller's own staff in their playbook's demo:
 * the very last part lets them answer with common sense there, and only there.
 */
async function localPrompt(db: SupabaseClient, ctx: CompileContext, callingPrompt: string, language: string, sinhala: boolean): Promise<string> {
  const ownFile = ctx.skills.main.skill.playbook?.ownFile(ctx.blueprint) ?? null;
  const parts = [sinhala ? annotateAround(callingPrompt, ownFile) : callingPrompt];
  if (sinhala) parts.push((await template(db, "elevenlabs.sinhala_speech")).body);
  const rules = (await template(db, "elevenlabs.voice_output_rules")).body;
  if (!rules.trim()) throw new Error("The template elevenlabs.voice_output_rules is missing");
  const name = ctx.languages?.get(language) ?? new Intl.DisplayNames(["en"], { type: "language" }).of(language) ?? language;
  parts.push(render(rules, { language_name: name, sinhala }));
  if (ownFile && ctx.blueprint.demo_answers === true) {
    parts.push(render((await template(db, "elevenlabs.demo_answers")).body, { business_name: ctx.blueprint.business?.name || "your own company" }));
  }
  return parts.map((p) => p.trim()).filter(Boolean).join("\n\n");
}

/**
 * Local workspaces only. Decides the provider for this agent and, for the local voice, puts the adapted prompt and the
 * engine settings into cfg. Never throws: on an error the agent answers with the Gemini fallback voice and its normal
 * prompt, and the error is saved for the app and Superadmin.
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

  const language = ctx.calling?.language || `${settings.language ?? "si"}-LK`;
  const sinhala = baseLanguage(language, settings.language ?? "si") === "si";
  if (sinhala) {
    // The opening lines are spoken word for word; the voice misreads digits in them.
    cfg.greeting_message = speakDigits(cfg.greeting_message);
    if (cfg.callback_greeting) cfg.callback_greeting = speakDigits(cfg.callback_greeting);
  }

  let error: string | null = null;
  let provider: "elevenlabs" | "gemini" = "elevenlabs";
  try {
    const voice = voiceFor(settings, ctx.calling?.voice_name);
    if (!voice) throw new Error("No ElevenLabs voice configured");
    const prompt = await localPrompt(db, ctx, callingPrompt, language, sinhala);
    const dictionary = sinhala ? await ensureDictionary(db, settings).catch((e) => {
      error = (e as Error).message.slice(0, 500); // the voice works without it; the next compile tries again
      return null;
    }) : null;
    cfg.business_prompt = prompt;
    cfg.voice_model = engineVoiceModel(settings, { voice, language, dictionary, vocabulary: vocabulary(ctx), fallback, officeSound: ctx.calling?.office_sound === true, naturalOpening: ctx.blueprint.natural_opening === true });
  } catch (e) {
    error = (e as Error).message.slice(0, 500);
    provider = "gemini";
    if (isElevenLabsVoice(cfg.voice_model)) cfg.voice_model = fallback;
  }
  if (error) console.error(JSON.stringify({ where: "local-voice", agent: ctx.agent.id, error: String(error).slice(0, 300) }));
  if ((row?.sync_error ?? null) !== error) {
    await db.from("elevenlabs_agents").upsert({ agent_id: ctx.agent.id, sync_error: error, updated_at: new Date().toISOString() });
  }
  return { provider, error };
}

type AgentRef = { id: string; workspace_id: string } | Record<string, any>;

/** True for a local agent that talks Sinhala with the local voice. False on any doubt, so nothing changes for other agents. */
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
