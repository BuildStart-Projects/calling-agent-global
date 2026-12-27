// Writes the expected result of the six made-up agents. Run it only when a change to what agents get is intended:
//   deno run -A --deny-net --config supabase/functions/deno.json supabase/tests/prompts/golden.ts
import { buildAll } from "../../../tools/prompt-check/build.ts";
import { agentTables, SIX } from "./agents.ts";
for (const [line, market] of SIX) {
  const [b] = await buildAll(agentTables(line, market) as any);
  await Deno.writeTextFile(new URL(`./golden/${line}-${market}.json`, import.meta.url), JSON.stringify(b, null, 1) + "\n");
}
console.log("Saved 6 expected results.");
