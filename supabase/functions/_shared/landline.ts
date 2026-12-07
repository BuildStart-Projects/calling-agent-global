// Landline helpers shared by campaigns, admin and the local-usage flows (reports/LOCAL_INTEGRATION.md §7.4–7.5).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { engine } from "./engine.ts";
import { localState } from "./entitlements.ts";

export type LandlineLine = { id: string; agent_id: string | null; caller_id: string; max_calls: number; enabled: boolean; status: string; outbound_enabled: boolean };

/** The workspace's line when landline may be used: flag on, local market, the active package includes landline, line enabled. */
export async function landlineFor(db: SupabaseClient, workspaceId: string): Promise<{ line: LandlineLine | null; reason?: string }> {
  const { data: flags } = await db.from("platform_settings").select("value").eq("key", "feature_flags").maybeSingle();
  if (!(flags?.value as Record<string, unknown> | null)?.landline) return { line: null, reason: "landline_disabled" };
  const { data: ws } = await db.from("workspaces").select("market").eq("id", workspaceId).maybeSingle();
  if (ws?.market !== "local") return { line: null, reason: "not_local" };
  const s = await localState(db, workspaceId);
  if (!s.landline) return { line: null, reason: "no_landline_in_package" };
  const { data: line } = await db.from("landline_lines").select("id,agent_id,caller_id,max_calls,enabled,status,outbound_enabled").eq("workspace_id", workspaceId).maybeSingle();
  if (!line || !line.enabled) return { line: null, reason: "no_line" };
  return { line: line as LandlineLine };
}

/** True when this agent answers the workspace's landline and the account may use landline now (it can go live without WhatsApp). */
export async function isLandlineAgent(db: SupabaseClient, workspaceId: string, agentId: string): Promise<boolean> {
  const { line } = await landlineFor(db, workspaceId);
  return Boolean(line && line.agent_id === agentId);
}

/** Best effort: tells the engine to refetch landline configs (minutes, cycle or agent changed). No-op without a line. */
export async function reloadLandline(db: SupabaseClient, workspaceId?: string): Promise<void> {
  try {
    if (workspaceId) {
      const { count } = await db.from("landline_lines").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
      if (!count) return;
    }
    await engine.landlineReload();
  } catch (e) {
    console.log(JSON.stringify({ where: "landline.reload", error: String(e).slice(0, 200) })); // engine without landline: 404, fine
  }
}

/** Sri Lankan E.164 (the only numbers landline can dial, D21). */
export const isSriLankan = (e164: string) => /^\+94\d{9}$/.test(e164);
