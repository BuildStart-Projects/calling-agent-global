// What the six made-up agents get must stay exactly as saved in golden/. If a change is intended, run golden.ts and
// read the diff before committing it.
import { assertEquals } from "jsr:@std/assert@1";
import { buildAll } from "../../../tools/prompt-check/build.ts";
import { agentTables, SIX } from "./agents.ts";

for (const [line, market] of SIX) {
  Deno.test(`exact copy: ${line}, ${market}`, async () => {
    const saved = JSON.parse(await Deno.readTextFile(new URL(`./golden/${line}-${market}.json`, import.meta.url)));
    const [now] = await buildAll(agentTables(line, market) as any);
    assertEquals(JSON.parse(JSON.stringify(now)), saved);
  });
}
