import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { spokenStyle, spokenStyleBlock, spokenStyleNotes } from "./spoken-style.ts";

// Every language offered in the app (public.languages) must get its own spoken style.
const CATALOG = ["af-ZA", "ar-EG", "ar-SA", "bn-IN", "cmn-CN", "de-DE", "en-AU", "en-GB", "en-IN", "en-US", "es-ES", "es-US", "fil-PH", "fr-FR", "hi-IN", "id-ID", "it-IT", "ja-JP", "ko-KR", "mr-IN", "ms-MY", "nl-NL", "pl-PL", "pt-BR", "pt-PT", "ro-RO", "ru-RU", "si-LK", "sw-KE", "ta-IN", "te-IN", "th-TH", "tr-TR", "uk-UA", "ur-PK", "vi-VN"];

Deno.test("every catalog language has notes and five example pairs", () => {
  for (const code of CATALOG) {
    const s = spokenStyle(code);
    assert(s, `missing style for ${code}`);
    assert(s.notes.length > 40, code);
    assertEquals(s.examples.length, 5, code);
    for (const [w, sp] of s.examples) assert(w.trim() && sp.trim() && w !== sp, `${code}: ${w}`);
  }
});

Deno.test("regional variants pick the right dialect", () => {
  assertStringIncludes(spokenStyle("ar-EG")!.notes, "Egyptian");
  assertStringIncludes(spokenStyle("ar-SA")!.notes, "Gulf");
  assertStringIncludes(spokenStyle("es-ES")!.notes, "Spain");
  assertStringIncludes(spokenStyle("es-US")!.notes, "Latin American");
  assertStringIncludes(spokenStyle("pt-PT")!.notes, "European");
  assertStringIncludes(spokenStyle("pt-BR")!.notes, "Brazilian");
  assertStringIncludes(spokenStyle("zh-CN")!.notes, "Mandarin");
  assertEquals(spokenStyle("xx-YY"), null);
  assertEquals(spokenStyle(null), null);
});

Deno.test("calling block: rules always, examples for the agent's language", () => {
  const si = spokenStyleBlock("si-LK", "Sinhala");
  assertStringIncludes(si, "SPEAK LIKE A REAL PERSON");
  assertStringIncludes(si, "කියන්න, මම කොහොමද ඔයාට උදව් කරන්නේ?");
  assertStringIncludes(si, "not facts about this business");
  const unknown = spokenStyleBlock("xx-YY", "Klingon");
  assertStringIncludes(unknown, "really speak Klingon");
  assert(!unknown.includes("✗"));
  assertEquals(spokenStyleNotes("ta-IN", "Tamil", 2).split("\n").filter((l) => l.startsWith("  ✗")).length, 2);
});
