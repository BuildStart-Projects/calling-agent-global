import { Link } from "react-router-dom";
import { Play, Scissors, Stethoscope, Store, Utensils, Wrench, GraduationCap } from "lucide-react";
import { SETUP_TIME } from "@/config/marketing";
import { cn } from "@/lib/utils";
import { HeroPhone } from "./HeroPhone";
import { btn } from "./styles";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-14 px-5 pb-16 pt-10 sm:px-8 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-10 lg:pb-24 lg:pt-20">
      <div className="max-w-[620px]">
        <h1 id="hero-title" className="text-[40px] font-semibold leading-[1.06] text-neutral-950 sm:text-[52px] lg:text-[58px]">
          An AI agent that picks up your WhatsApp calls
        </h1>
        <p className="mt-6 max-w-[56ch] text-[17px] leading-7 text-neutral-600 sm:text-lg sm:leading-8">
          It answers voice calls and messages, books appointments, takes orders, and calls your customers back in bulk.
          Scan a QR code to connect. No Meta verification, live in {SETUP_TIME}.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link to="/signup" className={cn(btn.primary, btn.lg)} data-cta="hero-primary">Create your agent free</Link>
          <a href="#demo" className={cn(btn.secondary, btn.lg)} data-cta="hero-secondary">
            <Play className="h-4 w-4 fill-current" aria-hidden />Hear a real call
          </a>
        </div>
        <p className="mt-5 text-sm text-neutral-500">Free plan · No card · Works with your current WhatsApp number</p>
      </div>
      <HeroPhone />
    </section>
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
