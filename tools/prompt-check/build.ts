// Builds exactly what each agent gets, from saved data, without a database or network: the calling prompt and engine
// config (local voice included) and the chat prompt with its tools.
import { compileCalling, compileMessaging, engineConfig, loadCompileContext, promptCtx } from "../../supabase/functions/_shared/compiler.ts";
import { applyElevenLabs, isElevenLabsVoice } from "../../supabase/functions/_shared/elevenlabs.ts";
import { chatTools } from "../../supabase/functions/_shared/skills/core-tools.ts";
import { fakeDb, type Tables } from "../../supabase/tests/support/fake-db.ts";
import newTexts from "../../supabase/tests/prompts/templates.json" with { type: "json" };

export type Built = { agent: string; market: string; type: string; calling: string; engine: Record<string, unknown>; messaging: string; chat_tools: unknown };

export async function buildAll(data: Tables & { local_state?: any }): Promise<Built[]> {
  Deno.env.set("ELEVENLABS_API_KEY", "offline"); // only its presence matters here; the network is off
  const copy = structuredClone(data) as any;
  const state = copy.local_state ?? {};
  delete copy.local_state;
  // Data saved before the skills migration: each agent's type (a column that is gone now) becomes its main skill, as the migration does.
  copy.agent_skills ??= copy.agents.map((a: any) => ({ agent_id: a.id, workspace_id: a.workspace_id, skill_key: a.type, role: "main", enabled: true, settings: {} }));
  const type = new Map((copy.agents ?? []).map((a: any) => [a.id, a.type]));
  for (const i of copy.catalog_items ?? []) { i.bookable ??= type.get(i.agent_id) === "booking"; i.orderable ??= type.get(i.agent_id) === "order"; }
  const saved = new Set((copy.prompt_templates ?? []).filter((t: any) => t.active !== false).map((t: any) => t.key));
  copy.prompt_templates = [...(copy.prompt_templates ?? []), ...newTexts.filter((t) => /^(skill|core)\./.test(t.key) && !saved.has(t.key))];
  const db = fakeDb(copy, { local_state: (a) => state[a.ws] ?? null });
  const out: Built[] = [];
  for (const a of data.agents ?? []) {
    const c = await loadCompileContext(db, a.id);
    const calling = (await compileCalling(db, c)).prompt;
    const engine = engineConfig(c, calling);
    if (c.workspace.market === "local") await applyElevenLabs(db, c, calling, engine);
    else if (isElevenLabsVoice(engine.voice_model)) engine.voice_model = "Aoede";
    out.push({ agent: a.id, market: c.workspace.market, type: c.skills.main.skill.key, calling, engine: engine as any, messaging: (await compileMessaging(db, c)).prompt, chat_tools: chatTools(c.skills, promptCtx(c)) });
  }
  return out;
}
