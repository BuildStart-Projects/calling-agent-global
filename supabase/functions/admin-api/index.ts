// Superadmin writes. Platform admin + MFA (aal2) required; every change is written to admin_audit_log with before/after.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, readJson } from "../_shared/http.ts";
import { requirePlatformAdmin } from "../_shared/supabase.ts";
import { compileAgent } from "../_shared/compile-agent.ts";
import { stripe } from "../_shared/stripe.ts";
import { syncCreditPause } from "../_shared/credit-pause.ts";
import { encryptSecret } from "../_shared/landline-crypto.ts";
import { removeLine } from "../_shared/landline.ts";
import { localState } from "../_shared/entitlements.ts";
import { resumeLocal } from "../_shared/local-usage.ts";

const money = z.number().int().min(0).max(10_000_000);
const Feature = z.object({ label: z.string().min(1).max(120), included: z.boolean().default(true), highlight: z.boolean().optional() });
const Plan = z.object({
  id: z.string().uuid().optional(), key: z.string().regex(/^[a-z0-9_]{2,30}$/), name: z.string().min(1).max(40), tagline: z.string().max(140).nullable().optional(),
  price_minor: money, currency: z.string().length(3).default("USD"), monthly_credits: z.number().min(0).max(1_000_000),
  limits: z.record(z.number().int().min(0).max(1_000_000)), features: z.array(Feature).max(20), badge: z.string().max(30).nullable().optional(),
  cta_label: z.string().max(40).nullable().optional(), active: z.boolean(), sort: z.number().int().min(0).max(100),
  market: z.enum(["global", "local"]).default("global"),
});
const Pack = z.object({
  id: z.string().uuid().optional(), name: z.string().min(1).max(40), credits: z.number().positive().max(1_000_000), price_minor: money.refine((v) => v > 0),
  currency: z.string().length(3).default("USD"), validity_days: z.number().int().min(1).max(1825), badge: z.string().max(30).nullable().optional(), active: z.boolean(), sort: z.number().int().min(0).max(100),
});
const SETTINGS = ["feature_flags", "campaign_safety", "models", "support", "orchestrator", "landline", "elevenlabs"] as const;

// ── Local market (reports/LOCAL_INTEGRATION.md §9) ──
const Payment = z.object({
  amount_minor: z.number().int().min(0).max(1_000_000_000), currency: z.string().length(3).default("LKR"),
  method: z.enum(["cash", "bank_transfer", "card", "other"]), reference: z.string().max(120).optional(), note: z.string().max(300).optional(),
}).optional();
const Landline = z.object({
  extension: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/, "Extension can only contain letters, numbers, dot, dash and underscore."),
  password: z.string().min(1).max(200).optional(),          // omitted on edit = keep the saved one
  caller_id: z.string().trim().min(3).max(30),
  max_calls: z.number().int().min(1).max(10),
  enabled: z.boolean().default(true),
});
const Password = z.string().min(10, "Use at least 10 characters.").max(72);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create_local_account"), email: z.string().email().max(200), password: Password, full_name: z.string().trim().min(2).max(80),
    business_name: z.string().trim().min(2).max(80), package_id: z.string().uuid(), payment: Payment, landline: Landline.optional() }),
  z.object({ action: z.literal("renew_cycle"), workspace_id: z.string().uuid(), package_id: z.string().uuid().optional(), payment: Payment }),
  z.object({ action: z.literal("add_allowance"), workspace_id: z.string().uuid(), kind: z.enum(["minutes", "contacts"]), amount: z.number().int().refine((v) => v !== 0 && Math.abs(v) <= 100_000),
    note: z.string().trim().min(3).max(300), payment: Payment }),
  z.object({ action: z.literal("edit_cycle_limits"), workspace_id: z.string().uuid(), call_minutes: z.number().int().min(0).max(1_000_000).optional(),
    wa_contacts: z.number().int().min(0).max(1_000_000).optional(), note: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal("set_market"), workspace_id: z.string().uuid(), market: z.enum(["global", "local"]), package_id: z.string().uuid().optional(),
    confirm_name: z.string(), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal("reset_password"), workspace_id: z.string().uuid(), password: Password }),
  z.object({ action: z.literal("set_landline"), workspace_id: z.string().uuid(), landline: Landline }),
  z.object({ action: z.literal("set_landline_agent"), workspace_id: z.string().uuid(), agent_id: z.string().uuid() }),
  z.object({ action: z.literal("test_landline_line"), workspace_id: z.string().uuid() }),
  z.object({ action: z.literal("remove_landline"), workspace_id: z.string().uuid() }),
  z.object({ action: z.literal("local_account"), workspace_id: z.string().uuid() }),
  z.object({ action: z.literal("adjust_credits"), workspace_id: z.string().uuid(), amount: z.number().refine((v) => v !== 0 && Math.abs(v) <= 100_000), note: z.string().min(3).max(300), expires_days: z.number().int().min(1).max(1825).nullable().optional() }),
  z.object({ action: z.literal("set_workspace_status"), workspace_id: z.string().uuid(), status: z.enum(["active", "suspended"]), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("set_plan"), workspace_id: z.string().uuid(), plan_id: z.string().uuid(), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("upsert_plan"), plan: Plan }),
  z.object({ action: z.literal("upsert_pack"), pack: Pack }),
  z.object({ action: z.literal("add_rule"), meter: z.string().regex(/^[a-z0-9_]{2,40}$/), unit: z.enum(["per_1m_input_tokens", "per_1m_output_tokens", "per_minute", "per_unit"]), credits: z.number().min(0).max(100_000), rounding: z.enum(["exact", "ceil_second", "ceil_minute"]).default("exact"), effective_from: z.string().datetime().optional() }),
  z.object({ action: z.literal("set_cost"), meter: z.string().regex(/^[a-z0-9_:]{2,50}$/), unit: z.enum(["per_1m_input_tokens", "per_1m_output_tokens", "per_minute", "per_unit"]), cost_per_unit_usd: z.number().min(0).max(1000) }),
  z.object({ action: z.literal("set_setting"), key: z.enum(SETTINGS), value: z.record(z.unknown()) }),
  z.object({ action: z.literal("save_template"), key: z.string().regex(/^[a-z0-9_.]{2,60}$/), body: z.string().min(10).max(40_000), notes: z.string().max(300).optional() }),
  z.object({ action: z.literal("activate_template"), key: z.string(), version: z.number().int().min(1) }),
  z.object({ action: z.literal("set_agent_status"), agent_id: z.string().uuid(), status: z.enum(["paused", "live"]), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("set_campaign_status"), campaign_id: z.string().uuid(), status: z.enum(["paused", "cancelled"]) }),
  // Local voice: per-agent provider (pilot / emergency switch back to Gemini).
  z.object({ action: z.literal("set_agent_voice"), agent_id: z.string().uuid(), provider: z.enum(["elevenlabs", "gemini"]).nullable() }),
]);

serveHandler("admin-api", async (req) => {
  const { user, db } = await requirePlatformAdmin(req);
  const body = Body.parse(await readJson(req));
  const audit = async (action: string, targetType: string, targetId: string | null, before: unknown, after: unknown) => {
    await db.from("admin_audit_log").insert({ admin_id: user.id, action, target_type: targetType, target_id: targetId, before: before ?? null, after: after ?? null, ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null });
  };
  const must = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T; };

  switch (body.action) {
    case "adjust_credits": {
      if ((await db.from("workspaces").select("market").eq("id", body.workspace_id).single()).data?.market === "local") throw new HttpError(409, "local_account", "Local accounts use minutes and contacts. Use Add minutes / Add contacts.");
      const before = must(await db.from("wallet_balance").select("total").eq("workspace_id", body.workspace_id).single()) as { total: number };
      if (body.amount > 0) {
        must(await db.rpc("grant_credits", { ws: body.workspace_id, p_kind: "adjustment", p_amount: body.amount, p_expires_at: body.expires_days ? new Date(Date.now() + body.expires_days * 86_400_000).toISOString() : null, p_reason: "admin_adjust", p_source_ref: `admin:${user.id}`, p_note: body.note }));
      } else {
        must(await db.rpc("admin_debit", { ws: body.workspace_id, p_amount: -body.amount, p_note: body.note }));
      }
      const after = must(await db.from("wallet_balance").select("total").eq("workspace_id", body.workspace_id).single()) as { total: number };
      await audit("credits.adjust", "workspace", body.workspace_id, { balance: before.total }, { balance: after.total, amount: body.amount, note: body.note });
      await syncCreditPause(db, body.workspace_id).catch(() => null);
      return json(req, { balance: after.total });
    }
    case "set_workspace_status": {
      const before = must(await db.from("workspaces").select("status,deletion_scheduled_for").eq("id", body.workspace_id).single()) as { status: string; deletion_scheduled_for: string | null };
      must(await db.from("workspaces").update({ status: body.status, ...(body.status === "active" ? { deletion_requested_at: null, deletion_scheduled_for: null, deletion_reason: null } : {}) }).eq("id", body.workspace_id));
      if (body.status === "active" && before.status === "pending_deletion") {
        // Restore within the grace period: un-cancel the subscription (WhatsApp must be re-linked by the owner).
        const { data: subs } = await db.from("subscriptions").select("id,stripe_subscription_id").eq("workspace_id", body.workspace_id).eq("cancel_at_period_end", true).in("status", ["active", "trialing", "past_due"]);
        for (const s of subs ?? []) if (s.stripe_subscription_id) { await stripe("POST", `/subscriptions/${s.stripe_subscription_id}`, { cancel_at_period_end: false }).catch(() => null); await db.from("subscriptions").update({ cancel_at_period_end: false, pending_plan_id: null }).eq("id", s.id); }
      }
      if (body.status === "suspended") {
        const { data: agents } = await db.from("agents").select("id").eq("workspace_id", body.workspace_id).eq("status", "live");
        for (const a of agents ?? []) { await db.from("agents").update({ status: "paused", pause_reason: "admin" }).eq("id", a.id); await compileAgent(db, a.id, { pushEngine: true }).catch(() => null); }
        await db.from("campaigns").update({ status: "paused", pause_reason: "admin" }).eq("workspace_id", body.workspace_id).in("status", ["running", "scheduled"]);
      }
      await audit("workspace.status", "workspace", body.workspace_id, before, { status: body.status, note: body.note });
      return json(req, { ok: true });
    }
    case "set_plan": {
      if ((await db.from("workspaces").select("market").eq("id", body.workspace_id).single()).data?.market === "local") throw new HttpError(409, "local_account", "Local accounts change package by renewing. Use Renew.");
      if ((await db.from("plans").select("market").eq("id", body.plan_id).single()).data?.market === "local") throw new HttpError(400, "local_package", "That's a local package. Use Switch market to move this account to local.");
      const before = must(await db.from("workspaces").select("plan_id,plan_period_start,plan_period_end").eq("id", body.workspace_id).single());
      const start = new Date(); const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 1);
      must(await db.rpc("start_plan_period", { ws: body.workspace_id, p_plan: body.plan_id, p_start: start.toISOString(), p_end: end.toISOString(), p_source_ref: `admin:${user.id}` }));
      await audit("workspace.plan", "workspace", body.workspace_id, before, { plan_id: body.plan_id, note: body.note });
      return json(req, { ok: true });
    }
    case "upsert_plan": {
      const { id, ...p } = body.plan;
      const before = id ? must(await db.from("plans").select("*").eq("id", id).single()) : null;
      if (before && (before as any).market !== p.market) throw new HttpError(400, "market_locked", "A plan's market can't change.");
      if (p.market === "local") {
        if (!p.key.startsWith("local_")) throw new HttpError(400, "invalid", "Local package keys must start with local_.");
        for (const k of ["call_minutes", "wa_contacts"]) if (!(k in p.limits)) throw new HttpError(400, "invalid", `Local packages need ${k}.`);
        p.monthly_credits = 0; // local packages never grant credits; no Stripe price is created for them
      } else if (p.key.startsWith("local_")) throw new HttpError(400, "invalid", "local_ keys are reserved for local packages.");
      if (before && (before as any).key !== p.key) throw new HttpError(400, "key_locked", "A plan's key can't change.");
      if (before && (before as any).price_minor !== p.price_minor && (before as any).stripe_price_id) {
        // Price change: the Stripe price is immutable; Phase 8 billing sync creates a new price and archives the old one.
        (p as any).stripe_price_id = null; (p as any).archived_price_ids = [...((before as any).archived_price_ids ?? []), (before as any).stripe_price_id];
      }
      const saved = id ? must(await db.from("plans").update(p).eq("id", id).select("*").single()) : must(await db.from("plans").insert(p).select("*").single());
      await audit(id ? "plan.update" : "plan.create", "plan", (saved as any).id, before, saved);
      return json(req, { plan: saved });
    }
    case "upsert_pack": {
      const { id, ...p } = body.pack;
      const before = id ? must(await db.from("topup_packs").select("*").eq("id", id).single()) : null;
      if (before && (before as any).price_minor !== p.price_minor && (before as any).stripe_price_id) (p as any).stripe_price_id = null;
      const saved = id ? must(await db.from("topup_packs").update(p).eq("id", id).select("*").single()) : must(await db.from("topup_packs").insert(p).select("*").single());
      await audit(id ? "pack.update" : "pack.create", "topup_pack", (saved as any).id, before, saved);
      return json(req, { pack: saved });
    }
    case "add_rule": {
      const { data: before } = await db.from("credit_rules").select("*").eq("meter", body.meter).eq("unit", body.unit).lte("effective_from", new Date().toISOString()).order("effective_from", { ascending: false }).limit(1).maybeSingle();
      const saved = must(await db.from("credit_rules").insert({ meter: body.meter, unit: body.unit, credits: body.credits, rounding: body.rounding, effective_from: body.effective_from ?? new Date().toISOString(), created_by: user.id }).select("*").single());
      await audit("credit_rule.add", "credit_rule", (saved as any).id, before, saved);
      return json(req, { rule: saved });
    }
    case "set_cost": {
      const { data: before } = await db.from("provider_costs").select("*").eq("meter", body.meter).maybeSingle();
      const saved = must(await db.from("provider_costs").upsert({ meter: body.meter, unit: body.unit, cost_per_unit_usd: body.cost_per_unit_usd, updated_at: new Date().toISOString() }).select("*").single());
      await audit("provider_cost.set", "provider_cost", body.meter, before, saved);
      return json(req, { cost: saved });
    }
    case "set_setting": {
      const { data: before } = await db.from("platform_settings").select("value").eq("key", body.key).maybeSingle();
      const value = { ...(before?.value ?? {}), ...body.value };
      validateSetting(body.key, value);
      must(await db.from("platform_settings").upsert({ key: body.key, value, updated_by: user.id, updated_at: new Date().toISOString() }));
      await audit("setting.set", "setting", body.key, before?.value, value);
      if (body.key === "elevenlabs") await applyElevenLabsSetting(value);
      return json(req, { value });
    }
    case "save_template": {
      const { data: cur } = await db.from("prompt_templates").select("version,body").eq("key", body.key).order("version", { ascending: false }).limit(1).maybeSingle();
      if (!cur) throw new HttpError(404, "unknown_template", "Unknown template key.");
      if (cur.body === body.body) return json(req, { unchanged: true });
      const version = cur.version + 1;
      must(await db.from("prompt_templates").insert({ key: body.key, version, body: body.body, active: false, notes: body.notes ?? null, created_by: user.id }));
      await activate(body.key, version);
      await audit("template.save", "prompt_template", `${body.key}@${version}`, { version: cur.version }, { version, notes: body.notes });
      return json(req, { version });
    }
    case "activate_template": {
      await activate(body.key, body.version);
      await audit("template.activate", "prompt_template", `${body.key}@${body.version}`, null, { version: body.version });
      return json(req, { ok: true });
    }
    case "set_agent_status": {
      const before = must(await db.from("agents").select("status,pause_reason").eq("id", body.agent_id).single());
      must(await db.from("agents").update(body.status === "paused" ? { status: "paused", pause_reason: "admin" } : { status: "live", pause_reason: null }).eq("id", body.agent_id));
      await compileAgent(db, body.agent_id, { pushEngine: true }).catch(() => null);
      await audit("agent.status", "agent", body.agent_id, before, { status: body.status, note: body.note });
      return json(req, { ok: true });
    }
    case "create_local_account": {
      if (!(await flag("local_market"))) throw new HttpError(403, "feature_off", "Local accounts are switched off (feature_flags.local_market).");
      const pkg = await localPackage(body.package_id);
      const withLandline = Number((pkg.limits as Record<string, number>)?.landline ?? 0) === 1;
      if (withLandline && (!body.landline || !body.landline.password)) throw new HttpError(400, "landline_required", "This package includes landline: enter the extension, SIP password, caller ID and max calls.");
      const email = body.email.toLowerCase();
      // No verification email, no forced password change (D10). app_metadata can only be set server-side.
      const { data: created, error: authErr } = await db.auth.admin.createUser({
        email, password: body.password, email_confirm: true,
        app_metadata: { market: "local", created_by_admin: user.id },
        user_metadata: { full_name: body.full_name, business_name: body.business_name },
      });
      if (authErr || !created?.user) throw new HttpError(409, "create_failed", /already|exists|registered/i.test(authErr?.message ?? "") ? "That email already has an account." : `Couldn't create the account: ${authErr?.message ?? "unknown error"}`);
      const uid = created.user.id;
      try {
        const ws = must(await db.from("workspaces").select("id,market").eq("owner_id", uid).single()) as { id: string; market: string };
        // The sign-up trigger may not have seen app_metadata yet; convert the brand-new workspace to local.
        if (ws.market !== "local") must(await db.rpc("local_convert_new_workspace", { ws: ws.id, p_business_name: body.business_name }));
        must(await db.rpc("local_start_cycle", { ws: ws.id, p_plan: pkg.id, p_payment: body.payment ?? null, p_admin: user.id }));
        if (withLandline && body.landline) {
          const l = body.landline;
          must(await db.from("landline_lines").insert({ workspace_id: ws.id, extension: l.extension, password_enc: await encryptSecret(l.password!),
            caller_id: l.caller_id, max_calls: l.max_calls, enabled: l.enabled }));
          await engineReloadLandline();
        }
        await audit("local.account_create", "workspace", ws.id, null, { email, package: pkg.key, landline: withLandline, payment: body.payment ?? null });
        return json(req, { workspace_id: ws.id, user_id: uid, state: await localState(db, ws.id) });
      } catch (e) {
        // Never leave a half-created account behind: deleting the auth user cascades to the workspace.
        await db.auth.admin.deleteUser(uid).catch(() => null);
        throw e;
      }
    }
    case "renew_cycle": {
      const ws = await localWorkspace(body.workspace_id);
      const pkg = await localPackage(body.package_id ?? ws.plan_id);
      const before = await localState(db, ws.id);
      must(await db.rpc("local_start_cycle", { ws: ws.id, p_plan: pkg.id, p_payment: body.payment ?? null, p_admin: user.id }));
      await resumeLocal(db, ws.id);
      const after = await localState(db, ws.id);
      await audit("local.renew", "workspace", ws.id, before, { ...after, package: pkg.key, payment: body.payment ?? null });
      return json(req, { state: after });
    }
    case "add_allowance": {
      const ws = await localWorkspace(body.workspace_id);
      const before = await localState(db, ws.id);
      must(await db.rpc("local_add_allowance", { ws: ws.id, p_kind: body.kind, p_amount: body.amount, p_note: body.note, p_payment: body.payment ?? null, p_admin: user.id }));
      await resumeLocal(db, ws.id);
      const after = await localState(db, ws.id);
      await audit("local.add_allowance", "workspace", ws.id, before, { kind: body.kind, amount: body.amount, note: body.note, payment: body.payment ?? null, state: after });
      return json(req, { state: after });
    }
    case "edit_cycle_limits": {
      const ws = await localWorkspace(body.workspace_id);
      const cyc = must(await db.from("local_cycles").select("id,limits").eq("workspace_id", ws.id).eq("status", "active").maybeSingle()) as { id: string; limits: Record<string, number> } | null;
      if (!cyc) throw new HttpError(409, "no_active_cycle", "Renew the package first.");
      const limits = { ...cyc.limits, ...(body.call_minutes !== undefined ? { call_minutes: body.call_minutes } : {}), ...(body.wa_contacts !== undefined ? { wa_contacts: body.wa_contacts } : {}) };
      must(await db.from("local_cycles").update({ limits }).eq("id", cyc.id));
      await resumeLocal(db, ws.id);
      await audit("local.cycle_limits", "local_cycle", cyc.id, cyc.limits, { limits, note: body.note });
      return json(req, { state: await localState(db, ws.id) });
    }
    case "set_market": {
      const ws = must(await db.from("workspaces").select("*").eq("id", body.workspace_id).single()) as Record<string, any>;
      if (body.confirm_name.trim() !== ws.name) throw new HttpError(400, "confirm_mismatch", "Type the workspace name exactly to confirm.");
      if (ws.market === body.market) return json(req, { ok: true, unchanged: true });
      if (body.market === "local") {
        if (!(await flag("local_market"))) throw new HttpError(403, "feature_off", "Local accounts are switched off (feature_flags.local_market).");
        const { data: subs } = await db.from("subscriptions").select("id").eq("workspace_id", ws.id).in("status", ["active", "trialing", "past_due"]).limit(1);
        if (subs?.length) throw new HttpError(409, "has_subscription", "Cancel this account's Stripe subscription before moving it to local.");
        const pkg = await localPackage(body.package_id ?? "");
        must(await db.from("workspaces").update({ market: "local" }).eq("id", ws.id));
        // Credits end here (history kept in the ledger).
        const { data: lots } = await db.from("credit_lots").select("id,remaining").eq("workspace_id", ws.id).gt("remaining", 0);
        for (const l of lots ?? []) {
          must(await db.from("credit_lots").update({ remaining: 0, expires_at: new Date().toISOString() }).eq("id", l.id));
          must(await db.from("credit_ledger").insert({ workspace_id: ws.id, lot_id: l.id, delta: -l.remaining, reason: "admin_adjust", balance_after: 0, note: "moved to local market" }));
        }
        must(await db.rpc("local_start_cycle", { ws: ws.id, p_plan: pkg.id, p_payment: null, p_admin: user.id }));
        await db.from("agents").update({ status: "live", pause_reason: null }).eq("workspace_id", ws.id).eq("status", "paused").eq("pause_reason", "no_credits").eq("wa_status", "connected");
        await resumeLocal(db, ws.id);
      } else {
        must(await db.from("local_cycles").update({ status: "ended" }).eq("workspace_id", ws.id).in("status", ["active", "scheduled"]));
        must(await db.from("workspaces").update({ market: "global" }).eq("id", ws.id));
        await db.from("landline_lines").update({ enabled: false }).eq("workspace_id", ws.id);
        const { data: free } = await db.from("plans").select("id").eq("key", "free").single();
        const start = new Date(); const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 1);
        must(await db.rpc("start_plan_period", { ws: ws.id, p_plan: free!.id, p_start: start.toISOString(), p_end: end.toISOString(), p_source_ref: `admin:${user.id}` }));
        await db.from("agents").update({ status: "live", pause_reason: null }).eq("workspace_id", ws.id).eq("status", "paused").eq("pause_reason", "cycle_ended").eq("wa_status", "connected");
        const { data: agents } = await db.from("agents").select("id").eq("workspace_id", ws.id).not("engine_session_id", "is", null);
        for (const a of agents ?? []) await compileAgent(db, a.id, { pushEngine: true }).catch(() => null);
        await engineReloadLandline();
      }
      await audit("workspace.market", "workspace", ws.id, { market: ws.market }, { market: body.market, reason: body.reason, package_id: body.package_id ?? null });
      await db.from("notifications").insert({ workspace_id: ws.id, type: "billing", title: "Your account type changed",
        body: body.market === "local" ? "Your account is now on a BuildStart package. Usage is shown as minutes and contacts." : "Your account now uses credits. See Billing for plans.", link: "/app/billing" });
      return json(req, { ok: true });
    }
    case "reset_password": {
      const ws = await localWorkspace(body.workspace_id);
      const { error } = await db.auth.admin.updateUserById(ws.owner_id, { password: body.password });
      if (error) throw new HttpError(400, "reset_failed", error.message);
      await audit("local.reset_password", "workspace", ws.id, null, { owner_id: ws.owner_id }); // never the password
      return json(req, { ok: true });
    }
    case "set_landline": {
      const ws = await localWorkspace(body.workspace_id);
      const cyc = await localState(db, ws.id);
      const pkgLimits = (must(await db.from("plans").select("limits").eq("id", ws.plan_id).single()) as { limits: Record<string, number> }).limits;
      if (Number(pkgLimits?.landline ?? 0) !== 1) throw new HttpError(409, "no_landline_in_package", "This account's package doesn't include landline.");
      const { data: existing } = await db.from("landline_lines").select("id,extension,caller_id,max_calls,enabled").eq("workspace_id", ws.id).maybeSingle();
      const l = body.landline;
      if (!existing && !l.password) throw new HttpError(400, "password_required", "Enter the SIP password.");
      const row: Record<string, unknown> = { extension: l.extension, caller_id: l.caller_id, max_calls: l.max_calls, enabled: l.enabled, updated_at: new Date().toISOString() };
      if (l.password) row.password_enc = await encryptSecret(l.password);
      if (existing) must(await db.from("landline_lines").update(row).eq("id", existing.id));
      else {
        const { data: first } = await db.from("agents").select("id").eq("workspace_id", ws.id).order("created_at").limit(1).maybeSingle();
        must(await db.from("landline_lines").insert({ ...row, workspace_id: ws.id, agent_id: first?.id ?? null }));
      }
      await engineReloadLandline();
      await audit("landline.set", "workspace", ws.id, existing ?? null, { extension: l.extension, caller_id: l.caller_id, max_calls: l.max_calls, enabled: l.enabled, password_changed: Boolean(l.password), cycle_active: cyc.active });
      return json(req, { ok: true });
    }
    case "set_landline_agent": {
      const ws = await localWorkspace(body.workspace_id);
      const ag = must(await db.from("agents").select("id,workspace_id").eq("id", body.agent_id).single()) as { workspace_id: string };
      if (ag.workspace_id !== ws.id) throw new HttpError(400, "invalid", "That agent belongs to another account.");
      must(await db.from("landline_lines").update({ agent_id: body.agent_id, updated_at: new Date().toISOString() }).eq("workspace_id", ws.id));
      await compileAgent(db, body.agent_id, { pushEngine: true }).catch(() => null); // the engine needs its config even without WhatsApp
      await engineReloadLandline();
      await audit("landline.agent", "workspace", ws.id, null, { agent_id: body.agent_id });
      return json(req, { ok: true });
    }
    case "remove_landline": {
      const ws = await localWorkspace(body.workspace_id);
      const removed = await removeLine(db, ws.id);
      if (!removed) throw new HttpError(404, "no_line", "This account has no landline.");
      await engineReloadLandline(); // the engine signs the extension off
      await audit("landline.remove", "workspace", ws.id, removed, null);
      return json(req, { ok: true });
    }
    case "test_landline_line": {
      // §7.3: the engine registers the line once and un-registers (or reports the live registration if the line is running).
      const ws = await localWorkspace(body.workspace_id);
      const line = must(await db.from("landline_lines").select("id").eq("workspace_id", ws.id).single()) as { id: string };
      const { engine } = await import("../_shared/engine.ts");
      let r: { ok: boolean; status: string; error?: string; in_pool?: boolean; elapsed_ms?: number };
      try { r = await engine.testLandlineLine(line.id); }
      catch (e) {
        const code = (e as { code?: string }).code ?? "";
        throw new HttpError(503, "engine_landline_off", code === "engine_404" ? "The voice engine doesn't have landline switched on yet." : "Couldn't reach the voice engine.");
      }
      const patch: Record<string, unknown> = { last_tested_at: new Date().toISOString(), last_error: r.ok ? null : String(r.error ?? "registration failed").slice(0, 300) };
      if (!r.ok) patch.status = "error";
      else if (r.in_pool) patch.status = "registered";
      must(await db.from("landline_lines").update(patch).eq("id", line.id));
      await audit("landline.test", "workspace", ws.id, null, { ok: r.ok, status: r.status, error: r.error ?? null });
      return json(req, { ok: r.ok, status: r.status, error: r.error ?? null, in_pool: Boolean(r.in_pool), elapsed_ms: r.elapsed_ms ?? null });
    }
    case "local_account": {
      const ws = await localWorkspace(body.workspace_id);
      const [cycles, adjustments, line, owner] = await Promise.all([
        db.from("local_cycles").select("*, plan:plans(name,key)").eq("workspace_id", ws.id).order("starts_at", { ascending: false }).limit(24),
        db.from("local_cycle_adjustments").select("*").eq("workspace_id", ws.id).order("created_at", { ascending: false }).limit(100),
        db.from("landline_lines").select("id,agent_id,extension,caller_id,max_calls,enabled,status,last_error,last_registered_at,last_tested_at,password_enc").eq("workspace_id", ws.id).maybeSingle(),
        db.auth.admin.getUserById(ws.owner_id),
      ]);
      const l = line.data ? { ...line.data, has_password: Boolean(line.data.password_enc), password_enc: undefined } : null;
      return json(req, { state: await localState(db, ws.id), cycles: cycles.data ?? [], adjustments: adjustments.data ?? [], landline: l,
        owner_email: owner.data?.user?.email ?? null }, 200, { "Cache-Control": "no-store" });
    }
    case "set_agent_voice": {
      const ag = must(await db.from("agents").select("id,workspace_id").eq("id", body.agent_id).single()) as { workspace_id: string };
      const ws = must(await db.from("workspaces").select("market").eq("id", ag.workspace_id).single()) as { market: string };
      if (ws.market !== "local" && body.provider === "elevenlabs") throw new HttpError(409, "not_local", "The ElevenLabs voice is only for local accounts.");
      const { data: before } = await db.from("elevenlabs_agents").select("provider_override").eq("agent_id", body.agent_id).maybeSingle();
      must(await db.from("elevenlabs_agents").upsert({ agent_id: body.agent_id, provider_override: body.provider, updated_at: new Date().toISOString() }));
      const res = await compileAgent(db, body.agent_id, { pushEngine: true }).catch((e) => ({ engineError: String(e) }));
      await audit("agent.voice", "agent", body.agent_id, before ?? null, { provider: body.provider });
      const { data: row } = await db.from("elevenlabs_agents").select("*").eq("agent_id", body.agent_id).maybeSingle();
      return json(req, { ok: true, engine_error: (res as { engineError?: string | null }).engineError ?? null, elevenlabs: row });
    }
    case "set_campaign_status": {
      const before = must(await db.from("campaigns").select("status,pause_reason").eq("id", body.campaign_id).single());
      if (body.status === "cancelled") await db.from("campaign_targets").update({ status: "cancelled" }).eq("campaign_id", body.campaign_id).in("status", ["queued", "notified"]);
      must(await db.from("campaigns").update(body.status === "paused" ? { status: "paused", pause_reason: "admin" } : { status: "cancelled", completed_at: new Date().toISOString() }).eq("id", body.campaign_id));
      await audit("campaign.status", "campaign", body.campaign_id, before, { status: body.status });
      return json(req, { ok: true });
    }
  }

  // ── Local market helpers ──
  async function flag(name: "local_market" | "landline"): Promise<boolean> {
    const { data } = await db.from("platform_settings").select("value").eq("key", "feature_flags").maybeSingle();
    return Boolean((data?.value as Record<string, unknown> | null)?.[name]);
  }
  async function localWorkspace(id: string) {
    const ws = must(await db.from("workspaces").select("*").eq("id", id).single()) as Record<string, any>;
    if (ws.market !== "local") throw new HttpError(409, "not_local", "This is not a local account.");
    return ws;
  }
  async function localPackage(id: string) {
    const pl = must(await db.from("plans").select("*").eq("id", id).single()) as Record<string, any>;
    if (pl.market !== "local") throw new HttpError(400, "not_a_local_package", "Choose a local package.");
    if (!pl.active) throw new HttpError(400, "inactive_package", "That package is not active.");
    return pl;
  }
  async function engineReloadLandline() {
    // Phase 5: tells the engine to refetch landline configs (no secrets in the call). Best effort until the engine supports it.
    try { const { engine } = await import("../_shared/engine.ts"); await engine.landlineReload(); } catch { /* engine without landline (404) or unreachable: the 60 s refresh catches up */ }
  }

  /** Local voice settings saved: show/hide the Hasini voice for local owners and re-sync every local agent. */
  async function applyElevenLabsSetting(value: Record<string, unknown>) {
    const names = ((value.voices ?? []) as Array<{ name?: string }>).map((v) => v.name).filter((n): n is string => Boolean(n));
    if (names.length) must(await db.from("voices").update({ active: value.enabled_for_local === true }).in("name", names));
    const { data: local } = await db.from("workspaces").select("id").eq("market", "local");
    const ids = (local ?? []).map((w) => w.id);
    if (!ids.length) return;
    const { data: agents } = await db.from("agents").select("id").in("workspace_id", ids);
    const agentIds = (agents ?? []).map((a) => a.id);
    if (agentIds.length) await db.from("agent_blueprints").update({ pending_compile: true }).in("agent_id", agentIds); // the 5-minute sweep re-syncs
  }

  async function activate(key: string, version: number) {
    const { data: exists } = await db.from("prompt_templates").select("id").eq("key", key).eq("version", version).maybeSingle();
    if (!exists) throw new HttpError(404, "unknown_version", "That version doesn't exist.");
    must(await db.from("prompt_templates").update({ active: false }).eq("key", key).neq("version", version));
    must(await db.from("prompt_templates").update({ active: true }).eq("key", key).eq("version", version));
    // Agents compiled from this template pick it up on their next compile; mark all for the sweep.
    if (/^(calling|messaging|elevenlabs|skill|core)\./.test(key)) await db.from("agent_blueprints").update({ pending_compile: true }).neq("agent_id", "00000000-0000-0000-0000-000000000000");
  }
});

function validateSetting(key: string, v: Record<string, unknown>) {
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (key === "campaign_safety") {
    if (!hhmm.test(String(v.quiet_start)) || !hhmm.test(String(v.quiet_end))) throw new HttpError(400, "invalid", "Quiet hours must be HH:MM.");
    for (const k of ["default_daily_cap", "max_daily_cap", "failure_window"]) if (!(Number(v[k]) >= 1)) throw new HttpError(400, "invalid", `${k} must be at least 1.`);
    if (!(Number(v.failure_pause_ratio) > 0 && Number(v.failure_pause_ratio) <= 1)) throw new HttpError(400, "invalid", "failure_pause_ratio must be between 0 and 1.");
  }
  if (key === "feature_flags") for (const [k, x] of Object.entries(v)) if (typeof x !== "boolean") throw new HttpError(400, "invalid", `${k} must be true or false.`);
  if (key === "landline") {
    if (typeof v.wss_url !== "string" || !/^wss:\/\/[a-z0-9.-]+(:\d+)?\/[\w/-]*$/i.test(v.wss_url)) throw new HttpError(400, "invalid", "WSS URL looks wrong.");
    if (typeof v.sip_domain !== "string" || !/^[a-z0-9.-]+$/i.test(v.sip_domain)) throw new HttpError(400, "invalid", "SIP domain looks wrong.");
    if (!["plus", "plain"].includes(String(v.dial_format))) throw new HttpError(400, "invalid", "dial_format must be plus or plain.");
    if (!Array.isArray(v.ice_servers)) throw new HttpError(400, "invalid", "ice_servers must be a list.");
  }
  if (key === "elevenlabs") {
    if (typeof v.enabled_for_local !== "boolean") throw new HttpError(400, "invalid", "enabled_for_local must be true or false.");
    if (!Array.isArray(v.voices) || !v.voices.every((x: any) => /^el:[a-z0-9_-]{2,30}$/.test(String(x?.name)) && /^[A-Za-z0-9]{10,40}$/.test(String(x?.voice_id)))) throw new HttpError(400, "invalid", "Each voice needs a name like el:hasini and an ElevenLabs voice id.");
    const ex = (v.expressive ?? {}) as Record<string, unknown>;
    const inRange = (x: unknown, lo: number, hi: number) => x === undefined || (typeof x === "number" && x >= lo && x <= hi);
    if (!inRange(ex.stability, 0, 1) || !inRange(ex.similarity_boost, 0, 1) || !inRange(ex.speed, 1, 1.5)) throw new HttpError(400, "invalid", "Stability and similarity are 0–1, speed 1–1.5.");
    for (const k of ["llm", "llm_backup"]) if (!(k === "llm_backup" && v[k] === undefined) && !/^[a-z0-9_-]+\/[a-z0-9.:_-]{2,60}$/i.test(String(v[k] ?? ""))) throw new HttpError(400, "invalid", "The thinking model is an OpenRouter id like openai/gpt-6-luna.");
    for (const k of ["stt_model", "stt_backup"]) if (v[k] !== undefined && !/^gemini-[a-z0-9.-]{2,60}$/i.test(String(v[k]))) throw new HttpError(400, "invalid", "The listening models are Gemini ids like gemini-transcribe-live-1.");
    if (v.reasoning_effort !== undefined && !["none", "minimal", "low", "medium", "high"].includes(String(v.reasoning_effort))) throw new HttpError(400, "invalid", "Reasoning effort must be none, minimal, low, medium or high.");
    if (v.stt_langs !== undefined && !(Array.isArray(v.stt_langs) && v.stt_langs.length >= 1 && v.stt_langs.length <= 5 && v.stt_langs.every((l) => /^[a-z]{2,3}-[A-Z]{2}$/.test(String(l))))) throw new HttpError(400, "invalid", "Languages are codes like si-LK, ta-IN (1 to 5).");
    // The same limits as the engine (cascade_config.go).
    const limits: Array<[string, number, number]> = [["stt_backup_after_ms", 100, 2000], ["end_silence_ms", 300, 2000], ["speculative_ms", 100, 2000], ["min_speech_ms", 60, 1000], ["barge_in_ms", 100, 1500], ["barge_in_level", 1, 100], ["turn_timeout", 3, 60]];
    for (const [k, lo, hi] of limits) if (v[k] !== undefined && !(Number.isInteger(v[k]) && inRange(v[k], lo, hi))) throw new HttpError(400, "invalid", `${k} must be a whole number from ${lo} to ${hi}.`);
    if (Number(v.speculative_ms ?? 300) > Number(v.end_silence_ms ?? 600)) throw new HttpError(400, "invalid", "Fast start can't be later than the end-of-turn silence.");
    if (ex.pronunciation_words !== undefined) {
      const ok = (x: unknown) => typeof x === "string" && x.trim().length > 0 && x.length <= 100;
      if (!Array.isArray(ex.pronunciation_words) || ex.pronunciation_words.length > 500 || !ex.pronunciation_words.every((w: any) => ok(w?.word) && ok(w?.say))) throw new HttpError(400, "invalid", "Each pronunciation line needs a word and how to say it (up to 500 lines).");
    }
  }
  if (key === "models") for (const [k, x] of Object.entries(v)) if (typeof x !== "string" || !/^[a-z0-9./:-]{3,80}$/i.test(x)) throw new HttpError(400, "invalid", `Model id for ${k} looks wrong.`);
}
