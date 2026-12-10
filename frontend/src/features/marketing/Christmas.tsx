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

/* ───────────────────────── Hero: layered snow, Santa hat, snow caps ───────────────────────── */

// Deterministic pseudo-random (same flakes on the pre-rendered page and in the app, so nothing jumps on load).
const rand = (i: number, n: number) => {
  const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** A six-armed snow crystal. */
function Crystal({ size }: { size: number }) {
  return (
    <svg viewBox="-12 -12 24 24" width={size} height={size} className="block">
      <g stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" fill="none">
        {[0, 60, 120].map((a) => (
          <g key={a} transform={`rotate(${a})`}>
            <path d="M0 -10.5V10.5" />
            <path d="M-2.6 -7.6L0 -5.2L2.6 -7.6M-2.6 7.6L0 5.2L2.6 7.6" />
          </g>
        ))}
      </g>
      <circle r={1.6} fill="currentColor" />
    </svg>
  );
}

/**
 * Hero snowfall with depth. "back" sits behind the copy and phone (small, soft, slow flakes);
 * "front" drifts over them (a few larger crystals and flakes). White flakes with a cool shadow so they read on white.
 */
export function HeroSnow({ layer }: { layer: "back" | "front" }) {
  const flakes = useMemo(() => {
    const make = (count: number, seed: number, f: (r: (n: number) => number) => Record<string, number | boolean>) =>
      Array.from({ length: count }, (_, i) => f((n) => rand(i + seed, n)));
    if (layer === "back") return [
      ...make(50, 0, (r) => ({ left: r(1) * 100, size: 2.5 + r(2) * 2, dur: 17 + r(3) * 11, delay: -r(4) * 28, drift: (r(5) - 0.5) * 50, opacity: 0.7 + r(6) * 0.3, blur: true, sway: 5 + r(7) * 4 })),
      ...make(38, 100, (r) => ({ left: r(1) * 100, size: 4.5 + r(2) * 3, dur: 11 + r(3) * 6, delay: -r(4) * 17, drift: (r(5) - 0.5) * 80, opacity: 0.9 + r(6) * 0.1, sway: 3.5 + r(7) * 3 })),
    ];
    return [
      ...make(10, 200, (r) => ({ left: 2 + r(1) * 96, size: 6 + r(2) * 2.5, dur: 8 + r(3) * 4, delay: -r(4) * 12, drift: (r(5) - 0.5) * 110, opacity: 0.95, sway: 3 + r(7) * 2 })),
      ...make(9, 300, (r) => ({ left: 2 + r(1) * 96, size: 13 + r(2) * 9, dur: 9 + r(3) * 5, delay: -r(4) * 14, drift: (r(5) - 0.5) * 120, opacity: 0.95, crystal: true, spin: 7 + r(6) * 8, sway: 3.5 + r(7) * 2.5 })),
    ];
  }, [layer]);

  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden", layer === "front" && "z-20")}>
      {flakes.map((f, i) => (
        // The wrapper is as tall as the hero, so translateY(100%) carries the flake all the way down at any height;
        // slower on phones, where the hero is much taller.
        <span key={i} className={cn("absolute -top-6 h-full animate-hero-snow [animation-duration:calc(var(--dur)*1.5)] sm:[animation-duration:var(--dur)]", layer === "front" && i % 2 === 1 && "hidden sm:block")}
          style={{ left: `${f.left}%`, opacity: f.opacity as number, animationDelay: `${f.delay}s`, ["--dur" as string]: `${f.dur}s`, ["--drift" as string]: `${f.drift}px` }}>
          <span className="block animate-sway" style={{ animationDuration: `${f.sway}s`, animationDelay: `${f.delay}s` }}>
            {f.crystal ? (
              <span className="block animate-flake-spin text-white [filter:drop-shadow(0_1px_1.5px_rgba(40,72,112,0.45))_drop-shadow(0_0_0.5px_rgba(40,72,112,0.5))]" style={{ animationDuration: `${f.spin}s` }}>
                <Crystal size={f.size as number} />
              </span>
            ) : (
              <span className={cn("block rounded-full", f.blur ? "bg-[#c9d8e8] blur-[0.3px]" : "bg-white shadow-[0_0_0_0.6px_rgba(96,130,170,0.35),0_1px_3px_rgba(40,72,112,0.3)]")}
                style={{ width: f.size as number, height: f.size as number }} />
            )}
          </span>
        </span>
      ))}
    </div>
  );
}

// Fur bumps along the brim: irregular, like real fluff.
const FUR: Array<[number, number, number]> = [
  [14, 121, 11.5], [27, 109, 9], [41, 106.5, 10.5], [57, 109, 8], [70, 106, 10], [86, 108.5, 9.5], [100, 105.5, 8.5], [114, 108, 10.5],
  [130, 106, 9], [144, 109, 10], [159, 107, 8.5], [172, 111, 9.5], [181, 122, 10.5],
  [24, 135, 9.5], [40, 138, 8.5], [55, 136, 10], [72, 138.5, 8], [88, 136.5, 9.5], [104, 139, 8.5], [120, 136, 10],
  [137, 138.5, 8], [152, 136, 9.5], [167, 135, 9],
];

/** Santa hat for the phone's corner; sways a little. Drawn flopping right; mirror it with -scale-x-100 for the right corner. */
export function SantaHat({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute z-10", className)}>
      <div className="origin-[35%_85%] motion-safe:animate-hat-sway [filter:drop-shadow(0_10px_10px_rgba(0,0,0,0.22))_drop-shadow(0_2px_2px_rgba(0,0,0,0.15))]">
        <svg viewBox="0 0 200 150" className="block h-auto w-full overflow-visible">
          <defs>
            <linearGradient id="hat-red" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f0474b" />
              <stop offset="0.55" stopColor="#c8202a" />
              <stop offset="1" stopColor="#8e1119" />
            </linearGradient>
            <linearGradient id="hat-fur" gradientUnits="userSpaceOnUse" x1="0" y1="100" x2="0" y2="146">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.6" stopColor="#f4f7fa" />
              <stop offset="1" stopColor="#d9e2ec" />
            </linearGradient>
            <radialGradient id="hat-pom" cx="0.38" cy="0.32" r="0.7">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.65" stopColor="#f2f5f8" />
              <stop offset="1" stopColor="#cfd9e4" />
            </radialGradient>
          </defs>
          {/* Body: rises from the brim, then flops over to the right. */}
          <path d="M28 120C33 80 60 36 106 22C140 12 170 28 182 74C170 58 152 50 136 54C148 74 156 98 162 120Z" fill="url(#hat-red)" />
          {/* Light on the left, shade inside the fold and above the brim. */}
          <path d="M44 116C50 84 70 52 102 34C82 54 66 84 60 117Z" fill="#fff" opacity="0.2" />
          <path d="M136 54C152 50 170 58 182 74C168 66 152 62 140 64Z" fill="#5c0a10" opacity="0.45" />
          <path d="M136 54C148 74 156 98 162 120L148 120C144 98 140 78 132 60Z" fill="#5c0a10" opacity="0.18" />
          {/* Fluffy brim. */}
          <g fill="url(#hat-fur)">
            <rect x="14" y="108" width="164" height="30" rx="15" />
            {FUR.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}
          </g>
          <path d="M24 114C60 108 130 108 170 113" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.9" />
          {/* Pompom. */}
          <g>
            <circle cx="182" cy="80" r="16" fill="url(#hat-pom)" />
            <circle cx="170" cy="72" r="6" fill="#fff" opacity="0.9" />
            <circle cx="192" cy="90" r="5" fill="#dfe6ee" />
          </g>
        </svg>
      </div>
    </div>
  );
}

/** A little ridge of snow resting on top of a floating card. */
export function SnowCap() {
  return (
    <svg aria-hidden viewBox="0 0 120 14" preserveAspectRatio="none" className="pointer-events-none absolute -top-[7px] left-2 right-2 h-[13px] w-[calc(100%-16px)] [filter:drop-shadow(0_1px_1px_rgba(40,72,112,0.22))]">
      <path d="M0 12C4 6 10 3 18 4C24 1 34 0 42 3C50 0 62 1 70 4C78 1 90 1 98 4C106 2 114 5 120 11L120 12C110 12 104 14 98 12C94 14 90 14 86 12C70 13 40 12 24 12C16 14 12 14 8 12Z" fill="#fff" />
    </svg>
  );
}
