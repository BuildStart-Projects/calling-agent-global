import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** A notification in the dashboard. */
export async function notify(db: SupabaseClient, workspaceId: string, type: string, title: string, body: string, link?: string) {
  await db.from("notifications").insert({ workspace_id: workspaceId, type, title, body: body.slice(0, 500), link: link ?? null });
}
