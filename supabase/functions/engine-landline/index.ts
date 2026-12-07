// Landline configs for the Go engine (reports/LOCAL_INTEGRATION.md §7.3–7.4). Engine → Supabase only,
// signed with ENGINE_WEBHOOK_SECRET (same HMAC as engine-webhook / engine-tools). The engine keeps the result in memory only.
// A line is returned only if its workspace is local, feature_flags.landline is on, the active cycle includes landline,
// and the line is enabled. `accepting` = calls may be answered/placed now (cycle active, minutes left, agent live + calling on);
// when false the engine keeps the line registered but lets inbound calls ring unanswered (D18) and refuses outbound,
// and `blocked_reason` says why (logged on the missed call).
//
// Request body (signed): { line_status?: [{id, status, last_error?, last_registered_at?, last_tested_at?}], include_line?: uuid }
//   line_status   the engine's view of each line; written to landline_lines (status columns only)
//   include_line  superadmin line test: return that line even when it isn't handed out (marked test_only; never put in the pool)
import { serveHandler, HttpError, json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { verifyEngine } from "../_shared/hmac.ts";
import { decryptSecret } from "../_shared/landline-crypto.ts";
import { localState } from "../_shared/entitlements.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Status = { id?: string; status?: string; last_error?: string; last_registered_at?: string; last_tested_at?: string };

serveHandler("engine-landline", async (req) => {
  const raw = await req.text();
  if (!(await verifyEngine(Deno.env.get("ENGINE_WEBHOOK_SECRET") ?? "", req.headers.get("x-engine-signature"), raw))) {
    throw new HttpError(401, "bad_signature", "Invalid signature.");
  }
  let body: { line_status?: Status[]; include_line?: string } = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, "invalid", "Bad JSON."); }
  const db = serviceClient();
  const [{ data: flags }, { data: settings }] = await Promise.all([
    db.from("platform_settings").select("value").eq("key", "feature_flags").maybeSingle(),
    db.from("platform_settings").select("value").eq("key", "landline").maybeSingle(),
  ]);
  const enabled = Boolean((flags?.value as Record<string, unknown> | null)?.landline);
  const noStore = { "Cache-Control": "no-store", Pragma: "no-cache" };

  await writeStatuses(db, Array.isArray(body.line_status) ? body.line_status : []);
  const include = typeof body.include_line === "string" && UUID.test(body.include_line) ? body.include_line : null;
  if (!enabled && !include) return json(req, { enabled: false, settings: null, lines: [] }, 200, noStore);

  let q = db.from("landline_lines")
    .select("id,workspace_id,agent_id,extension,password_enc,caller_id,max_calls,inbound_enabled,outbound_enabled,enabled,workspace:workspaces!inner(market,status)")
    .eq("enabled", true).eq("workspace.market", "local");
  if (!enabled) q = q.eq("id", include!);
  const { data: rows } = await q;

  const lines = [];
  for (const r of rows ?? []) {
    const ws = r.workspace as unknown as { market: string; status: string };
    const s = await localState(db, r.workspace_id);
    const handedOut = enabled && (s.landline || !s.active); // a package without landline is never handed out
    if (!handedOut && r.id !== include) continue;
    let agentOk = false;
    if (r.agent_id) {
      const { data: a } = await db.from("agents").select("status,calling_enabled").eq("id", r.agent_id).maybeSingle();
      agentOk = a?.status === "live" && Boolean(a?.calling_enabled);
    }
    let password: string;
    try { password = await decryptSecret(r.password_enc); } catch { console.error(JSON.stringify({ where: "engine-landline", line: r.id, error: "decrypt_failed" })); continue; }
    const blocked = ws.status !== "active" ? "account_suspended" : !s.active ? "cycle_ended" : s.calling_blocked ? "quota_blocked"
      : !r.agent_id ? "no_agent" : !agentOk ? "agent_offline" : "";
    lines.push({
      id: r.id, workspace_id: r.workspace_id, agent_id: r.agent_id, extension: r.extension, auth_username: r.extension, password,
      caller_id: r.caller_id, max_calls: r.max_calls, inbound_enabled: r.inbound_enabled, outbound_enabled: r.outbound_enabled,
      accepting: handedOut && blocked === "", blocked_reason: blocked,
      max_call_seconds: Math.max(0, Number(s.call_seconds_remaining ?? 0)),
      test_only: !handedOut,
    });
  }
  return json(req, { enabled, settings: settings?.value ?? null, lines }, 200, noStore);
});

/** Stores the engine's view of each line (status columns only). Lines the engine no longer runs drop to "unregistered". */
async function writeStatuses(db: ReturnType<typeof serviceClient>, list: Status[]) {
  const seen: string[] = [];
  for (const st of list.slice(0, 500)) {
    if (!st.id || !UUID.test(st.id) || !["registered", "unregistered", "error"].includes(String(st.status))) continue;
    seen.push(st.id);
    const patch: Record<string, unknown> = { status: st.status, last_error: st.last_error ? String(st.last_error).slice(0, 300) : null };
    for (const k of ["last_registered_at", "last_tested_at"] as const) if (st[k] && !isNaN(+new Date(st[k]!))) patch[k] = new Date(st[k]!).toISOString();
    await db.from("landline_lines").update(patch).eq("id", st.id);
  }
  let stale = db.from("landline_lines").update({ status: "unregistered" }).eq("status", "registered");
  if (seen.length) stale = stale.not("id", "in", `(${seen.join(",")})`);
  await stale;
}
