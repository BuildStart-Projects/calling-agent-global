import { assert, assertEquals } from "jsr:@std/assert@1";
import { annotateAround, annotateNumbers, annotateNumbersDeep, sinhalaNumber, sinhalaRupees, speakDigits } from "./sinhala-speech.ts";

Deno.test("Sinhala numbers", () => {
  const cases: Array<[number, string]> = [
    [0, "බිංදුව"], [5, "පහ"], [20, "විස්ස"], [31, "තිස් එක"], [100, "සීය"], [150, "එකසිය පනහ"], [500, "පන්සීය"], [999, "නවසිය අනූ නවය"],
    [1000, "දාහ"], [1200, "එක්දාස් දෙසීය"], [2000, "දෙදාහ"], [4900, "හාරදාස් නවසීය"], [10900, "දහදාස් නවසීය"], [11499, "එකොළොස්දාස් හාරසිය අනූ නවය"],
    [16999, "දාසයදාස් නවසිය අනූ නවය"], [25999, "විසි පන්දාස් නවසිය අනූ නවය"], [34999, "තිස් හතරදාස් නවසිය අනූ නවය"], [50000, "පනස්දාහ"],
    [100000, "ලක්ෂය"], [125000, "එක් ලක්ෂ විසි පන්දාහ"], [250000, "දෙලක්ෂ පනස්දාහ"],
  ];
  for (const [n, w] of cases) assertEquals(sinhalaNumber(n), w);
  for (const n of [-1, 1.5, 10_000_000, NaN]) assertEquals(sinhalaNumber(n), null);
  assertEquals(sinhalaRupees(1250.5), "රුපියල් එක්දාස් දෙසිය පනහ සත පනහ");
  assertEquals(sinhalaRupees(0), null);
});

Deno.test("every number up to 100,000 has its own words", () => {
  const seen = new Set<string>();
  for (let n = 0; n <= 100_000; n++) {
    const w = sinhalaNumber(n)!;
    if (!w || /undefined|\s\s|^\s|\s$/.test(w) || seen.has(w)) throw new Error(`${n}: ${w}`);
    seen.add(w);
  }
});

Deno.test("prompts: amounts and big counts keep their digits and get words", () => {
  assertEquals(annotateNumbers("Calls: 25999 LKR. Was Rs 29,999 a month."), 'Calls: 25999 LKR (say "රුපියල් විසි පන්දාස් නවසිය අනූ නවය"). Was Rs 29,999 (say "රුපියල් විසි නවදාස් නවසිය අනූ නවය") a month.');
  assertEquals(annotateNumbers("Rs. 4,900."), 'Rs. 4,900 (say "රුපියල් හාරදාස් නවසීය").');
  assertEquals(annotateNumbers("1,200 AI call minutes"), '1,200 (say "එක්දාස් දෙසීය") AI call minutes');
  for (const same of ["Rs. 10 lakh a month", "Rs 1,000-2,000", "call 0779638667", "10:00–20:00", "55% off", "https://x.y/play/491612/7e", "31 December 2026", "Rs 5k", "20 USD", "[s12] Enterprise+", "version 1.2"]) assertEquals(annotateNumbers(same), same);
});

Deno.test("tool results: only texts with amounts change", () => {
  assertEquals(annotateNumbersDeep({ ok: true, quote_id: "3f2a1b00-1111", lines: [{ qty: 2, unit: "4900 LKR" }], total: "9800 LKR", note: null }),
    { ok: true, quote_id: "3f2a1b00-1111", lines: [{ qty: 2, unit: '4900 LKR (say "රුපියල් හාරදාස් නවසීය")' }], total: '9800 LKR (say "රුපියල් නවදාස් අටසීය")', note: null });
});

Deno.test("fixed lines: digits become words; phones, times and other languages stay", () => {
  assertEquals(speakDigits("දෙසැම්බර් 31 වෙනකන් විතරයි."), "දෙසැම්බර් තිස් එක වෙනකන් විතරයි.");
  assertEquals(speakDigits("දවස් 14ක් ඇතුළත"), "දවස් දාහතරක් ඇතුළත");
  assertEquals(speakDigits("25 වෙනිදා එන්න"), "විසි පස්වෙනිදා එන්න");
  assertEquals(speakDigits("මුළු ගාණ Rs 4,999"), "මුළු ගාණ රුපියල් හාරදාස් නවසිය අනූ නවය");
  for (const same of ["0779638667 ට කෝල් කරන්න", "077 963 8667 ට කෝල් කරන්න", "රෑ 8.30ට එන්න", "10:30 ට එන්න", "24/7 උත්තර දෙනවා", "ඔයාගේ order ORD-1024", "Christmas price until 31 December"]) assertEquals(speakDigits(same), same);
});

Deno.test("an uploaded playbook stays word for word; its amounts are listed after the prompt", () => {
  const file = "# Offer\nNormal Rs. 8,999/month, offer Rs. 7,999/month, 1,200 minutes. Again Rs. 7,999/month";
  const out = annotateAround(`Price: Rs 500\n${file}\nEnd Rs 500`, file);
  assert(out.includes(file));
  assertEquals(out.split("- Rs. 7,999: say").length, 2);
  assert(out.startsWith(annotateNumbers("Price: Rs 500")) && out.includes("- 1,200: say"));
  assertEquals(annotateAround("Price: Rs 500", null), annotateNumbers("Price: Rs 500"));
});
