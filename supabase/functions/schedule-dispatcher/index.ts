// Runs every minute (pg_cron bs-schedule-dispatcher): places the scheduled calls that are due.
import { HttpError, json, log, serveHandler } from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { isServiceOrCron } from "../_shared/cron.ts";
import { runDue } from "../_shared/call-schedules.ts";

serveHandler("schedule-dispatcher", async (req, { requestId }) => {
  if (!isServiceOrCron(req)) throw new HttpError(401, "unauthorized", "Service only.");
  const stats = await runDue(serviceClient());
  if (stats.due) log("schedule-dispatcher", requestId, stats);
  return json(req, stats);
});
