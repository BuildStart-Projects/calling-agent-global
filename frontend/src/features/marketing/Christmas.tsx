// Christmas 2026 landing-page pieces: announcement bar, countdown, snowfall, offer helpers and the festive final CTA.
// Everything here renders only while isChristmas() is true (see src/config/christmas.ts for the pricing rules).
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Gift } from "lucide-react";
import { CHRISTMAS_ENDS, OFFER_ENDS_LABEL, type PlanOffer } from "@/config/christmas";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { btn } from "./styles";
import { Reveal, SectionLink } from "./ui";
import { XMAS_RED, useChristmas, useChristmasOffers, useNow } from "./useChristmas";

function remaining(now: Date) {
  const ms = Math.max(0, +CHRISTMAS_ENDS - +now);
  return { d: Math.floor(ms / 86_400_000), h: Math.floor(ms / 3_600_000) % 24, m: Math.floor(ms / 60_000) % 60, s: Math.floor(ms / 1000) % 60 };
}
const pad = (n: number) => String(n).padStart(2, "0");

/** "20d 04h 12m" inline countdown. */
export function CountdownText({ className }: { className?: string }) {
  const r = remaining(useNow(30_000));
  return <span className={cn("tabular", className)} suppressHydrationWarning>{r.d}d {pad(r.h)}h {pad(r.m)}m</span>;
}

/** Days / hours / minutes / seconds tiles. */
export function CountdownTiles({ dark = false }: { dark?: boolean }) {
  const r = remaining(useNow(1000));
  const tiles: Array<[number, string]> = [[r.d, "days"], [r.h, "hours"], [r.m, "min"], [r.s, "sec"]];
  return (
    <div className="flex gap-2" role="timer" aria-label={`Offer ends in ${r.d} days ${r.h} hours ${r.m} minutes`}>
      {tiles.map(([v, l]) => (
        <span key={l} className={cn("flex w-14 flex-col items-center rounded-m-sm border py-1.5", dark ? "border-white/15 bg-white/5" : "border-neutral-200 bg-white")}>
          <span className={cn("text-[20px] font-semibold leading-none tabular", dark ? "text-white" : "text-neutral-950")} aria-hidden>{pad(v)}</span>
          <span className={cn("mt-1 text-[10.5px] uppercase tracking-wide", dark ? "text-neutral-400" : "text-neutral-500")} aria-hidden>{l}</span>
        </span>
      ))}
    </div>
  );
}

/** Slim announcement bar above the site nav. */
export function ChristmasBar() {
  const active = useChristmas();
  const { byKey, best } = useChristmasOffers();
  if (!active) return null;
  const pro = byKey.pro;
  return (
    <div className="relative overflow-hidden text-white" style={{ backgroundColor: XMAS_RED }}>
      <Lights />
      <div className="relative mx-auto flex max-w-[1200px] items-center justify-center gap-x-3 gap-y-1 px-5 py-2.5 text-[13px] sm:px-8 sm:text-sm">
        <Gift className="h-4 w-4 shrink-0" aria-hidden />
        <p className="min-w-0 text-center">
          <span className="font-semibold">Christmas offer:</span>{" "}
          {pro ? (
            <span>
              Pro <s className="opacity-70">{formatMoney(pro.regular, pro.currency)}</s> <b>{formatMoney(pro.price, pro.currency)}</b>/month
              <span className="hidden sm:inline"> · save up to {best}%</span>
            </span>
          ) : <span>our best prices of the year</span>}
          <span className="hidden md:inline"> · ends in <CountdownText className="font-semibold" /></span>
        </p>
        <SectionLink hash="pricing" className="group inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1 text-[12.5px] font-semibold text-neutral-950 hover:bg-neutral-100" data-cta="xmas-bar">
          Claim<span className="hidden sm:inline"> offer</span><ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </SectionLink>
      </div>
    </div>
  );
}

/** A row of small twinkling bulbs along the bottom edge of the bar. */
function Lights() {
  const colors = ["#ffd166", "#7ee08a", "#ffffff", "#ff9aa2"];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between px-2 opacity-70 motion-reduce:hidden">
      {Array.from({ length: 40 }, (_, i) => (
        <span key={i} className="mb-[2px] h-1 w-1 animate-twinkle rounded-full" style={{ backgroundColor: colors[i % colors.length], animationDelay: `${(i * 173) % 1600}ms` }} />
      ))}
    </div>
  );
}

/** Gentle snowfall overlay (decorative; hidden for reduced motion). Deterministic so the snapshot matches. */
export function Snowfall({ count = 36, className }: { count?: number; className?: string }) {
  const flakes = useMemo(() => Array.from({ length: count }, (_, i) => {
    const r = (n: number) => ((i * 9301 + n * 49297) % 233280) / 233280;
    return { left: r(1) * 100, size: 3 + r(2) * 5, dur: 9 + r(3) * 10, delay: -r(4) * 18, drift: (r(5) - 0.5) * 60, opacity: 0.35 + r(6) * 0.5 };
  }), [count]);
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden", className)}>
      {flakes.map((f, i) => (
        <span key={i} className="absolute -top-3 animate-snow rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)]"
          style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.opacity, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ["--drift" as string]: `${f.drift}px` }} />
      ))}
    </div>
  );
}

/** Crossed-out regular price, Christmas price and the saving, for a plan card. */
export function OfferPrice({ offer }: { offer: PlanOffer & { currency: string } }) {
  return (
    <div className="mt-6">
      <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="text-[22px] font-medium leading-none text-neutral-400 line-through decoration-2 tabular" style={{ textDecorationColor: XMAS_RED }}>
          <span className="sr-only">Regular price from January: </span>{formatMoney(offer.regular, offer.currency)}
        </span>
        <span className="text-[44px] font-semibold leading-none tracking-tight tabular text-neutral-950"><span className="sr-only">Christmas price: </span>{formatMoney(offer.price, offer.currency)}</span>
        <span className="text-sm text-neutral-500">/ month</span>
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
        <span className="rounded-full px-2.5 py-0.5 font-semibold text-white" style={{ backgroundColor: XMAS_RED }}>Save {offer.percent}%</span>
        <span className="font-medium text-neutral-800">You save {formatMoney(offer.yearly, offer.currency)} a year</span>
      </p>
    </div>
  );
}

/** Festive closing call to action. */
export function ChristmasFinalCta() {
  const { best } = useChristmasOffers();
  return (
    <section aria-labelledby="cta-title" className="relative overflow-hidden bg-neutral-950 text-white">
      <Snowfall count={28} />
      <div aria-hidden className="pointer-events-none absolute -left-24 top-1/2 h-[420px] w-[420px] -translate-y-1/2 rounded-full opacity-40 blur-3xl" style={{ background: `radial-gradient(closest-side, ${XMAS_RED}, transparent)` }} />
      <Reveal from="scale" className="relative mx-auto flex max-w-[1200px] flex-col gap-8 px-5 py-16 sm:px-8 md:flex-row md:items-center md:justify-between lg:py-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1 text-[13px] text-neutral-300"><Gift className="h-3.5 w-3.5" aria-hidden />Christmas offer{best ? ` · save up to ${best}%` : ""}</p>
          <h2 id="cta-title" className="mt-4 text-[30px] font-semibold leading-tight sm:text-[38px]">Give your business the gift of never missing a call</h2>
          <p className="mt-3 text-[15px] text-neutral-400">The Christmas price ends on {OFFER_ENDS_LABEL}. Subscribe before then and keep it.</p>
          <div className="mt-6"><CountdownTiles dark /></div>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row md:flex-col">
          <SectionLink hash="pricing" className={cn(btn.onDark, btn.lg)} data-cta="xmas-final-cta">Claim the Christmas price</SectionLink>
          <Link to="/signup" className={cn(btn.lg, "inline-flex items-center justify-center rounded-m-sm border border-white/20 px-5 text-[15px] font-medium text-white hover:bg-white/10")} data-cta="xmas-final-free">Start free instead</Link>
        </div>
      </Reveal>
    </section>
  );
}
