// The owner's discount limit (agent_blueprints.data.pricing.discount). Core, not a skill: prices are used by all of them.
// The server works out every amount. Calls: the exact lowest price is in the catalogue and the rule is in the prompt.
// Chat: the reply check blocks any lower amount. Orders: quote_order applies the discount and checks what it can.
import { z } from "npm:zod@3.25.76";

export const DiscountSchema = z.object({
  type: z.enum(["percent", "amount"]),
  /** Percent of the price, or an amount per item in the item's currency. */
  value: z.number().positive().max(100_000_000),
  /** All of these must be true. Empty: whenever the customer asks. */
  when: z.array(z.enum(["paid_in_full", "min_qty"])).max(2).default([]),
  min_qty: z.number().int().min(2).max(99).nullish(),
  refuse_line: z.string().trim().max(300).nullish(),
}).refine((d) => d.type !== "percent" || d.value <= 90, "A percentage can be at most 90.")
  .refine((d) => !d.when.includes("min_qty") || d.min_qty != null, "Say how many they must buy.");
export type Discount = z.infer<typeof DiscountSchema>;

const REFUSE = "That's the best price I can give. I can ask the owner to contact you.";

/** The agent's discount, or null when none is set (or what is saved isn't usable: then no discounts at all). */
export function discountOf(blueprint: Record<string, any> | null | undefined): Discount | null {
  const r = DiscountSchema.safeParse(blueprint?.pricing?.discount);
  return r.success ? r.data : null;
}

/** Lowest price allowed, rounded up to a whole unit. Null: no discount on this price. */
export function lowestPrice(d: Discount | null, priceMinor: number | null | undefined, priceFrom = false): number | null {
  if (!d || priceMinor == null || priceMinor <= 0 || priceFrom) return null;
  const off = d.type === "percent" ? priceMinor * d.value / 100 : d.value * 100;
  // The small correction keeps binary fractions from adding a whole unit (e.g. 8550.000000001).
  const low = Math.ceil((priceMinor - off) / 100 - 1e-6) * 100;
  return low > 0 && low < priceMinor ? low : null;
}

/** "will pay in full today and buys 2 or more"; empty when there is no condition. */
export function discountCondition(d: Discount): string {
  return d.when.map((w) => (w === "paid_in_full" ? "will pay in full today" : `buys ${d.min_qty} or more`)).join(" and ");
}

/** Values for the core.discounts prompt text. */
export function discountVars(d: Discount) {
  return { discount_condition: discountCondition(d), refuse_line: d.refuse_line || REFUSE };
}
