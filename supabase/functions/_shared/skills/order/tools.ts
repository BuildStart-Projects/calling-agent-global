// Order tools. All prices and totals come from the database (never from the model).
import { fromCtx, linkResult } from "../../links.ts";
import type { RuntimeCtx } from "../../runtime-tools.ts";
import type { SkillTool, ToolDecl } from "../types.ts";
import { discountCondition, discountOf, lowestPrice } from "../../discounts.ts";
import { notify } from "../../notify.ts";
import { fmtMoney, obj, sourceOf } from "../tool-utils.ts";

async function quote(a: Record<string, any>, ctx: RuntimeCtx) {
  // Accept common aliases the model may use (id/ref/quantity).
  const items = (Array.isArray(a.items) ? a.items.slice(0, 30) : []).map((i: any) => ({ ...i, item_ref: i.item_ref ?? i.ref ?? i.id, qty: i.qty ?? i.quantity ?? 1 }));
  if (!items.length) return { ok: false, error: "no items" };
  const refs = items.map((i: any) => String(i.item_ref));
  const { data: cat } = await ctx.db.from("catalog_items").select("ref,name,price_minor,price_from,currency,variants,orderable").eq("agent_id", ctx.agent.id).eq("active", true).in("ref", refs);
  const byRef = new Map((cat ?? []).map((c) => [c.ref, c]));
  const lines: Array<{ ref: string; name: string; qty: number; unit_minor: number; total_minor: number; options: Record<string, string> }> = [];
  const lowest: number[] = []; // per line: the unit price with the discount (the normal price when there is none)
  const problems: string[] = [];
  const { data: bp } = await ctx.db.from("agent_blueprints").select("data").eq("agent_id", ctx.agent.id).single();
  const limit = discountOf(bp?.data as Record<string, any>);
  let currency = "";
  for (const it of items) {
    const c = byRef.get(String(it.item_ref));
    const qty = Math.max(1, Math.min(99, Math.floor(Number(it.qty) || 1)));
    if (!c) { problems.push(`unknown item ${it.item_ref}`); continue; }
    if (!c.orderable) { problems.push(`${c.name} can't be ordered — the team can help with it`); continue; }
    if (c.price_minor == null) { problems.push(`${c.name} has no price — the team must confirm`); continue; }
    let unit = c.price_minor;
    const chosen: Record<string, string> = {};
    for (const v of (c.variants ?? []) as Array<{ name: string; required?: boolean; options: Array<{ label: string; price_delta_minor?: number }> }>) {
      const pick = it.options?.[v.name];
      const opt = v.options.find((o) => o.label.toLowerCase() === String(pick ?? "").toLowerCase());
      if (!opt && v.required) { problems.push(`${c.name}: choose ${v.name} (${v.options.map((o) => o.label).join(", ")})`); continue; }
      if (opt) { unit += opt.price_delta_minor ?? 0; chosen[v.name] = opt.label; }
    }
    currency = c.currency ?? currency;
    lines.push({ ref: c.ref, name: c.name, qty, unit_minor: unit, total_minor: unit * qty, options: chosen });
    lowest.push(lowestPrice(limit, unit, Boolean(c.price_from)) ?? unit);
  }
  if (problems.length) return { ok: false, problems };
  const del = (bp?.data as any)?.policies?.delivery ?? {};
  const subtotal = lines.reduce((s, l) => s + l.total_minor, 0);
  // Discount: the full allowed one, on the items only. Conditions that can't be checked here are kept with the order.
  const reason = typeof a.discount_reason === "string" ? a.discount_reason.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  let discount = 0, refused = "";
  if (reason && limit) {
    const count = lines.reduce((s, l) => s + l.qty, 0);
    if (limit.when.includes("min_qty") && count < limit.min_qty!) refused = `No discount: it needs ${limit.min_qty} or more items.`;
    else discount = lines.reduce((s, l, i) => s + (l.unit_minor - lowest[i]!) * l.qty, 0);
  }
  const items_total = subtotal - discount;
  let fee = 0;
  if (a.fulfillment === "delivery") {
    if (!del.enabled) return { ok: false, error: "delivery is not offered — offer pickup" };
    if (!a.address) return { ok: false, error: "ask for the delivery address" };
    fee = del.fee != null ? Math.round(Number(del.fee) * 100) : 0;
    if (del.free_over != null && items_total >= Math.round(Number(del.free_over) * 100)) fee = 0;
  }
  const { data: q } = await ctx.db.from("order_quotes").insert({
    agent_id: ctx.agent.id, contact_id: ctx.contact?.id ?? null, lines, subtotal_minor: subtotal, delivery_fee_minor: fee,
    ...(discount ? { discount_minor: discount, discount_note: [reason, discountCondition(limit!) && `only when the customer ${discountCondition(limit!)}`].filter(Boolean).join(" · ") } : {}),
    total_minor: items_total + fee, currency: currency || "USD", fulfillment: a.fulfillment === "delivery" ? "delivery" : "pickup", address: a.address ?? null,
  }).select("id").single();
  return {
    ok: true, quote_id: q!.id,
    lines: lines.map((l) => ({ name: l.name + (Object.keys(l.options).length ? ` (${Object.values(l.options).join(", ")})` : ""), qty: l.qty, unit: fmtMoney(l.unit_minor, currency), total: fmtMoney(l.total_minor, currency) })),
    subtotal: fmtMoney(subtotal, currency), ...(discount ? { discount: fmtMoney(discount, currency) } : {}), ...(refused ? { discount_note: refused } : {}),
    delivery_fee: fmtMoney(fee, currency), total: fmtMoney(items_total + fee, currency),
  };
}

async function createOrder(a: Record<string, any>, ctx: RuntimeCtx): Promise<Record<string, unknown>> {
  const { data: q } = await ctx.db.from("order_quotes").select("*").eq("id", a.quote_id).eq("agent_id", ctx.agent.id).maybeSingle();
  if (!q) return { ok: false, error: "unknown quote_id — call quote_order first" };
  if (Date.parse(q.expires_at) < Date.now()) return { ok: false, error: "quote expired — call quote_order again" };
  const { data: ref } = await ctx.db.rpc("next_ref", { p_agent: ctx.agent.id, p_prefix: "O" });
  const { data: bp } = await ctx.db.from("agent_blueprints").select("data").eq("agent_id", ctx.agent.id).single();
  const { data: order, error } = await ctx.db.from("orders").insert({
    ref, agent_id: ctx.agent.id, workspace_id: ctx.workspaceId, contact_id: ctx.contact?.id ?? null, items: q.lines,
    subtotal_minor: q.subtotal_minor, delivery_fee_minor: q.delivery_fee_minor, total_minor: q.total_minor,
    ...(q.discount_minor ? { discount_minor: q.discount_minor, discount_note: q.discount_note } : {}), currency: q.currency,
    fulfillment: q.fulfillment, address: q.address, payment_method: a.payment_method ?? null, customer_name: a.customer_name ?? ctx.contact?.name ?? null,
    customer_phone: ctx.contact?.phone_e164 ?? null, notes: a.notes ?? null, is_test: Boolean(ctx.sandbox),
    source: sourceOf(ctx),
  }).select("id,ref,total_minor,currency").single();
  if (error) return { ok: false, error: "could not place the order" };
  await linkResult(fromCtx(ctx), "orders", order.id);
  if (!ctx.sandbox) await notify(ctx.db, ctx.workspaceId, "order", `New order ${order.ref}`, `${a.customer_name ?? "A customer"} · ${fmtMoney(order.total_minor, order.currency)} · ${q.fulfillment}`, "/app/orders");
  return { ok: true, order_ref: order.ref, total: fmtMoney(order.total_minor, order.currency), payment_instructions: (bp?.data as any)?.policies?.payment_instructions ?? null };
}

const QUOTE: ToolDecl = { name: "quote_order", description: "Price an order from the catalog. Always use this — never calculate totals yourself.",
  parameters: obj({ items: { type: "array", items: obj({ item_ref: { type: "string", description: "Product ref like p3" }, qty: { type: "integer" }, options: { type: "object", description: "Chosen option per variant name" } }, ["item_ref", "qty"]) }, fulfillment: { type: "string", enum: ["delivery", "pickup"] }, address: { type: "string" } }, ["items", "fulfillment"]) };

/** With a discount limit, she can ask for the discount; the amount is always worked out here. */
function quoteWithDiscount(): ToolDecl {
  const p = QUOTE.parameters as { properties: Record<string, unknown> };
  return { ...QUOTE, parameters: { ...p, properties: { ...p.properties, discount_reason: { type: "string", description: "Only when the customer asked for a better price and meets the discount rule: why, in a few words in English" } } } };
}

export const ORDER_TOOLS: SkillTool[] = [
  {
    decl: QUOTE,
    declFor: (c) => (c.discount ? quoteWithDiscount() : QUOTE),
    run: quote,
  },
  {
    decl: { name: "create_order", description: "Place an order from a quote_id after the customer confirmed the summary.",
      parameters: obj({ quote_id: { type: "string" }, customer_name: { type: "string" }, payment_method: { type: "string" }, notes: { type: "string" } }, ["quote_id", "customer_name"]) },
    run: createOrder,
  },
];
