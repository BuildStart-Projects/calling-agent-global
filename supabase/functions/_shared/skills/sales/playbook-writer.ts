// Drafts a Sales agent's playbook with AI from the owner's information (one call per draft).
import { saveField } from "../../agent-changes.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { aiGenerate, parseJsonObject, MODELS, type Usage } from "../../llm.ts";
import { render, template } from "../../templating.ts";
import { knowledgeBlocks, type CompileContext } from "../../compiler.ts";
import { Provenance } from "../../provenance.ts";
import { NEXT_STEP_ACTIONS, cleanPlaybook, playbookFile, type SalesNotes, type SalesPlaybook } from "./playbook.ts";

const NO_USAGE: Usage = { input_tokens: 0, output_tokens: 0, estimated: false };

/** Everything the owner told us, as plain text: the writer's only source of facts. */
export async function playbookSource(db: SupabaseClient, c: CompileContext): Promise<string> {
  const k = knowledgeBlocks(c, "calling", 24_000);
  const notes = (c.blueprint.sales ?? {}) as SalesNotes;
  const { data: docs } = await db.from("documents").select("filename,digest_summary").eq("agent_id", c.agent.id).eq("status", "ready").limit(5);
  const parts = [
    k.business_info_block,
    k.catalog_block && `Products and services:\n${k.catalog_block}`,
    k.faq_block && `Common questions:\n${k.faq_block}`,
    k.policies_block && `Policies:\n${k.policies_block}`,
    k.payment_block && `Payment:\n${k.payment_block}`,
    [notes.who_buys && `Who usually buys: ${notes.who_buys}`, notes.why_they_buy && `Why they buy / problems it solves: ${notes.why_they_buy}`,
      notes.hesitations && `What people hesitate about: ${notes.hesitations}`, notes.proof && `Proof / results: ${notes.proof}`,
      notes.next_step && `Next step when ready: ${notes.next_step}${notes.next_step_how ? ` — ${notes.next_step_how}` : ""}`]
      .filter(Boolean).join("\n"),
    ...(docs ?? []).filter((d) => d.digest_summary).map((d) => `Document ${d.filename}:\n${String(d.digest_summary).slice(0, 3000)}`),
  ].filter(Boolean);
  return parts.join("\n\n").slice(0, 30_000);
}

export async function generateSalesPlaybook(db: SupabaseClient, c: CompileContext): Promise<{ playbook: SalesPlaybook | null; usage: Usage; dropped: string[] }> {
  const source = await playbookSource(db, c);
  const t = await template(db, "generate.sales_playbook");
  if (!t.body) return { playbook: null, usage: NO_USAGE, dropped: [] };
  const prompt = render(t.body, {
    business_name: c.blueprint.business?.name || "this business",
    next_step_actions: NEXT_STEP_ACTIONS.join("|"),
    source_block: source,
  });
  const res = await aiGenerate({ model: MODELS.writer, messages: [{ role: "user", content: prompt }], maxTokens: 4000, temperature: 0.4, timeoutMs: 90_000 });
  const raw = parseJsonObject(res.text);
  const prov = new Provenance(source);
  const { playbook, dropped } = cleanPlaybook(raw, (n) => prov.hasNumber(n));
  if (playbook) playbook.meta = { status: "draft", source: "ai", generated_at: new Date().toISOString() };
  return { playbook, usage: res.usage, dropped };
}

/** Saves an AI draft (not locked, so it may be drafted again). */
export async function savePlaybook(db: SupabaseClient, agentId: string, playbook: SalesPlaybook) {
  await saveField(db, agentId, "sales_playbook", playbook, { source: "ai", by: "orchestrator", summary: "Drafted the sales playbook", skill: "sales" });
}

/** Sales agents only: drafts the playbook once when it is missing (after setup, at most one try an hour). Never throws. */
export async function ensureSalesPlaybook(db: SupabaseClient, c: CompileContext): Promise<{ usage: Usage; updated: boolean }> {
  if (!c.skills.main.skill.playbook || c.agent.status === "draft" || c.blueprint.sales_playbook || playbookFile(c.blueprint)) return { usage: NO_USAGE, updated: false };
  // Nothing to build from yet: wait until the owner has described the business or added offerings.
  if (!c.catalog.length && !c.blueprint.sales?.who_buys && !c.blueprint.business?.description) return { usage: NO_USAGE, updated: false };
  const { data: bp } = await db.from("agent_blueprints").select("field_meta").eq("agent_id", c.agent.id).single();
  const meta = (bp?.field_meta ?? {}) as Record<string, { updated_at?: string }>;
  const last = Date.parse(meta.sales_playbook_attempt?.updated_at ?? "");
  if (Number.isFinite(last) && Date.now() - last < 3_600_000) return { usage: NO_USAGE, updated: false };
  await db.rpc("set_agent_fields", { p_agent: c.agent.id, p_fields: [{ path: "sales_playbook_attempt", value: null, meta: { updated_at: new Date().toISOString() } }] });
  try {
    const { playbook, usage } = await generateSalesPlaybook(db, c);
    if (playbook) await savePlaybook(db, c.agent.id, playbook);
    return { usage, updated: Boolean(playbook) };
  } catch (e) {
    console.error(JSON.stringify({ where: "ensureSalesPlaybook", agent: c.agent.id, error: String(e) }));
    return { usage: NO_USAGE, updated: false };
  }
}
