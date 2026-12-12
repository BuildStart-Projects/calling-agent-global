import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  baseLanguage, clientToolConfigs, engineVoiceModel, escapeBraces, expressiveOn, geminiFallbackVoice, isElevenLabsVoice,
  normalizeSchema, pronunciationRules, useElevenLabs, voiceFor, type ElevenLabsSettings,
} from "./elevenlabs.ts";
import { CALLING_TOOL_DECLARATIONS } from "./runtime-tools.ts";

const S: ElevenLabsSettings = {
  enabled_for_local: false,
  voices: [{ name: "el:yasiru", voice_id: "lJOTUymzwD2mdnUdmz1l", label: "Yasiru" }],
  default_voice: "el:yasiru",
  fallback_gemini_voice: "Orus",
  expressive: { enabled: true },
};

Deno.test("provider: off by default, pilot override on, emergency override off", () => {
  assertEquals(useElevenLabs(S, null), false);
  assertEquals(useElevenLabs(S, { provider_override: "elevenlabs" }), true);
  assertEquals(useElevenLabs({ ...S, enabled_for_local: true }, null), true);
  assertEquals(useElevenLabs({ ...S, enabled_for_local: true }, { provider_override: "gemini" }), false);
  assertEquals(useElevenLabs({ ...S, enabled_for_local: true }, { provider_override: null }), true);
});

Deno.test("emotion: on by default, admin can switch off per agent or everywhere", () => {
  assertEquals(expressiveOn(S, null), true);
  assertEquals(expressiveOn(S, { expressive_override: false }), false);
  assertEquals(expressiveOn({ ...S, expressive: { enabled: false } }, null), false);
});

Deno.test("voices: el: voice, default for Gemini-voiced agents, Gemini fallback voice", () => {
  assertEquals(voiceFor(S, "el:yasiru")?.voice_id, "lJOTUymzwD2mdnUdmz1l");
  assertEquals(voiceFor(S, "Leda")?.voice_id, "lJOTUymzwD2mdnUdmz1l");
  assertEquals(geminiFallbackVoice(S, "Leda"), "Leda");
  assertEquals(geminiFallbackVoice(S, "el:yasiru"), "Orus");
  assertEquals(geminiFallbackVoice(S, null), "Orus");
  assert(isElevenLabsVoice("el:yasiru"));
  assert(!isElevenLabsVoice("Aoede"));
  assertEquals(engineVoiceModel("agent_abc", "Orus"), "elevenlabs:agent_abc:Orus");
  assertEquals(engineVoiceModel("agent_abc", "Orus", 1), "elevenlabs:agent_abc:Orus");
  assertEquals(engineVoiceModel("agent_abc", "Orus", 1.5), "elevenlabs:agent_abc:Orus:1.5");
  assertEquals(engineVoiceModel("agent_abc", "Orus", 3), "elevenlabs:agent_abc:Orus:1.5");
});

Deno.test("language: base codes", () => {
  assertEquals(baseLanguage("si-LK"), "si");
  assertEquals(baseLanguage("en-US"), "en");
  assertEquals(baseLanguage(null), "si");
  assertEquals(baseLanguage("weird value!"), "si");
});

Deno.test("prompt: literal braces can't become ElevenLabs variables", () => {
  assertEquals(escapeBraces("say {{name}} now"), "say { {name} } now");
  assertEquals(escapeBraces("no braces"), "no braces");
});

Deno.test("tools: every property gets a description; names and required fields unchanged", () => {
  const s = normalizeSchema({ type: "object", properties: { items: { type: "array", items: { type: "object", properties: { qty: { type: "integer" } } } } }, required: ["items"] }, "quote_order");
  const items = (s.properties as any).items;
  assert(items.description);
  assert(items.items.description);
  assert(items.items.properties.qty.description);
  assertEquals(s.required, ["items"]);
  for (const type of ["booking", "sales", "order"]) {
    const decl = CALLING_TOOL_DECLARATIONS(type);
    const cfgs = clientToolConfigs(type);
    assertEquals(cfgs.map((c) => c.name), decl.map((d) => d.name));
    for (const c of cfgs) {
      assertEquals(c.type, "client");
      assertEquals(c.expects_response, true);
      const walk = (n: any, top = false) => {
        if (!top) assert(n.description, `${c.name}: missing description`);
        for (const v of Object.values(n.properties ?? {})) walk(v);
        if (n.items) walk(n.items);
      };
      walk(c.parameters, true);
    }
  }
});

Deno.test("tools: normalizing never changes the original declarations (Gemini keeps them as they are)", () => {
  const before = JSON.stringify(CALLING_TOOL_DECLARATIONS("order"));
  clientToolConfigs("order");
  assertEquals(JSON.stringify(CALLING_TOOL_DECLARATIONS("order")), before);
});

Deno.test("pronunciation words: whole words, any case, longest first, no blanks or duplicates", () => {
  const rules = pronunciationRules([{ word: "WhatsApp", say: "වට්ස්ඇප්" }, { word: " whatsapp number ", say: "වට්ස්ඇප් නම්බර්" }, { word: "whatsapp", say: "x" }, { word: "", say: "y" }]);
  assertEquals(rules.map((r) => [r.string_to_replace, r.alias]), [["whatsapp number", "වට්ස්ඇප් නම්බර්"], ["WhatsApp", "වට්ස්ඇප්"]]);
  assert(rules.every((r) => r.type === "alias" && !r.case_sensitive && r.word_boundaries));
  assertEquals(pronunciationRules(undefined), []);
});
