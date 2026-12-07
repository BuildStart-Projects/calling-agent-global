// Landline configs for the Go engine (reports/LOCAL_INTEGRATION.md §7.3–7.4). Engine → Supabase only,
// signed with ENGINE_WEBHOOK_SECRET (same HMAC as engine-webhook / engine-tools). The engine keeps the result in memory only.
// A line is returned only if its workspace is local, feature_flags.landline is on, the active cycle includes landline,
// and the line is enabled. `accepting` = calls may be answered/placed now (cycle active, minutes left, agent live + calling on);
// when false the engine keeps the line registered but lets inbound calls ring unanswered (D18) and refuses outbound.
import { serveHandler, HttpError, json } from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { verifyEngine } from "../_shared/hmac.ts";
import { decryptSecret } from "../_shared/landline-crypto.ts";
import { localState } from "../_shared/entitlements.ts";

serveHandler("engine-landline", async (req) => {
  const raw = await req.text();
  if (!(await verifyEngine(Deno.env.get("ENGINE_WEBHOOK_SECRET") ?? "", req.headers.get("x-engine-signature"), raw))) {
    throw new HttpError(401, "bad_signature", "Invalid signature.");
  }
  const db = serviceClient();
  const [{ data: flags }, { data: settings }] = await Promise.all([
    db.from("platform_settings").select("value").eq("key", "feature_flags").maybeSingle(),
    db.from("platform_settings").select("value").eq("key", "landline").maybeSingle(),
  ]);
  const noStore = { "Cache-Control": "no-store", Pragma: "no-cache" };
  if (!(flags?.value as Record<string, unknown> | null)?.landline) return json(req, { enabled: false, settings: null, lines: [] }, 200, noStore);

  const { data: rows } = await db.from("landline_lines")
    .select("id,workspace_id,agent_id,extension,password_enc,caller_id,max_calls,inbound_enabled,outbound_enabled,enabled,workspace:workspaces!inner(market,status)")
    .eq("enabled", true).eq("workspace.market", "local");

  const lines = [];
  for (const r of rows ?? []) {
    const ws = r.workspace as unknown as { market: string; status: string };
    const s = await localState(db, r.workspace_id);
    if (!s.landline && s.active) continue;                       // package without landline: never handed out
    let agentOk = false;
    if (r.agent_id) {
      const { data: a } = await db.from("agents").select("status,calling_enabled").eq("id", r.agent_id).maybeSingle();
      agentOk = a?.status === "live" && Boolean(a?.calling_enabled);
    }
    let password: string;
    try { password = await decryptSecret(r.password_enc); } catch { console.error(JSON.stringify({ where: "engine-landline", line: r.id, error: "decrypt_failed" })); continue; }
    lines.push({
      id: r.id, workspace_id: r.workspace_id, agent_id: r.agent_id, extension: r.extension, auth_username: r.extension, password,
      caller_id: r.caller_id, max_calls: r.max_calls, inbound_enabled: r.inbound_enabled, outbound_enabled: r.outbound_enabled,
      accepting: ws.status === "active" && Boolean(s.active) && !s.calling_blocked && agentOk,
      max_call_seconds: Math.max(0, Number(s.call_seconds_remaining ?? 0)),
    });
  }
  return json(req, { enabled: true, settings: settings?.value ?? null, lines }, 200, noStore);
});
