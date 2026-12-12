import { assert, assertEquals } from "jsr:@std/assert@1";
import { cleanPlaybook, digitNumbers, nextStepLabel, PLAYBOOK_FILE_MAX, playbookFile, playbookFileProblem, renderPlaybookBlock, salesNextStep, salesPlaybookPrompt } from "./sales-playbook.ts";
import { Provenance } from "./provenance.ts";
import { toolsForType, CALLING_TOOL_DECLARATIONS } from "./runtime-tools.ts";
import { spokenStyleBlock } from "./spoken-style.ts";
import { readiness, type KnowledgeSnapshot } from "./blueprint.ts";

const draft = {
  customer_types: [
    { name: "Parents", how_to_spot: "asks about their child", problems: ["child is weak at maths"], pitch_points: ["small classes of 15 students", "monthly fee is 4,500 rupees"] },
    { name: "Adults", how_to_spot: "asks for themselves", problems: ["busy at work"], pitch_points: ["90% pass rate", "weekend classes"] },
    { name: "", pitch_points: ["ignored, no name"] },
  ],
  discovery_questions: ["Who is the class for?", "Which grade?"],
  objections: [{ objection: "Too expensive", answer: "You can pay 1,000 a week" }, { objection: "No time", answer: "Weekend classes are available" }],
  proof: ["Running since 2015", "500 students passed"],
  offer: "First class free",
  next_step: { action: "register", how: "Register on WhatsApp" },
  never_say: ["Never promise a pass"],
};
const source = "Maths classes. Small classes of 15 students. Monthly fee 4500 rupees. Weekend classes. Running since 2015. First class free.";

Deno.test("digitNumbers handles thousands and decimals", () => {
  assertEquals(digitNumbers("Rs 4,500 or 1.5 hours, 90%"), [4500, 1.5, 90]);
});

Deno.test("AI drafts: lines with numbers not in the owner's information are dropped", () => {
  const prov = new Provenance(source);
  const { playbook, dropped } = cleanPlaybook(draft, (n) => prov.hasNumber(n));
  assert(playbook);
  assertEquals(playbook.customer_types.length, 2); // nameless type removed
  assertEquals(playbook.customer_types[0]!.pitch_points, ["small classes of 15 students", "monthly fee is 4,500 rupees"]);
  assertEquals(playbook.customer_types[1]!.pitch_points, ["weekend classes"]); // "90% pass rate" invented
  assertEquals(playbook.objections.map((o) => o.objection), ["No time"]); // "1,000 a week" invented
  assertEquals(playbook.proof, ["Running since 2015"]); // "500 students" invented
  assertEquals(playbook.next_step, { action: "register", how: "Register on WhatsApp" });
  assert(dropped.includes("90% pass rate"));
});

Deno.test("owner edits are kept as written; bad next step falls back to callback", () => {
  const { playbook } = cleanPlaybook({ ...draft, next_step: { action: "hack", how: "" } });
  assert(playbook);
  assertEquals(playbook.proof.length, 2);
  assertEquals(playbook.next_step.action, "callback");
});

Deno.test("no usable customer type means no playbook", () => {
  assertEquals(cleanPlaybook({ customer_types: [{ name: "x", pitch_points: [] }] }).playbook, null);
  assertEquals(cleanPlaybook(null).playbook, null);
  assertEquals(renderPlaybookBlock(undefined), "");
});

Deno.test("rendered block stays within the budget and keeps the key parts", () => {
  const big = { ...draft, customer_types: Array.from({ length: 5 }, (_, i) => ({ name: `Type ${i}`, how_to_spot: "x".repeat(190), problems: ["p".repeat(150), "q".repeat(150), "r".repeat(150)], pitch_points: ["a".repeat(190), "b".repeat(190), "c".repeat(190)] })) };
  const out = renderPlaybookBlock(big, 3500);
  assert(out.length <= 3500);
  assert(out.startsWith("SALES PLAYBOOK"));
  const small = renderPlaybookBlock(draft);
  assert(small.includes("Next step when they are ready: register / sign up — Register on WhatsApp"));
  assert(small.includes("Current offer (exactly as stated, never change it): First class free"));
});

Deno.test("next step label from playbook, then owner notes, then callback", () => {
  assertEquals(nextStepLabel(draft), "register / sign up (Register on WhatsApp)");
  assertEquals(nextStepLabel(undefined, { next_step: "demo", next_step_how: "online" }), "book a demo (online)");
  assertEquals(nextStepLabel(undefined), "get a call back from the team");
});

Deno.test("sales capture_lead only for sales; booking and order tools unchanged", () => {
  const lead = (t: string) => toolsForType(t).find((x) => x.name === "capture_lead")!;
  assert(JSON.stringify(lead("sales")).includes("ready_to_buy"));
  for (const t of ["booking", "order"]) {
    assert(!JSON.stringify(lead(t)).includes("ready_to_buy"));
    assertEquals(lead(t).description, "Record what the customer wants so the team can follow up (questions you can't answer, booking or order requests, quote requests).");
  }
  assertEquals(CALLING_TOOL_DECLARATIONS("sales").map((t) => t.name), CALLING_TOOL_DECLARATIONS("inquiry").map((t) => t.name));
});

Deno.test("spoken style: default text unchanged, sales variant differs", () => {
  const plain = spokenStyleBlock("si-LK", "Sinhala");
  assertEquals(plain, spokenStyleBlock("si-LK", "Sinhala", {}));
  assert(plain.includes("Answer only what was asked"));
  const sales = spokenStyleBlock("si-LK", "Sinhala", { sales: true });
  assert(sales.includes("then link it to what they need"));
  assert(!sales.includes("Answer only what was asked"));
});

Deno.test("sales readiness weights add up to 100", () => {
  const k: KnowledgeSnapshot = {
    blueprint: { business: { name: "A", description: "B" }, sales: { who_buys: "x", why_they_buy: "y", next_step: "demo", hesitations: "z" } },
    catalog: [{ ref: "s1", kind: "service", name: "c", price_minor: 100, price_from: false, currency: "LKR", duration_minutes: null, description: null, locked: false }],
    faqs: [], availabilityDays: 0, handoffPhone: "+94770000000", lockedFields: [],
  };
  assertEquals(readiness("sales", k), { score: 100, missing: [] });
  assertEquals(readiness("sales", { ...k, blueprint: { business: k.blueprint.business } }).score, 55);
});

Deno.test("no uploaded file: prompts use the drafted playbook exactly as before", () => {
  for (const bp of [{ sales_playbook: draft }, { sales_playbook: draft, sales_playbook_file: null }, { sales_playbook: draft, sales_playbook_file: { filename: "a.md", content: "  " } }]) {
    assertEquals(salesPlaybookPrompt(bp, 3500), renderPlaybookBlock(draft, 3500));
    assertEquals(salesNextStep(bp), nextStepLabel(draft));
  }
  assertEquals(salesPlaybookPrompt({}, 3500), "");
});

Deno.test("uploaded file: used word for word, instead of the drafted playbook, and never shortened", () => {
  const content = `# My playbook\r\n\n\n\n## Step 1\n- Say **hello** {{name}} $& $1\n\n| a | b |\n\u0d9a\u0dd2\u0dba\u0db1\u0dca\u0db1\n${"x".repeat(20_000)}\n  end  \n`;
  const bp = { sales_playbook: draft, sales_playbook_file: { filename: "p.md", content, uploaded_at: "2026-12-12T00:00:00Z" } };
  const out = salesPlaybookPrompt(bp, 3500);
  assert(out.includes(content));
  assert(!out.includes("small classes of 15 students"));
  assert(!salesNextStep(bp).includes("Register on WhatsApp"));
  assertEquals(playbookFile(bp)?.content, content);
});

Deno.test("playbook file checks", () => {
  assertEquals(playbookFileProblem("Sales.MD", "# Hi"), null);
  assertEquals(playbookFileProblem("a.markdown", "\u0d9a \u{1F600}"), null);
  assertEquals(playbookFileProblem("a.md", "x".repeat(PLAYBOOK_FILE_MAX)), null);
  for (const [f, c] of [["a.pdf", "x"], ["a.md", " \n "], ["a.md", "x".repeat(PLAYBOOK_FILE_MAX + 1)], ["a.md", "bad \uFFFD"], ["a.md", "nul \u0000"]] as const) assert(playbookFileProblem(f, c));
});
