// "Hear it": short call recordings with a seekable waveform and a synced transcript.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, Pause, Play, PhoneIncoming, PhoneOutgoing } from "lucide-react";
import { DEMO_CALLS, type DemoCall } from "@/config/demoCalls";
import { cn } from "@/lib/utils";
import { Reveal } from "./ui";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function CallDemos() {
  const [active, setActive] = useState<string | null>(null);
  return (
    <section id="demo" aria-labelledby="demo-title" className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <Reveal from="left" className="lg:pt-2">
          <h2 id="demo-title" className="text-[30px] font-semibold leading-tight sm:text-[36px]">Listen to it work</h2>
          <p className="mt-4 max-w-[46ch] text-[17px] leading-7 text-neutral-600">
            Three short calls. A customer books a haircut, another orders dinner for delivery, and in the last one the agent
            makes the call itself to confirm an appointment.
          </p>
          <p className="mt-4 max-w-[46ch] text-[15px] leading-7 text-neutral-500">
            These are sample calls voiced with the same AI voices your agent can use. Open a transcript to read along. After each real call you get the recording, the transcript and a short summary in your dashboard.
          </p>
        </Reveal>
        <ul className="flex flex-col gap-3">
          {DEMO_CALLS.map((c, i) => (
            <Reveal as="li" key={c.id} from="right" delay={i * 120}>
              <AudioPlayer call={c} active={active === c.id} onPlay={() => setActive(c.id)} />
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Deterministic bar heights so the waveform looks the same on every render. */
function bars(seed: string, n: number): number[] {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: n }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0;
    const r = (h >>> 16) / 65535;
    const shape = 0.55 + 0.45 * Math.sin((i / n) * Math.PI * 3 + r);
    return Math.max(0.14, Math.min(1, 0.25 + r * 0.5 * shape + 0.25 * shape));
  });
}

function AudioPlayer({ call, active, onPlay }: { call: DemoCall; active: boolean; onPlay: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(call.duration);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const transcriptId = useId();
  const wave = useMemo(() => bars(call.id, 56), [call.id]);

  // Only one recording plays at a time.
  useEffect(() => { if (!active) audio.current?.pause(); }, [active]);

  // Smooth progress while playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => { if (audio.current) setTime(audio.current.currentTime); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const toggle = async () => {
    const a = audio.current;
    if (!a) return;
    if (playing) { a.pause(); return; }
    onPlay();
    setOpen(true);
    try { await a.play(); setFailed(false); } catch { setFailed(true); }
  };
  const seek = (t: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = t;
    setTime(t);
  };

  const progress = duration ? Math.min(1, time / duration) : 0;
  const current = call.transcript.reduce((idx, l, i) => (time >= l.at ? i : idx), -1);
  const DirIcon = call.direction === "outbound" ? PhoneOutgoing : PhoneIncoming;

  return (
    <div className="rounded-m-md border border-neutral-200 bg-white">
      <audio
        ref={audio}
        src={call.src}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setTime(0); }}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onError={() => setFailed(true)}
      />
      <div className="flex items-center gap-4 p-4 sm:p-5">
        <button
          type="button"
          onClick={toggle}
          aria-label={`${playing ? "Pause" : "Play"} ${call.title}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-white transition-colors hover:bg-neutral-800"
          data-cta={`demo-play-${call.id}`}
        >
          {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="truncate text-[15px] font-medium text-neutral-950">{call.title}</h3>
            <span className="shrink-0 text-[13px] tabular text-neutral-500">{playing || time > 0 ? `${fmt(time)} / ` : ""}{fmt(duration)}</span>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-neutral-500"><DirIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />{call.context}</p>
        </div>
      </div>

      <div className="relative mx-4 mb-1 h-9 sm:mx-5">
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.round(duration))}
          step={1}
          value={Math.round(time)}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label={`Seek ${call.title}`}
          aria-valuetext={`${fmt(time)} of ${fmt(duration)}`}
          className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
        />
        <div className="pointer-events-none flex h-full items-center gap-[3px] rounded-[6px] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600" aria-hidden>
          {wave.map((h, i) => (
            <span key={i} className={cn("flex-1 rounded-full transition-colors", (i + 0.5) / wave.length <= progress ? "bg-neutral-900" : "bg-neutral-200")} style={{ height: `${h * 100}%` }} />
          ))}
        </div>
      </div>

      {failed && <p className="px-5 pt-2 text-[13px] text-neutral-500">This recording couldn't be loaded. The transcript is below.</p>}

      <div className="px-2 pb-2 pt-1 sm:px-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={transcriptId}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-1.5 rounded-m-sm px-2 py-2 text-left text-[13px] font-medium text-neutral-600 hover:text-neutral-950"
        >
          <ChevronDown className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180")} aria-hidden />
          {open ? "Hide transcript" : "Show transcript"}
        </button>
        <ol id={transcriptId} hidden={!open} className="space-y-0.5 px-1 pb-2">
          {call.transcript.map((l, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => seek(l.at)}
                className={cn(
                  "grid w-full grid-cols-[44px_72px_1fr] gap-2 rounded-m-sm px-2 py-1.5 text-left text-[13.5px] leading-6 transition-colors hover:bg-neutral-50",
                  i === current && (playing || time > 0) ? "bg-neutral-100 text-neutral-950" : "text-neutral-600",
                )}
                aria-label={`Jump to ${fmt(l.at)}: ${l.text}`}
              >
                <span className="tabular text-neutral-500">{fmt(l.at)}</span>
                <span className={cn("font-medium", l.who === "agent" ? "text-primary" : "text-neutral-800")}>{l.who === "agent" ? "Agent" : "Customer"}</span>
                <span>{l.text}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
