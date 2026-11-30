// The main differentiator: it answers WhatsApp calls (inbound) and makes them (outbound campaigns).
import { useState } from "react";
import { Clock, FileSpreadsheet, FileText, Image as ImageIcon, PhoneIncoming, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Reveal } from "./ui";

/* ───────────────────────────── inbound ───────────────────────────── */

type Outcome = "Booked" | "Order" | "Lead" | "Handoff";
const OUTCOME_DOT: Record<Outcome, string> = {
  Booked: "bg-primary",
  Order: "bg-sky-600",
  Lead: "bg-amber-500",
  Handoff: "bg-rose-500",
};

const CALLS: { name: string; initials: string; time: string; dur: string; outcome: Outcome; summary: string }[] = [
  { name: "Maya Fernando", initials: "MF", time: "7:42 PM", dur: "1:52", outcome: "Booked", summary: "Table for 4 on Friday at 7:30 PM. Asked for a window seat." },
  { name: "+1 555-0178", initials: "#", time: "7:15 PM", dur: "2:36", outcome: "Order", summary: "2× chicken kottu, 1× lime juice for delivery to 14 Park Road. $27.00, cash on delivery." },
  { name: "Daniel Okafor", initials: "DO", time: "5:02 PM", dur: "0:58", outcome: "Lead", summary: "Catering for about 40 people on 14 Dec. Wants a quote by Monday." },
  { name: "Priya Nair", initials: "PN", time: "3:47 PM", dur: "0:41", outcome: "Handoff", summary: "Asked for the manager about a missing item. Alert sent to you on WhatsApp." },
  { name: "Tomás Rivera", initials: "TR", time: "1:30 PM", dur: "1:10", outcome: "Booked", summary: "Table for 2 tonight at 8:00 PM." },
];

function CallLog() {
  const [filter, setFilter] = useState<Outcome | "All">("All");
  const rows = CALLS.filter((c) => filter === "All" || c.outcome === filter);
  return (
    <div className="overflow-hidden rounded-m-lg border border-neutral-200 bg-white shadow-mock">
      <div className="flex items-center gap-3 border-b border-neutral-200 px-4 py-3">
        <p className="text-sm font-medium text-neutral-950">Calls</p>
        <span className="text-[13px] text-neutral-500">Today</span>
        <div className="ml-auto hidden h-8 w-44 items-center gap-2 rounded-m-sm border border-neutral-200 px-2.5 text-[13px] text-neutral-500 sm:flex" aria-hidden>
          <Search className="h-3.5 w-3.5" />Search calls
        </div>
      </div>
      <div className="flex gap-1.5 overflow-x-auto border-b border-neutral-100 px-4 py-2.5" role="group" aria-label="Filter sample calls by outcome">
        {(["All", "Booked", "Order", "Lead", "Handoff"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn("h-7 shrink-0 rounded-full border px-3 text-[12.5px] transition-colors", filter === f ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-600 hover:border-neutral-300")}
          >
            {f}
          </button>
        ))}
      </div>
      <ul className="min-h-[338px] divide-y divide-neutral-100">
        {rows.map((c) => (
          <li key={c.name + c.time} className="flex gap-3 px-4 py-3.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[11.5px] font-medium text-neutral-600" aria-hidden>{c.initials}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-[13.5px] font-medium text-neutral-950">{c.name}</p>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-200 px-2 py-px text-[11.5px] text-neutral-700">
                  <span className={cn("h-1.5 w-1.5 rounded-full", OUTCOME_DOT[c.outcome])} aria-hidden />{c.outcome}
                </span>
                <span className="ml-auto shrink-0 text-[12px] tabular text-neutral-500">{c.time} · {c.dur}</span>
              </div>
              <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-neutral-600 sm:line-clamp-1">{c.summary}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────────────────────── outbound ───────────────────────────── */

type Status = { kind: "calling" } | { kind: "booked"; when: string } | { kind: "retry"; when: string } | { kind: "optout" } | { kind: "queued" };
type Campaign = { chip: string; name: string; called: number; total: number; booked: number; noAnswer: number; optedOut: number; contacts: { name: string; status: Status }[] };

const CAMPAIGNS: Campaign[] = [
  {
    chip: "Everyone who inquired yesterday", name: "Follow up: yesterday's inquiries", called: 9, total: 14, booked: 4, noAnswer: 3, optedOut: 0,
    contacts: [
      { name: "Hannah Lee", status: { kind: "calling" } },
      { name: "Omar Haddad", status: { kind: "booked", when: "Wed 11:00 AM" } },
      { name: "Grace Kim", status: { kind: "retry", when: "4:00 PM" } },
      { name: "Arjun Patel", status: { kind: "booked", when: "Thu 2:30 PM" } },
      { name: "Elena Petrova", status: { kind: "queued" } },
    ],
  },
  {
    chip: "Missed callers", name: "Call back: missed calls", called: 5, total: 7, booked: 2, noAnswer: 1, optedOut: 0,
    contacts: [
      { name: "+1 555-0191", status: { kind: "booked", when: "Today 5:30 PM" } },
      { name: "Noah Williams", status: { kind: "calling" } },
      { name: "Fatima Zahra", status: { kind: "retry", when: "3:15 PM" } },
      { name: "Chen Wei", status: { kind: "booked", when: "Sat 10:00 AM" } },
      { name: "Lucas Martin", status: { kind: "queued" } },
    ],
  },
  {
    chip: "Tomorrow's bookings", name: "Reminders: tomorrow's appointments", called: 11, total: 16, booked: 9, noAnswer: 2, optedOut: 0,
    contacts: [
      { name: "Daniel Okafor", status: { kind: "booked", when: "moved to 3:30 PM" } },
      { name: "Aisha Rahman", status: { kind: "booked", when: "confirmed 10:00 AM" } },
      { name: "Ben Carter", status: { kind: "calling" } },
      { name: "Mei Tanaka", status: { kind: "retry", when: "1:45 PM" } },
      { name: "Sara Ali", status: { kind: "queued" } },
    ],
  },
  {
    chip: "Win back old customers", name: "Win back: no visit in 3 months", called: 64, total: 100, booked: 18, noAnswer: 21, optedOut: 3,
    contacts: [
      { name: "Amara Silva", status: { kind: "calling" } },
      { name: "Kevin Brooks", status: { kind: "booked", when: "Thu 10:00 AM" } },
      { name: "Lina Haddad", status: { kind: "retry", when: "2:30 PM" } },
      { name: "Ravi Menon", status: { kind: "optout" } },
      { name: "Sofia Rossi", status: { kind: "booked", when: "Fri 4:15 PM" } },
    ],
  },
];

function StatusTag({ s }: { s: Status }) {
  switch (s.kind) {
    case "calling":
      return <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-neutral-950"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" aria-hidden />Calling…</span>;
    case "booked":
      return <span className="inline-flex items-center gap-1.5 text-[12.5px] text-neutral-700"><span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />Booked · {s.when}</span>;
    case "retry":
      return <span className="inline-flex items-center gap-1.5 text-[12.5px] text-neutral-500"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />No answer · retry {s.when}</span>;
    case "optout":
      return <span className="inline-flex items-center gap-1.5 text-[12.5px] text-neutral-500"><span className="h-1.5 w-1.5 rounded-full bg-neutral-300" aria-hidden />Opted out</span>;
    default:
      return <span className="text-[12.5px] text-neutral-500">Queued</span>;
  }
}

function CampaignBoard() {
  const [idx, setIdx] = useState(3);
  const c = CAMPAIGNS[idx];
  const pct = Math.round((c.called / c.total) * 100);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Start from a segment">
        {CAMPAIGNS.map((x, i) => (
          <button
            key={x.chip}
            type="button"
            aria-pressed={i === idx}
            onClick={() => setIdx(i)}
            className={cn("h-8 rounded-full border px-3.5 text-[13px] transition-colors", i === idx ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300")}
            data-cta={`segment-${i}`}
          >
            {x.chip}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-m-lg border border-neutral-200 bg-white shadow-mock" aria-live="polite">
        <div className="border-b border-neutral-200 px-4 py-3.5">
          <div className="flex items-start gap-3">
            <p className="min-w-0 flex-1 text-sm font-medium leading-5 text-neutral-950">{c.name}</p>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-50 px-2 py-0.5 text-[11.5px] font-medium text-brand-700"><span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />Running</span>
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-neutral-500"><Clock className="h-3.5 w-3.5" aria-hidden />Calls between 10:00 AM and 6:00 PM · Retries on</p>
        </div>
        <div className="px-4 py-4">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-medium text-neutral-950"><span className="tabular">{c.called}</span> / <span className="tabular">{c.total}</span> called</span>
            <span className="tabular text-neutral-500">{pct}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100" role="progressbar" aria-valuemin={0} aria-valuemax={c.total} aria-valuenow={c.called} aria-label="Campaign progress">
            <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 text-[12px]">
            {[["Booked", c.booked], ["No answer", c.noAnswer], ["Opted out", c.optedOut]].map(([k, v]) => (
              <div key={k as string} className="rounded-m-sm bg-neutral-50 px-2.5 py-2">
                <dt className="text-neutral-500">{k}</dt>
                <dd className="mt-0.5 text-[15px] font-medium tabular text-neutral-950">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <ul className="divide-y divide-neutral-100 border-t border-neutral-100">
          {c.contacts.map((p) => (
            <li key={p.name} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="truncate text-[13.5px] text-neutral-900">{p.name}</span>
              <StatusTag s={p.status} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ───────────────────────────── section ───────────────────────────── */

export function CallsBothWays() {
  return (
    <section id="features" aria-labelledby="inbound-title" className="border-t border-neutral-200 bg-neutral-50/60">
      <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16">
          <Reveal from="left">
            <h2 id="inbound-title" className="text-[30px] font-semibold leading-tight sm:text-[40px]">Every WhatsApp call gets picked up</h2>
            <p className="mt-5 max-w-[52ch] text-[17px] leading-7 text-neutral-600">
              Day or night, the agent answers in a natural voice. Pick one of 30 voices and a default language. If the caller
              switches language, so does the agent.
            </p>
            <p className="mt-4 max-w-[52ch] text-[17px] leading-7 text-neutral-600">
              Every call is recorded, transcribed, summarised and searchable, with the outcome tagged so you can see at a glance
              who booked, who ordered and who wants a call back.
            </p>
            <p className="mt-7 inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3.5 py-1.5 text-[13px] text-neutral-600">
              <PhoneIncoming className="h-3.5 w-3.5 text-primary" aria-hidden />
              Most WhatsApp bots only handle text. This one answers the phone.
            </p>
          </Reveal>
          <Reveal from="scale" delay={120}><CallLog /></Reveal>
        </div>

        <div id="campaigns" className="mt-24 grid grid-cols-1 scroll-mt-20 items-center gap-12 lg:mt-32 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
          <Reveal from="scale" delay={120} className="order-2 lg:order-1"><CampaignBoard /></Reveal>
          <Reveal from="right" className="order-1 lg:order-2">
            <h2 className="text-[30px] font-semibold leading-tight sm:text-[40px]">Then it calls your customers for you</h2>
            <p className="mt-5 max-w-[50ch] text-[17px] leading-7 text-neutral-600">
              Give it a list and it works through the calls on WhatsApp: booking people in, confirming appointments and asking old
              customers back. When it's done you get a short report on how each call went.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-2 text-[13px] text-neutral-600">
              <span className="text-neutral-500">Import from</span>
              {[[FileSpreadsheet, "Excel"], [FileText, "PDF"], [ImageIcon, "a photo of a list"]].map(([Icon, label]) => {
                const I = Icon as typeof FileText;
                return <span key={label as string} className="inline-flex items-center gap-1.5 rounded-m-sm border border-neutral-200 bg-white px-2.5 py-1"><I className="h-3.5 w-3.5 text-neutral-500" aria-hidden />{label as string}</span>;
              })}
            </div>
            <ul className="mt-6 space-y-2.5 text-[15px] leading-6 text-neutral-700">
              <li>It only calls inside the hours you choose.</li>
              <li>Unanswered calls are retried, and anyone who opts out isn't called again.</li>
              <li>You watch progress live while the campaign runs.</li>
            </ul>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
