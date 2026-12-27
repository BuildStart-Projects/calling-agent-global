// All text AI (Orchestrator, Messaging Agent, extraction, summaries, translations) goes through OpenRouter,
// with the same Gemini models as before. OPENROUTER_API_KEY is the same key the Go engine uses.
//   POST https://openrouter.ai/api/v1/chat/completions  Authorization: Bearer OPENROUTER_API_KEY
//   body { model, messages, max_tokens, temperature, provider } → { choices: [{ message, finish_reason }], usage }
// We don't use function calling or streaming here, so agents use a JSON action protocol (see json-agent.ts).
// The Calling Agent is NOT here — it runs inside the Go engine.

import { HttpError } from "./http.ts";

export type Usage = { input_tokens: number; output_tokens: number; estimated: boolean };
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
/** A user message with pictures: https://openrouter.ai/docs (image_url with a data: address; JPEG, PNG or WebP). */
export type PictureMessage = { role: "user"; content: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> };
type AnyMessage = ChatMessage | PictureMessage;

export const MODELS = {
  orchestrator: "google/gemini-3-flash-preview",
  messaging: "google/gemini-3-flash-preview",
  extractor: "google/gemini-2.5-flash-lite",
  // Photos and scanned pages. A wrong price costs the owner more than the better model does (well under 1 cent a photo).
  vision: "google/gemini-3-flash-preview",
  summarizer: "google/gemini-3-flash-preview",
  light: "google/gemini-2.5-flash-lite",
  // Short fixed lines the agent speaks word for word (greetings): quality matters more than cost here.
  writer: "google/gemini-3-flash-preview",
} as const;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

// Standard Google endpoints first. Left alone, OpenRouter prefers the cheapest "flex" endpoints, which are slower.
// allow_fallbacks keeps every other endpoint of the model as a backup. Models not listed use OpenRouter's default.
const PROVIDER_ORDER: Record<string, string[]> = {
  "google/gemini-3-flash-preview": ["google-vertex/global", "google-ai-studio"],
  "google/gemini-2.5-flash-lite": ["google-ai-studio"],
};

type GenerateParams = { model: string; messages: AnyMessage[]; maxTokens?: number; temperature?: number; timeoutMs?: number };

/** The OpenRouter request body. Exported for tests. */
export function openRouterBody(p: GenerateParams): Record<string, unknown> {
  // Thinking models (2.5-flash / pro) spend part of the budget on reasoning; keep a floor so replies aren't empty.
  const maxTokens = Math.max(p.maxTokens ?? 800, /flash-lite/.test(p.model) ? 64 : 512);
  const body: Record<string, unknown> = { model: p.model, messages: p.messages, max_tokens: maxTokens, temperature: p.temperature ?? 0.3 };
  const order = PROVIDER_ORDER[p.model];
  if (order) body.provider = { order, allow_fallbacks: true };
  return body;
}

/** Reads an OpenRouter chat reply. Returns null when it holds no usable answer (an error inside a 200). Exported for tests. */
// deno-lint-ignore no-explicit-any
export function parseOpenRouterReply(j: any, messages: AnyMessage[]): { text: string; usage: Usage; finishReason: string } | null {
  const choice = j?.choices?.[0];
  if (!choice || j?.error || choice.error || choice.finish_reason === "error") return null;
  const content = choice.message?.content;
  const text = typeof content === "string"
    ? content
    // deno-lint-ignore no-explicit-any
    : Array.isArray(content) ? content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("") : "";
  const usage: Usage = j.usage
    ? { input_tokens: j.usage.prompt_tokens ?? 0, output_tokens: j.usage.completion_tokens ?? 0, estimated: false }
    : { input_tokens: estimateTokens(messages.map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => (c.type === "text" ? c.text : "x".repeat(4400))).join("\n"))).join("\n")), output_tokens: estimateTokens(text), estimated: true };
  return { text, usage, finishReason: String(choice.finish_reason ?? "") };
}

export async function aiGenerate(p: GenerateParams): Promise<{ text: string; usage: Usage; finishReason: string }> {
  const key = Deno.env.get("OPENROUTER_API_KEY");
  if (!key) throw new HttpError(503, "llm_unconfigured", "AI is not configured.");

  const body = JSON.stringify(openRouterBody(p));
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), p.timeoutMs ?? 60_000);
    try {
      const res = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body,
        signal: ctl.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        console.warn(JSON.stringify({ fn: "llm", level: "warn", model: p.model, status: res.status, attempt, detail: (await res.text().catch(() => "")).slice(0, 300) }));
        lastErr = new HttpError(res.status === 429 ? 429 : 502, "llm_busy", "AI is busy. Please retry in a moment.");
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1) ** 2));
        continue;
      }
      if (!res.ok) {
        // e.g. 402 = OpenRouter credits used up, 401 = bad key, 400 = bad request. Log OpenRouter's reason.
        console.error(JSON.stringify({ fn: "llm", level: "error", model: p.model, status: res.status, detail: (await res.text().catch(() => "")).slice(0, 300) }));
        throw new HttpError(502, "llm_error", `AI request failed (${res.status}).`);
      }
      const reply = parseOpenRouterReply(await res.json(), p.messages);
      if (!reply) {
        lastErr = new HttpError(502, "llm_busy", "AI is busy. Please retry in a moment.");
        console.warn(JSON.stringify({ fn: "llm", level: "warn", model: p.model, status: res.status, attempt, detail: "reply held an error" }));
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1) ** 2));
        continue;
      }
      return reply;
    } catch (e) {
      lastErr = e;
      if (e instanceof HttpError && e.status !== 502) throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof HttpError ? lastErr : new HttpError(502, "llm_unreachable", "Couldn't reach the AI. Please try again.");
}

export function addUsage(a: Usage, b: Usage): Usage {
  return { input_tokens: a.input_tokens + b.input_tokens, output_tokens: a.output_tokens + b.output_tokens, estimated: a.estimated || b.estimated };
}

/** Parses the first JSON object in a model reply (tolerates ``` fences and leading prose). */
export function parseJsonObject<T = Record<string, unknown>>(text: string): T | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  try { return JSON.parse(cleaned) as T; } catch { /* fall through */ }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)) as T; } catch { /* ignore */ }
  }
  return null;
}

/** Rough fallback when a provider omits usage (≈4 chars/token). */
export function estimateTokens(s: string): number {
  return Math.ceil((s?.length ?? 0) / 4);
}
