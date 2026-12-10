import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarCheck, FileText, Gift, Megaphone, Play, Scissors, Stethoscope, Store, Utensils, Wrench, GraduationCap } from "lucide-react";
import { SETUP_TIME } from "@/config/marketing";
import { cn } from "@/lib/utils";
import { HeroPhone } from "./HeroPhone";
import { btn } from "./styles";
import { CountdownText, HeroSnow, SnowCap } from "./Christmas";
import { XMAS_RED, useChristmas, useChristmasOffers } from "./useChristmas";
import { SectionLink } from "./ui";

const d = (ms: number) => ({ animationDelay: `${ms}ms` });

export function Hero() {
  const xmas = useChristmas();
  const { best } = useChristmasOffers();
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      {xmas && <>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[linear-gradient(180deg,rgba(192,38,45,0.07),rgba(192,38,45,0))]" />
        <HeroSnow layer="back" />
      </>}
      {/* Dotted backdrop that fades out toward the edges, plus a soft brand wash behind the phone. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,#d4d4d4_1px,transparent_1.2px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_70%_60%_at_60%_40%,#000_30%,transparent_75%)]" />
      <div aria-hidden className="pointer-events-none absolute right-[-10%] top-[8%] hidden h-[620px] w-[620px] rounded-full bg-[radial-gradient(closest-side,rgba(31,154,51,0.14),rgba(31,154,51,0)_70%)] lg:block" />

      <div className="relative mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-14 px-5 pb-16 pt-10 sm:px-8 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:gap-6 lg:pb-24 lg:pt-16">
        <div className="max-w-[620px]">
          {xmas ? (
            <SectionLink hash="pricing" className="intro group inline-flex animate-intro-up items-center gap-2 rounded-full border bg-white/80 py-1 pl-1.5 pr-3.5 text-[13px] text-neutral-800 backdrop-blur hover:bg-white" style={{ ...d(0), borderColor: "rgba(192,38,45,0.3)" }} data-cta="hero-xmas-chip">
              <span className="flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[12px] font-semibold text-white" style={{ backgroundColor: XMAS_RED }}><Gift className="h-3.5 w-3.5" aria-hidden />Christmas offer</span>
              <span className="whitespace-nowrap">{best ? <>Save up to <b>{best}%</b><span className="hidden sm:inline"> on Pro &amp; Enterprise</span></> : "Our best prices of the year"}</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </SectionLink>
          ) : (
          <p className="intro inline-flex animate-intro-up items-center gap-2 rounded-full border border-neutral-200 bg-white/80 py-1 pl-2 pr-3.5 text-[13px] text-neutral-700 backdrop-blur" style={d(0)}>
            <span className="relative flex h-5 w-5 items-center justify-center rounded-full bg-brand-50">
              <span className="absolute h-2 w-2 animate-ring-out rounded-full bg-primary" />
              <span className="relative h-2 w-2 rounded-full bg-primary" />
            </span>
            Build your WhatsApp AI agent in 5 minutes
          </p>
          )}
          <h1 id="hero-title" className="intro mt-6 animate-intro-rise text-[42px] font-semibold leading-[1.04] text-neutral-950 sm:text-[56px] lg:text-[64px]" style={d(80)}>
            {xmas ? "This Christmas, let AI pick up your" : "An AI agent that picks up your"}{" "}
            <span className="relative inline-block whitespace-nowrap text-primary">
              WhatsApp calls
              <svg aria-hidden viewBox="0 0 300 14" preserveAspectRatio="none" className="absolute -bottom-1.5 left-0 h-3 w-full sm:-bottom-2">
                <path d="M3 9 C 60 3, 140 2, 297 7" pathLength={1} fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeDasharray="1" className="intro animate-draw opacity-40" />
              </svg>
            </span>
          </h1>
          <p className="intro mt-7 max-w-[54ch] animate-intro-rise text-[17px] leading-7 text-neutral-600 sm:text-lg sm:leading-8" style={d(180)}>
            {xmas && <>December is your busiest month. Your agent never takes a day off, not even on Christmas Day. </>}
            It answers voice calls and messages, books appointments, takes orders, and calls your customers back in bulk.
            Scan a QR code to connect. No Meta verification, live in {SETUP_TIME}.
          </p>
          <div className="intro mt-8 flex animate-intro-up flex-col gap-3 sm:flex-row" style={d(280)}>
            {xmas ? <>
              <SectionLink hash="pricing" className={cn(btn.primary, btn.lg, "group")} data-cta="hero-xmas-primary">
                <Gift className="h-4 w-4" aria-hidden />Claim the Christmas price
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
              </SectionLink>
              <Link to="/signup" className={cn(btn.secondary, btn.lg)} data-cta="hero-secondary">Create your agent free</Link>
            </> : <>
            <Link to="/signup" className={cn(btn.primary, btn.lg, "group")} data-cta="hero-primary">
              Create your agent free
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <a href="#demo" className={cn(btn.secondary, btn.lg)} data-cta="hero-secondary">
              <Play className="h-4 w-4 fill-current" aria-hidden />Hear a sample call
            </a>
            </>}
          </div>
          {xmas && <p className="intro mt-5 animate-intro-up text-sm font-medium" style={{ ...d(340), color: XMAS_RED }}>Christmas price ends in <CountdownText /></p>}
          <p className={cn("intro animate-intro-up text-sm text-neutral-500", xmas ? "mt-2" : "mt-5")} style={d(360)}>Free plan · No card · Works with your current WhatsApp number</p>
          <p className="intro mt-2 animate-intro-up text-sm font-medium text-neutral-700" style={d(420)}>For salons, clinics, restaurants, trades and shops</p>
        </div>

        <div className="intro relative mx-auto animate-intro-pop" style={d(200)}>
          <HeroPhone festive={xmas} />
          <FloatCard pos="-left-[150px] top-[300px]" float="animate-float-a" delay={700}>
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-neutral-950"><Megaphone className="h-3.5 w-3.5 text-primary" aria-hidden />Win-back campaign</p>
            <p className="mt-1 text-[12px] text-neutral-500"><span className="tabular text-neutral-900">64</span> of 100 called · 18 booked</p>
            <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-neutral-100"><div className="h-full w-[64%] rounded-full bg-primary" /></div>
          </FloatCard>
          <FloatCard pos={xmas ? "-right-[84px] top-[194px]" : "-right-[64px] top-[110px]"} float="animate-float-b" delay={950}>
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-neutral-950"><CalendarCheck className="h-3.5 w-3.5 text-primary" aria-hidden />New booking</p>
            <p className="mt-0.5 text-[12px] text-neutral-500">{xmas ? "Dec 24, 7:30 PM · Table for 6" : "Tue 3:00 PM · Haircut"}</p>
          </FloatCard>
          <FloatCard pos="-right-[90px] bottom-[190px]" float="animate-float-b" delay={1200}>
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-neutral-950"><FileText className="h-3.5 w-3.5 text-neutral-500" aria-hidden />Call summary saved</p>
            <p className="mt-0.5 text-[12px] text-neutral-500">1:52 · recorded & transcribed</p>
          </FloatCard>
        </div>
      </div>
      {xmas && <HeroSnow layer="front" />}
    </section>
  );
}

/** Small product card floating beside the phone (wide screens only). */
function FloatCard({ pos, float, delay, children }: { pos: string; float: string; delay: number; children: ReactNode }) {
  const xmas = useChristmas();
  return (
    <div className={cn("intro absolute z-10 hidden animate-intro-pop xl:block", pos)} style={{ animationDelay: `${delay}ms` }}>
      <div className={cn("relative rounded-m-md border border-neutral-200 bg-white/95 px-3.5 py-3 shadow-mock backdrop-blur", float)}>{xmas && <SnowCap />}{children}</div>
    </div>
  );
}

const INDUSTRIES = [
  { icon: Scissors, label: "Salons & spas" },
  { icon: Wrench, label: "Plumbers & electricians" },
  { icon: Stethoscope, label: "Clinics & dental" },
  { icon: Utensils, label: "Restaurants" },
  { icon: Store, label: "Shops" },
  { icon: GraduationCap, label: "Tutors & trainers" },
];

export function BuiltFor() {
  return (
    <section aria-label="Who it's for" className="mx-auto max-w-[1200px] px-5 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-neutral-200 py-7 text-sm text-neutral-500">
        <span className="text-neutral-500">Built for</span>
        {INDUSTRIES.map(({ icon: Icon, label }) => (
          <span key={label} className="inline-flex items-center gap-2 text-neutral-600"><Icon className="h-4 w-4 text-neutral-500" aria-hidden />{label}</span>
        ))}
      </div>
    </section>
  );
}
