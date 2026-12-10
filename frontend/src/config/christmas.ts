// Christmas 2026 campaign (landing page). Date-gated: everything switches off on its own after the offer ends.
//
// Honest pricing: the Christmas price is what customers are charged today (plans.price_minor in the database: Pro
// $19, Enterprise $49). The crossed-out price is the REGULAR price from 1 January 2027. Before the end date, raise
// the Pro and Enterprise prices for new subscribers to these amounts (new Stripe prices + plans.price_minor);
// existing subscriptions keep the price they joined at, which is the "keep your Christmas price" promise.
// Keep this file free of browser APIs (it also renders in the build-time snapshot).

/** First moment of the campaign and the last moment of the offer (visitor's local time). */
const STARTS = new Date(2026, 11, 1, 0, 0, 0);
export const CHRISTMAS_ENDS = new Date(2026, 11, 31, 23, 59, 59);

/** Regular monthly price from 1 January 2027, in minor units, by plan key. */
export const REGULAR_FROM_JAN: Record<string, number> = { pro: 2500, enterprise: 6000 };
export const REGULAR_FROM_LABEL = "1 January 2027";
export const OFFER_ENDS_LABEL = "31 December";

export function isChristmas(now = new Date()): boolean {
  return now >= STARTS && now <= CHRISTMAS_ENDS;
}

export type PlanOffer = { regular: number; price: number; percent: number; yearly: number };

/** The saving on a plan, from its real current price. Null when there's no genuine saving to show. */
export function planOffer(key: string, priceMinor: number, now = new Date()): PlanOffer | null {
  const regular = REGULAR_FROM_JAN[key];
  if (!isChristmas(now) || !regular || priceMinor <= 0 || priceMinor >= regular) return null;
  return { regular, price: priceMinor, percent: Math.round((1 - priceMinor / regular) * 100), yearly: (regular - priceMinor) * 12 };
}
