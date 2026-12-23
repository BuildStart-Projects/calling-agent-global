// Tests for the OpenRouter transport. fetch is faked: nothing here calls OpenRouter.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { aiGenerate, openRouterBody, parseOpenRouterReply, type ChatMessage } from "./llm.ts";
import { HttpError } from "./http.ts";

const msgs: ChatMessage[] = [{ role: "system", content: "Be brief." }, { role: "user", content: "hi" }];

Deno.test("openRouterBody: same models, standard Google endpoints first", () => {
  const b = openRouterBody({ model: "google/gemini-3-flash-preview", messages: msgs, maxTokens: 1500, temperature: 0.3 });
  assertEquals(b.model, "google/gemini-3-flash-preview");
  assertEquals(b.messages, msgs);
  assertEquals(b.max_tokens, 1500);
  assertEquals(b.temperature, 0.3);
  assertEquals(b.provider, { order: ["google-vertex/global", "google-ai-studio"], allow_fallbacks: true });

  const lite = openRouterBody({ model: "google/gemini-2.5-flash-lite", messages: msgs, maxTokens: 120 });
  assertEquals(lite.provider, { order: ["google-ai-studio"], allow_fallbacks: true });
  assertEquals(lite.temperature, 0.3);
});

Deno.test("openRouterBody: unknown model gets no provider setting; token floors kept", () => {
  const b = openRouterBody({ model: "some/other-model", messages: msgs, maxTokens: 100 });
  assertEquals(b.provider, undefined);
  assertEquals(b.max_tokens, 512);
  assertEquals(openRouterBody({ model: "google/gemini-2.5-flash-lite", messages: msgs, maxTokens: 10 }).max_tokens, 64);
  assertEquals(openRouterBody({ model: "google/gemini-3-flash-preview", messages: msgs }).max_tokens, 800);
});

Deno.test("parseOpenRouterReply: text, usage and finish reason", () => {
  const r = parseOpenRouterReply({ choices: [{ message: { content: "hello" }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 3 } }, msgs);
  assertEquals(r, { text: "hello", usage: { input_tokens: 12, output_tokens: 3, estimated: false }, finishReason: "stop" });
});

Deno.test("parseOpenRouterReply: missing usage is estimated, empty content is empty text", () => {
  const r = parseOpenRouterReply({ choices: [{ message: { content: null }, finish_reason: "length" }] }, msgs);
  assert(r);
  assertEquals(r.text, "");
  assertEquals(r.usage.estimated, true);
  assertEquals(r.finishReason, "length");
  const parts = parseOpenRouterReply({ choices: [{ message: { content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] } }] }, msgs);
  assertEquals(parts?.text, "ab");
});

Deno.test("parseOpenRouterReply: errors inside a 200 are not answers", () => {
  assertEquals(parseOpenRouterReply({ error: { message: "x" } }, msgs), null);
  assertEquals(parseOpenRouterReply({ choices: [] }, msgs), null);
  assertEquals(parseOpenRouterReply({ choices: [{ message: { content: "" }, finish_reason: "error" }] }, msgs), null);
  assertEquals(parseOpenRouterReply({ choices: [{ error: { code: 502 }, message: { content: "" } }] }, msgs), null);
});

// ---- aiGenerate with a fake fetch ----

type Seen = { url: string; init: RequestInit };
async function withFakeFetch(replies: Array<() => Response>, fn: (seen: Seen[]) => Promise<void>, key: string | null = "test-key") {
  const realFetch = globalThis.fetch;
  const realKey = Deno.env.get("OPENROUTER_API_KEY");
  const seen: Seen[] = [];
  let i = 0;
  globalThis.fetch = ((url: string, init: RequestInit) => {
    seen.push({ url: String(url), init });
    const make = replies[Math.min(i++, replies.length - 1)];
    return Promise.resolve(make());
  }) as typeof fetch;
  if (key === null) Deno.env.delete("OPENROUTER_API_KEY");
  else Deno.env.set("OPENROUTER_API_KEY", key);
  try {
    await fn(seen);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) Deno.env.delete("OPENROUTER_API_KEY");
    else Deno.env.set("OPENROUTER_API_KEY", realKey);
  }
}
const ok = (text: string) => () => new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2 } }), { status: 200 });
const status = (s: number) => () => new Response(JSON.stringify({ error: { code: s, message: "nope" } }), { status: s });

Deno.test("aiGenerate: posts to OpenRouter with the key and returns the reply", async () => {
  await withFakeFetch([ok("Hello!")], async (seen) => {
    const r = await aiGenerate({ model: "google/gemini-3-flash-preview", messages: msgs, maxTokens: 900, temperature: 0.3 });
    assertEquals(r.text, "Hello!");
    assertEquals(r.usage, { input_tokens: 5, output_tokens: 2, estimated: false });
    assertEquals(seen.length, 1);
    assertEquals(seen[0].url, "https://openrouter.ai/api/v1/chat/completions");
    const h = seen[0].init.headers as Record<string, string>;
    assertEquals(h.Authorization, "Bearer test-key");
    const body = JSON.parse(String(seen[0].init.body));
    assertEquals(body.model, "google/gemini-3-flash-preview");
    assertEquals(body.max_tokens, 900);
  });
});

Deno.test("aiGenerate: no key means 'AI is not configured' and no request", async () => {
  await withFakeFetch([ok("x")], async (seen) => {
    const e = await assertRejects(() => aiGenerate({ model: "google/gemini-2.5-flash-lite", messages: msgs }), HttpError);
    assertEquals(e.status, 503);
    assertEquals(seen.length, 0);
  }, null);
});

Deno.test("aiGenerate: 402 still surfaces as 'AI request failed (402).'", async () => {
  await withFakeFetch([status(402)], async () => {
    const e = await assertRejects(() => aiGenerate({ model: "google/gemini-2.5-flash-lite", messages: msgs }), HttpError);
    assertEquals(e.message, "AI request failed (402).");
  });
});

Deno.test("aiGenerate: a busy reply (429) is retried, then succeeds", async () => {
  await withFakeFetch([status(429), ok("second time")], async (seen) => {
    const r = await aiGenerate({ model: "google/gemini-2.5-flash-lite", messages: msgs });
    assertEquals(r.text, "second time");
    assertEquals(seen.length, 2);
  });
});

Deno.test("aiGenerate: an error inside a 200 is retried, then succeeds", async () => {
  const bad = () => new Response(JSON.stringify({ choices: [{ message: { content: "" }, finish_reason: "error" }] }), { status: 200 });
  await withFakeFetch([bad, ok("fine")], async (seen) => {
    const r = await aiGenerate({ model: "google/gemini-2.5-flash-lite", messages: msgs });
    assertEquals(r.text, "fine");
    assertEquals(seen.length, 2);
  });
});
