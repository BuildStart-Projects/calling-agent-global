// Christmas 2026 hooks and colour (see Christmas.tsx for the components, src/config/christmas.ts for the rules).
import { useEffect, useMemo, useState } from "react";
import { isChristmas, planOffer, type PlanOffer } from "@/config/christmas";
import { usePublicPricing } from "@/features/billing/usePublicPricing";

/** Festive red, paired with the brand green. */
export const XMAS_RED = "#c0262d";

export function useNow(everyMs: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), everyMs);
    return () => window.clearInterval(t);
  }, [everyMs]);
  return now;
}

/** True while the campaign runs; re-checked every minute so an open tab switches off at the end. */
export function useChristmas(): boolean {
  return isChristmas(useNow(60_000));
}

export type ChristmasOffers = { byKey: Record<string, PlanOffer & { name: string; currency: string }>; best: number | null };

/** Savings per plan, computed from the live plan prices (never hard-coded). */
export function useChristmasOffers(): ChristmasOffers {
  const active = useChristmas();
  const { data } = usePublicPricing();
  return useMemo(() => {
    const byKey: ChristmasOffers["byKey"] = {};
    if (active) for (const p of data?.plans ?? []) {
      const o = planOffer(p.key, p.price_minor);
      if (o) byKey[p.key] = { ...o, name: p.name, currency: p.currency };
    }
    const percents = Object.values(byKey).map((o) => o.percent);
    return { byKey, best: percents.length ? Math.max(...percents) : null };
  }, [active, data]);
}

