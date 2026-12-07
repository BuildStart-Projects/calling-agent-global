// Local packages cron (reports/LOCAL_INTEGRATION.md §5.3, §6.4). Service/cron only.
//   default:            every minute: end cycles on their renewal day, pause those accounts, send renewal reminders
//   {action:"retention"} nightly: delete local chat messages (and media) older than the package's retention (D15)
import { isServiceOrCron } from "../_shared/cron.ts";
import { serveHandler, HttpError, json, log, readJson } from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { localState } from "../_shared/entitlements.ts";
import { pauseForCycleEnd, remindRenewal } from "../_shared/local-usage.ts";

type Body = { action?: "retention" };

serveHandler("local-cycles", async (req, { requestId }) => {
  if (!isServiceOrCron(req)) throw new HttpError(401, "unauthorized", "Service only.");
  const body = (await readJson<Body>(req).catch(() => ({}))) as Body;
  const db = serviceClient();

  if (body.action === "retention") {
    let deleted = 0, files = 0;
    const deadline = Date.now() + 40_000;
    while (Date.now() < deadline) {
      const { data, error } = await db.rpc("local_purge_old_messages", { p_limit: 2000 });
      if (error) throw error;
      const r = data as { deleted: number; media_paths: string[] };
      if (r.media_paths?.length) {
        const { error: rmErr } = await db.storage.from("inbound-media").remove(r.media_paths);
        if (rmErr) log("local-cycles", requestId, { media_remove_error: rmErr.message });
        else files += r.media_paths.length;
      }
      deleted += r.deleted ?? 0;
      if (!r.deleted) break;
    }
    log("local-cycles", requestId, { retention_deleted: deleted, files_removed: files });
    return json(req, { deleted, files_removed: files });
  }

  // 1. End cycles whose renewal day has come.
  const { data: ended, error } = await db.rpc("local_roll_cycles");
  if (error) throw error;

  // 2. Safety net: any local account without an active cycle but with live agents gets paused (covers missed runs).
  const { data: locals } = await db.from("workspaces").select("id").eq("market", "local").eq("status", "active");
  const toPause = new Set<string>((ended as string[] | null) ?? []);
  let reminded = 0;
  for (const w of locals ?? []) {
    const s = await localState(db, w.id);
    if (!s.active) {
      const { count } = await db.from("agents").select("id", { count: "exact", head: true }).eq("workspace_id", w.id).eq("status", "live");
      if (count) toPause.add(w.id);
    } else {
      await remindRenewal(db, w.id, s);
      reminded++;
    }
  }
  for (const ws of toPause) await pauseForCycleEnd(db, ws);
  log("local-cycles", requestId, { ended: (ended as string[] | null)?.length ?? 0, paused: toPause.size, checked: locals?.length ?? 0, reminded });
  return json(req, { ended: (ended as string[] | null)?.length ?? 0, paused: toPause.size });
});
