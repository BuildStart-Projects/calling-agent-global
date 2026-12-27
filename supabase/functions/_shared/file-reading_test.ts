// Reading files into facts. The AI itself is never called: its answers are made up here.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { amount, checkNumbers, chunksOf, digestChanges, headline, mergeDigests, parseLines, readImages, readText } from "./file-reading.ts";
import { Provenance } from "./provenance.ts";

Deno.test("amounts as people print them", () => {
  assertEquals(["Rs. 4,999.00", "1,50,000", "12.50", "1.250,50", "1.250.000", "3,5", "from 900", "free", "25 000"].map(amount), [4999, 150000, 12.5, 1250.5, 1250000, 3.5, 900, null, 25000]);
  const p = new Provenance("Land 25 lakhs, van 1,50,000, setup 15k, ٤٥٠");
  assert([2500000, 150000, 15000, 450].every((n) => p.hasNumber(n)) && !p.hasNumber(16000));
});

Deno.test("the model's lines, also when it adds something around them or is cut off", () => {
  const { digest: d } = parseLines("```\nHere is the list:\nI| හෙයාර් කට් | 1,500 | LKR | 45\n?I| Colour | from 9000\nH| fri-sun | 10:00-14:00\nH| mon, wed | closed\nP| payment_methods | cash, Visa\nP| nonsense | x\nN| Parking behind the shop\nI| Perm | 12");
  assertEquals(d.items.map((i) => [i.name, i.price, i.minutes, i.from, i.unsure]), [["හෙයාර් කට්", 1500, 45, false, false], ["Colour", 9000, null, true, true], ["Perm", 12, null, false, false]]);
  assertEquals(d.hours, { fri: [["10:00", "14:00"]], sat: [["10:00", "14:00"]], sun: [["10:00", "14:00"]], mon: [], wed: [] });
  assertEquals([Object.keys(d.rules), d.notes], [["payment_methods"], ["Parking behind the shop"]]);
  assertEquals(headline(d), "3 items, prices, opening hours, rules found");
  assertEquals([parseLines("X| too blurred").unreadable, parseLines("I| A | 1\nX| page 2").unreadable], [true, false]);
});

Deno.test("pages together: an item twice counts once, with two prices it is one to check", () => {
  const p = (t: string) => parseLines(t).digest, d = mergeDigests([p("I| Tea | 100\nI| Cake"), p("I| tea | 100\nI| Cake | 500\nI| Tea | 120\nI| Tea+ | 90")]);
  assertEquals(d.items.map((i) => [i.name, i.price, i.unsure]), [["Tea", 100, true], ["Cake", 500, false], ["Tea+", 90, false]]);
});

Deno.test("a script isn't a price list, also when the model doesn't say so", () => {
  const p = (t: string) => mergeDigests([parseLines(t).digest]);
  const d = p("I| RULE 01\nI| STAGE 1\nI| Step 2.1\nI| DEMO 04 | 4\nI| Growth Plan | 16999\nN| Speak warmly");
  assertEquals([d.guide, d.items.map((i) => [i.name, i.unsure]), d.notes, headline(d)], [true, [["Growth Plan", true]], [], "A script or playbook, with 1 item, prices"]);
  assertEquals(mergeDigests([parseLines("I| Tea | 100").digest, parseLines("S| playbook").digest]).items[0]!.unsure, true);
  const courses = p("I| Stage 1 | 5000\nI| Stage 2 | 6000\nI| Stage 3 | 7000\nI| Free trial");
  assertEquals([courses.guide, courses.items.length], [undefined, 4], "stages that are sold are products");
});

Deno.test("a price that isn't in the text is not saved", () => {
  const d = checkNumbers(parseLines("I| Tea | 100\nI| Cake | 555").digest, "Tea 100, Cake 500");
  assertEquals(d.items.map((i) => [i.price, i.unsure]), [[100, false], [null, true]]);
  const c = digestChanges(d, {}, { currency: "LKR", items: [], faqs: [], notes: null });
  assertEquals([c.sure.length, c.check.length], [1, 1]);
});

const settings = { from: (t: string) => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }), eq: () => ({ maybeSingle: () => Promise.resolve({ data: { body: "RULES", version: 1 } }), single: () => Promise.resolve({ data: { body: "RULES", version: 1 } }), limit: () => ({ maybeSingle: () => Promise.resolve({ data: { body: "RULES", version: 1 } }) }), order: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve({ data: { body: "RULES", version: 1 } }) }) }) }) }) }), t }) } as any;
async function withAi<T>(answers: Array<[text: string, reason?: string]>, run: () => Promise<T>): Promise<[T, any[]]> {
  const real = globalThis.fetch, sent: any[] = []; Deno.env.set("OPENROUTER_API_KEY", "test");
  globalThis.fetch = ((_u: string, i: RequestInit) => { sent.push(JSON.parse(i.body as string)); const [content, finish_reason = "stop"] = answers.shift()!; return Promise.resolve(Response.json({ choices: [{ message: { content }, finish_reason }], usage: { prompt_tokens: 10, completion_tokens: 5 } })); }) as any;
  try { return [await run(), sent]; } finally { globalThis.fetch = real; Deno.env.delete("OPENROUTER_API_KEY"); }
}

Deno.test("text goes to the cheap model, pictures to the one that can see", async () => {
  const [t, a] = await withAi([["I| Tea | 100"]], () => readText(settings, "Tea 100"));
  assertEquals([a[0].model, a.length, t.digest.items.length], ["google/gemini-2.5-flash-lite", 1, 1]);
  const url = "data:image/jpeg;base64,AAAA", [i, b] = await withAi([["I| Tea | 100"]], () => readImages(settings, [url, url]));
  assertEquals([b[0].model, b[0].messages[1].content.map((c: any) => c.type), b[0].messages[1].content[1].image_url.url, i.usage.input_tokens], ["google/gemini-3-flash-preview", ["text", "image_url", "image_url"], url, 10]);
});

Deno.test("a long list: cut between lines, and a part that is too full is read in halves", async () => {
  const lines = Array.from({ length: 900 }, (_, i) => `Item ${i} costs ${i + 1000}`), text = lines.join("\n"), parts = chunksOf(text);
  assertEquals([parts.join(""), parts.every((p) => /^\n?Item/.test(p))], [text, true]);
  const [r, sent] = await withAi([["I| A | 1000", "length"], ["I| A | 1000"], ["I| B | 1001"]], () => readText(settings, lines.slice(0, 100).join("\n")));
  assertEquals([sent.length, r.digest.items.map((i) => i.name)], [3, ["A", "B"]]);
});
