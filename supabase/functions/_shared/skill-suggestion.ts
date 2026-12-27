// "Describe your business": the AI picks a main skill and helpers. Its answer is only used when the combination is allowed.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";
import { aiGenerate, parseJsonObject, MODELS } from "./llm.ts";
import { template, render } from "./templating.ts";
import { checkCombination } from "./agent-skills.ts";
import { SKILLS } from "./skills/registry.ts";

export type SkillSuggestion = { main: string; helpers: string[]; reason: string };

/** Keeps only a combination that exists; null when the answer can't be used. */
export function cleanSuggestion(j: Record<string, unknown> | null): SkillSuggestion | null {
  const main = String(j?.main ?? ""), helpers = [...new Set((Array.isArray(j?.helpers) ? j!.helpers : []).map(String))].filter((h) => h !== main);
  try { checkCombination(main, []); } catch { return null; }
  const allowed = helpers.filter((h) => { try { checkCombination(main, [h]); return true; } catch { return false; } });
  return { main, helpers: allowed, reason: String(j?.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 240) };
}

export async function suggestSkills(db: SupabaseClient, text: string): Promise<SkillSuggestion> {
  const t = await template(db, "generate.skill_suggestion");
  const skills = SKILLS.map((s) => `- ${s.key}: ${s.name}. ${s.description}${s.roles.includes("main") ? ` As the main skill it can have: ${s.helpersAllowed.join(", ") || "no helpers"}.` : ""}`).join("\n");
  const res = await aiGenerate({ model: MODELS.writer, messages: [{ role: "system", content: render(t.body, { skills }) }, { role: "user", content: text }], maxTokens: 400, temperature: 0, timeoutMs: 15_000 });
  const s = cleanSuggestion(parseJsonObject(res.text));
  if (!s) throw new HttpError(502, "no_suggestion", "Please choose the skills yourself this time.");
  return s;
}
