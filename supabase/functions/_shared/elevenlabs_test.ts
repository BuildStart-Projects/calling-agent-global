import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  applyElevenLabs, baseLanguage, engineVoiceModel, geminiFallbackVoice, isElevenLabsVoice, pronunciationRules, useElevenLabs,
  vocabulary, voiceFor, type ElevenLabsSettings,
} from "./elevenlabs.ts";
import { toAgentSkills } from "./skills/registry.ts";

const S: ElevenLabsSettings = {
  enabled_for_local: false,
  voices: [{ name: "el:yasiru", voice_id: "lJOTUymzwD2mdnUdmz1l", label: "Yasiru" }],
  default_voice: "el:yasiru",
  fallback_gemini_voice: "Orus",
  expressive: { speed: 1.1, stability: 0.3 },
};

Deno.test("provider: off by default, pilot override on, emergency override off", () => {
  assertEquals(useElevenLabs(S, null), false);
  assertEquals(useElevenLabs(S, { provider_override: "elevenlabs" }), true);
  assertEquals(useElevenLabs({ ...S, enabled_for_local: true }, null), true);
  assertEquals(useElevenLabs({ ...S, enabled_for_local: true }, { provider_override: "gemini" }), false);
  assertEquals(useElevenLabs({ ...S, enabled_for_local: true }, { provider_override: null }), true);
});

Deno.test("voices: el: voice, default for Gemini-voiced agents, Gemini fallback voice", () => {
  assertEquals(voiceFor(S, "el:yasiru")?.voice_id, "lJOTUymzwD2mdnUdmz1l");
  assertEquals(voiceFor(S, "Leda")?.voice_id, "lJOTUymzwD2mdnUdmz1l");
  assertEquals(geminiFallbackVoice(S, "Leda"), "Leda");
  assertEquals(geminiFallbackVoice(S, "el:yasiru"), "Orus");
  assertEquals(geminiFallbackVoice(S, null), "Orus");
  assert(isElevenLabsVoice("el:yasiru"));
  assert(!isElevenLabsVoice("Aoede"));
});

Deno.test("language: base codes", () => {
  assertEquals(baseLanguage("si-LK"), "si");
  assertEquals(baseLanguage("en-US"), "en");
  assertEquals(baseLanguage(null), "si");
  assertEquals(baseLanguage("weird value!"), "si");
});

Deno.test("pronunciation words: whole words, any case, longest first, no blanks or duplicates", () => {
  const rules = pronunciationRules([{ word: "WhatsApp", say: "වට්ස්ඇප්" }, { word: " whatsapp number ", say: "වට්ස්ඇප් නම්බර්" }, { word: "whatsapp", say: "x" }, { word: "", say: "y" }]);
  assertEquals(rules.map((r) => [r.string_to_replace, r.alias]), [["whatsapp number", "වට්ස්ඇප් නම්බර්"], ["WhatsApp", "වට්ස්ඇප්"]]);
  assert(rules.every((r) => r.type === "alias" && !r.case_sensitive && r.word_boundaries));
  assertEquals(pronunciationRules(undefined), []);
});

Deno.test("engine settings: eltts json, own language first, nothing missing is sent as null", () => {
  const p = { voice: S.voices![0]!, language: "si-LK", dictionary: { id: "d1", version_id: "v1" }, vocabulary: ["Acme"], fallback: "Orus" };
  const read = (v: string) => { assert(v.startsWith("eltts:{")); return JSON.parse(v.slice(6)); };
  const a = read(engineVoiceModel({ ...S, llm: "openai/gpt-6-luna", turn_timeout: 7, stt_langs: ["si-LK", "ta-IN"] }, p));
  assertEquals([a.voice_id, a.lang, a.dict, a.llm, a.turn_timeout_s, a.speed, a.fallback], ["lJOTUymzwD2mdnUdmz1l", "si", "d1:v1", "openai/gpt-6-luna", 7, 1.1, "Orus"]);
  assertEquals([a.stt_langs, a.vocab], [["si-LK", "ta-IN"], ["Acme"]]);
  assert(!Object.values(a).includes(null));
  assertEquals(read(engineVoiceModel(S, { ...p, language: "ta-IN", dictionary: null })).stt_langs, ["ta-IN", "si-LK"]);
  const en = read(engineVoiceModel(S, { ...p, language: "en-US", dictionary: null }));
  assertEquals([en.lang, en.stt_langs, en.dict], ["en", ["en-US", "si-LK", "ta-IN"], undefined]);
});

Deno.test("vocabulary: business and product names, no duplicates or long texts", () => {
  assertEquals(vocabulary({ blueprint: { business: { name: "Acme " } }, catalog: [{ name: "Tea" }, { name: "Tea" }, { name: "x".repeat(60) }, {}] } as any), ["Acme", "Tea"]);
});

/** Just enough of the database client: table → rows; records what is written. */
function fakeDb(tables: Record<string, any>) {
  const writes: Array<[string, any]> = [];
  const db = { from: (t: string) => {
    const filters: Record<string, unknown> = {};
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k: string, v: unknown) => { filters[k] = v; return q; },
      maybeSingle: () => Promise.resolve({ data: (tables[t] ?? []).find((r: any) => Object.entries(filters).every(([k, v]) => r[k] === v)) ?? null }),
      upsert: (v: any) => { writes.push([t, v]); return Promise.resolve({ error: null }); },
    };
    return q;
  } };
  return { db: db as any, writes };
}
const ctx = (over: Record<string, unknown> = {}) => ({
  agent: { id: "a1", name: "Sales" }, skills: toAgentSkills([{ skill_key: "sales", role: "main", enabled: true }]), blueprint: { business: { name: "Acme" } }, catalog: [], languages: new Map([["si-LK", "Sinhala"]]),
  calling: { language: "si-LK", voice_name: "el:yasiru" }, ...over,
}) as any;
const cfg = () => ({ business_prompt: "ORIGINAL", greeting_message: "ගාණ Rs 1,500", voice_model: "el:yasiru", tools: ["t"] }) as any;

Deno.test("compile: the local voice, the Gemini switch, and a problem that must not stop the agent", async () => {
  const key = Deno.env.get("ELEVENLABS_API_KEY");
  Deno.env.set("ELEVENLABS_API_KEY", "test");
  try {
    const templates = [
      { key: "elevenlabs.sinhala_speech", active: true, body: "SINHALA" },
      { key: "elevenlabs.voice_output_rules", active: true, body: "Speak {{language_name}}{{#sinhala}} in script{{/sinhala}}." },
    ];
    const settings = { key: "elevenlabs", value: { ...S, enabled_for_local: true } };

    // A row with an override "gemini": the agent stays on Gemini with its normal prompt.
    let c = cfg();
    await applyElevenLabs(fakeDb({ platform_settings: [settings], elevenlabs_agents: [{ agent_id: "a1", provider_override: "gemini" }] }).db, ctx(), "PROMPT", c);
    assertEquals([c.voice_model, c.business_prompt, c.greeting_message], ["Orus", "ORIGINAL", "ගාණ Rs 1,500"]);

    // The rules are missing: Gemini voice, normal prompt, error saved.
    c = cfg();
    let f = fakeDb({ platform_settings: [settings] });
    const res = await applyElevenLabs(f.db, ctx({ calling: { language: "en-US", voice_name: "el:yasiru" } }), "PROMPT", c);
    assertEquals([res.provider, c.voice_model, c.business_prompt], ["gemini", "Orus", "ORIGINAL"]);
    assert(f.writes.some(([t, v]) => t === "elevenlabs_agents" && /voice_output_rules/.test(v.sync_error)));

    // Normal. (The empty template is cached for a minute, so move the clock.)
    const now = Date.now;
    Date.now = () => now() + 120_000;
    try {
      c = cfg();
      f = fakeDb({ platform_settings: [settings], prompt_templates: templates, elevenlabs_agents: [{ agent_id: "a1", provider_override: null, sync_error: "old" }] });
      assertEquals((await applyElevenLabs(f.db, ctx(), "PROMPT Rs 1,500 {{x}}", c)).provider, "elevenlabs");
    } finally { Date.now = now; }
    assert(c.voice_model.startsWith("eltts:{"));
    assert(/^PROMPT Rs 1,500.*පන්සීය.*\{\{x\}\}\n\nSINHALA\n\nSpeak Sinhala in script\.$/s.test(c.business_prompt), c.business_prompt);
    assert(!/\d/.test(c.greeting_message));
    assertEquals(c.tools, ["t"]);
    assert(!c.voice_model.includes("office_sound")); // off: exactly what was sent before
    const on = cfg();
    await applyElevenLabs(fakeDb({ platform_settings: [settings], prompt_templates: templates }).db, ctx({ calling: { language: "si-LK", voice_name: "el:yasiru", office_sound: true } }), "PROMPT", on);
    assertEquals(JSON.parse(on.voice_model.slice(6)).office_sound, true);
    assert(!on.voice_model.includes("natural_opening")); // the same: only for agents that have it
    const opening = cfg();
    await applyElevenLabs(fakeDb({ platform_settings: [settings], prompt_templates: templates }).db, ctx({ blueprint: { business: { name: "Acme" }, natural_opening: true } }), "PROMPT", opening);
    assertEquals(JSON.parse(opening.voice_model.slice(6)), { ...JSON.parse(c.voice_model.slice(6)), natural_opening: true });
    assertEquals(f.writes.map(([t, v]) => [t, v.sync_error]), [["elevenlabs_agents", null]]);

    // Common-sense answers in the playbook's demo: only with both the switch and an own playbook file, as the very last part.
    const file = { filename: "p.md", content: "# Demo", uploaded_at: "2026-12-31T00:00:00Z" };
    const demoText = { key: "elevenlabs.demo_answers", active: true, body: "DEMO, never for {{business_name}}." };
    const promptOf = async (blueprint: Record<string, unknown>) => {
      const c = cfg();
      await applyElevenLabs(fakeDb({ platform_settings: [settings], prompt_templates: [...templates, demoText] }).db, ctx({ blueprint: { business: { name: "Acme" }, ...blueprint } }), "PROMPT", c);
      return c.business_prompt as string;
    };
    const plain = await promptOf({ sales_playbook_file: file });
    assertEquals(plain, "PROMPT\n\nSINHALA\n\nSpeak Sinhala in script.");
    for (const off of [{ demo_answers: true }, { demo_answers: false, sales_playbook_file: file }, { demo_answers: "true", sales_playbook_file: file }]) assertEquals(await promptOf(off), plain);
    assertEquals(await promptOf({ demo_answers: true, sales_playbook_file: file }), `${plain}\n\nDEMO, never for Acme.`);
  } finally {
    if (key === undefined) Deno.env.delete("ELEVENLABS_API_KEY"); else Deno.env.set("ELEVENLABS_API_KEY", key);
  }
});
