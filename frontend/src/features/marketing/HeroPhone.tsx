// HTML/CSS WhatsApp phone for the hero. Two loops: an incoming voice call the AI agent answers, and a chat thread.
// Loops pause off-screen and in background tabs; with reduced motion the final state is shown without animation.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BatteryFull, CalendarCheck, Check, CheckCheck, Lock, Mic, Phone, PhoneOff, Signal, Video, Volume2, Wifi } from "lucide-react";
import { cn } from "@/lib/utils";
import { useInView, useReducedMotion } from "./hooks";
import { SantaHat } from "./Christmas";

type Mode = "calls" | "messages";

/** Advances through `durations` (ms per step) and loops; returns the current step. */
function useLoop(durations: number[], running: boolean, finalStep: number, reduced: boolean): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduced) { setStep(finalStep); return; }
    if (!running) return;
    const t = window.setTimeout(() => setStep((s) => (s + 1) % durations.length), durations[step]);
    return () => window.clearTimeout(t);
  }, [step, running, reduced, durations, finalStep]);
  return reduced ? finalStep : step;
}

function usePageVisible() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

export function HeroPhone({ festive = false }: { festive?: boolean }) {
  const [mode, setMode] = useState<Mode>("calls");
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const visible = usePageVisible();
  const reduced = useReducedMotion();
  const running = inView && visible;

  const tabs: { id: Mode; label: string }[] = [{ id: "calls", label: "Calls" }, { id: "messages", label: "Messages" }];
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = mode === "calls" ? "messages" : "calls";
    setMode(next);
    document.getElementById(`hero-tab-${next}`)?.focus();
  };

  return (
    <div ref={ref} className="flex flex-col items-center">
      <div role="tablist" aria-label="Show the agent handling" className={cn(festive ? "mb-14" : "mb-5", "relative z-20 inline-flex rounded-m-sm border border-neutral-200 bg-neutral-50 p-1 text-sm")}>
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`hero-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={mode === t.id}
            aria-controls="hero-phone-panel"
            tabIndex={mode === t.id ? 0 : -1}
            onClick={() => setMode(t.id)}
            onKeyDown={onKey}
            className={cn(
              "h-8 rounded-[6px] px-4 font-medium transition-colors",
              mode === t.id ? "bg-white text-neutral-950 shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-neutral-200" : "text-neutral-500 hover:text-neutral-800",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="relative rounded-[46px] bg-neutral-900 p-[9px] shadow-mock">
        {festive && <SantaHat className="-right-[46px] -top-[52px] w-[160px] rotate-[24deg] -scale-x-100 sm:-right-[50px] sm:-top-[60px] sm:w-[180px]" />}
        <div
          id="hero-phone-panel"
          role="tabpanel"
          aria-labelledby={`hero-tab-${mode}`}
          className="relative h-[540px] w-[262px] overflow-hidden rounded-[38px] sm:h-[600px] sm:w-[292px]"
        >
          {mode === "calls" ? <CallLoop key="calls" running={running} reduced={reduced} /> : <ChatLoop key="messages" running={running} reduced={reduced} />}
        </div>
      </div>
    </div>
  );
}

function StatusBar({ dark }: { dark?: boolean }) {
  return (
    <div className={cn("flex h-11 items-center justify-between px-6 pt-1 text-[12px] font-semibold", dark ? "text-white" : "text-neutral-900")} aria-hidden>
      <span className="tabular">2:14</span>
      <span className="absolute left-1/2 top-2.5 h-[22px] w-[86px] -translate-x-1/2 rounded-full bg-black" />
      <span className="flex items-center gap-1"><Signal className="h-3.5 w-3.5" /><Wifi className="h-3.5 w-3.5" /><BatteryFull className="h-4 w-4" /></span>
    </div>
  );
}

/* ────────────────────────────── Calls ────────────────────────────── */

const CALL_LINES = [
  { who: "Agent", text: "Hi, Lotus Hair & Beauty. How can I help?" },
  { who: "Maya", text: "Can I come in for a haircut on Tuesday?" },
  { who: "Agent", text: "Tuesday I have 11:00 AM or 3:00 PM." },
  { who: "Maya", text: "3 PM, please." },
  { who: "Agent", text: "You're booked for Tuesday at 3:00 PM. I'll send the details on WhatsApp." },
];
// step 0 ringing · 1 answered · 2-6 transcript lines · 7 booking confirmed
const CALL_STEPS = [2600, 1200, 1700, 1700, 1700, 1500, 2200, 4200];
const CALL_FINAL = CALL_STEPS.length - 1;
// Rough call clock (seconds) shown at each step after pickup.
const CALL_CLOCK = [0, 1, 3, 6, 9, 11, 15, 19];

function CallLoop({ running, reduced }: { running: boolean; reduced: boolean }) {
  const step = useLoop(CALL_STEPS, running, CALL_FINAL, reduced);
  const ringing = step === 0;
  const lines = CALL_LINES.slice(0, Math.max(0, step - 1));
  const clock = `00:${String(CALL_CLOCK[step]).padStart(2, "0")}`;

  return (
    <div className="flex h-full flex-col bg-[#0b141a] text-white">
      <StatusBar dark />
      <p className="flex items-center justify-center gap-1 text-[11px] text-white/50"><Lock className="h-3 w-3" aria-hidden />End-to-end encrypted</p>

      <div className="mt-5 flex flex-col items-center px-5 text-center">
        <div className="relative flex h-[72px] w-[72px] items-center justify-center">
          {ringing && !reduced && (
            <>
              <span className="absolute inset-0 animate-ring-out rounded-full border border-white/30" aria-hidden />
              <span className="absolute inset-0 animate-ring-out rounded-full border border-white/20 [animation-delay:0.9s]" aria-hidden />
            </>
          )}
          <span className="relative flex h-full w-full items-center justify-center rounded-full bg-[#2a3942] text-xl font-medium text-white/90">MF</span>
        </div>
        <p className="mt-3 text-[19px] font-medium">Maya Fernando</p>
        <p className="mt-1 text-[12px] text-white/55">+1 555-0142</p>
        <div className="mt-3 h-6">
          {ringing ? (
            <p className={cn("text-[13px] text-white/70", !reduced && "animate-pulse")}>WhatsApp voice call · Ringing…</p>
          ) : (
            <p className="inline-flex items-center gap-1.5 rounded-full bg-[#25d366]/15 px-2.5 py-1 text-[12px] font-medium text-[#6ee49a] animate-in fade-in duration-300">
              <VoiceBars active={step > 1 && step < CALL_FINAL && !reduced} />AI agent answered · <span className="tabular">{clock}</span>
            </p>
          )}
        </div>
      </div>

      <div className="relative mx-4 mt-5 flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,#000_28px)]" aria-live="off">
        {lines.map((l, i) => (
          <div key={i} className={cn("rounded-[12px] px-3 py-2 text-[12.5px] leading-snug animate-in fade-in slide-in-from-bottom-1 duration-300", l.who === "Agent" ? "bg-white/[0.07]" : "bg-[#005c4b]/60")}>
            <span className="block text-[10.5px] font-medium uppercase tracking-wide text-white/45">{l.who === "Agent" ? "AI agent" : l.who}</span>
            {l.text}
          </div>
        ))}
      </div>

      <div className="relative h-[132px] shrink-0 px-5 pb-6 pt-4">
        {step === CALL_FINAL ? (
          <div className="rounded-[14px] bg-white p-3.5 text-neutral-900 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <p className="flex items-center gap-2 text-[12px] font-medium text-neutral-500"><CalendarCheck className="h-4 w-4 text-primary" aria-hidden />Booking confirmed</p>
            <p className="mt-1 text-[15px] font-semibold">Tue 3:00 PM · Haircut</p>
            <p className="mt-0.5 text-[12px] text-neutral-500">Maya Fernando · details sent on WhatsApp</p>
          </div>
        ) : ringing ? (
          <div className="flex items-center justify-around pt-4">
            <span className="flex flex-col items-center gap-1.5 text-[11px] text-white/60"><span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#f15c6d]"><PhoneOff className="h-6 w-6" aria-hidden /></span>Decline</span>
            <span className="flex flex-col items-center gap-1.5 text-[11px] text-white/60"><span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#25d366]"><Phone className="h-6 w-6" aria-hidden /></span>Accept</span>
          </div>
        ) : (
          <div className="flex items-center justify-around rounded-[22px] bg-white/[0.06] px-3 py-3" aria-hidden>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10"><Volume2 className="h-5 w-5" /></span>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10"><Video className="h-5 w-5" /></span>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10"><Mic className="h-5 w-5" /></span>
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f15c6d]"><PhoneOff className="h-5 w-5" /></span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Little equaliser that moves while the call is live. */
function VoiceBars({ active }: { active: boolean }) {
  return (
    <span className="flex h-3 items-center gap-[2px]" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={cn("h-3 w-[2px] origin-center rounded-full bg-[#25d366]", active ? "animate-eq" : "scale-y-50")} style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </span>
  );
}

/* ────────────────────────────── Messages ────────────────────────────── */

const CHAT = [
  { me: false, text: "Hi! Do you have anything for a haircut this Tuesday?", time: "2:09" },
  { me: true, text: "Hi Maya! Tuesday we have 11:00 AM or 3:00 PM free. Which one works for you?", time: "2:09" },
  { me: false, text: "3pm please. How much is a cut and blow-dry?", time: "2:10" },
  { me: true, text: "A haircut and blow-dry is $35. You're booked for Tue 3:00 PM. See you then!", time: "2:10" },
];
// step 0 empty · 1 msg · 2 typing · 3 reply · 4 msg · 5 typing · 6 reply · 7 booking card
const CHAT_STEPS = [700, 1500, 1100, 1800, 1500, 1100, 1700, 4200];
const CHAT_FINAL = CHAT_STEPS.length - 1;
const CHAT_VISIBLE = [0, 1, 1, 2, 3, 3, 4, 4];

function ChatLoop({ running, reduced }: { running: boolean; reduced: boolean }) {
  const step = useLoop(CHAT_STEPS, running, CHAT_FINAL, reduced);
  const shown = CHAT.slice(0, CHAT_VISIBLE[step]);
  const typing = step === 2 || step === 5;

  return (
    <div className="flex h-full flex-col bg-[#efeae2]">
      <div className="bg-[#f0f2f5]">
        <StatusBar />
        <div className="flex items-center gap-2.5 border-b border-black/5 px-3 pb-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#dfe5e7] text-[13px] font-medium text-neutral-600">MF</div>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-medium text-neutral-900">Maya Fernando</p>
            <p className="text-[11.5px] text-neutral-500">{typing ? "AI agent is typing…" : "Replies by your AI agent"}</p>
          </div>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-hidden px-3 pb-3">
        <p className="mx-auto mb-1 rounded-[6px] bg-white/80 px-2 py-0.5 text-[11px] text-neutral-500">Today</p>
        {shown.map((m, i) => (
          <div key={i} className={cn("max-w-[82%] rounded-[10px] px-2.5 pb-1 pt-1.5 text-[13px] leading-snug text-neutral-900 shadow-[0_1px_0.5px_rgba(0,0,0,0.13)] animate-in fade-in slide-in-from-bottom-1 duration-300", m.me ? "ml-auto rounded-tr-[3px] bg-[#d9fdd3]" : "rounded-tl-[3px] bg-white")}>
            {m.text}
            <span className="ml-2 inline-flex translate-y-0.5 items-center gap-0.5 align-bottom text-[10.5px] text-neutral-500">
              {m.time}{m.me && <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" aria-label="Read" />}
            </span>
          </div>
        ))}
        {typing && (
          <div className="ml-auto flex gap-1 rounded-[10px] rounded-tr-[3px] bg-[#d9fdd3] px-3 py-2.5" aria-hidden>
            {[0, 1, 2].map((d) => <span key={d} className="h-1.5 w-1.5 animate-pulse rounded-full bg-neutral-500/70" style={{ animationDelay: `${d * 200}ms` }} />)}
          </div>
        )}
        <div className="h-[58px] shrink-0">
          {step === CHAT_FINAL && (
            <div className="mt-1 rounded-[10px] border border-black/5 bg-white px-3 py-2.5 animate-in fade-in slide-in-from-bottom-1 duration-300">
              <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-neutral-500"><Check className="h-3.5 w-3.5 text-primary" aria-hidden />Booking confirmed</p>
              <p className="mt-0.5 text-[13px] font-semibold text-neutral-900">Tue 3:00 PM · Haircut & blow-dry</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
