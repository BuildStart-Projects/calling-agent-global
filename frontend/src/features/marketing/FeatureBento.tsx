import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "./ui";

function Tile({ title, body, children, className, delay }: { title: string; body: string; children?: ReactNode; className?: string; delay?: number }) {
  return (
    <Reveal from="scale" delay={delay} className={cn("flex flex-col rounded-m-lg border border-neutral-200 bg-white p-6", className)}>
      <h3 className="text-[17px] font-medium text-neutral-950">{title}</h3>
      <p className="mt-2 max-w-[48ch] text-[15px] leading-6 text-neutral-600">{body}</p>
      {children && <div className="mt-6 flex flex-1 flex-col justify-end">{children}</div>}
    </Reveal>
  );
}

const SLOTS: { time: string; days: (string | null)[] }[] = [
  { time: "11:00", days: ["Aisha R. · Colour", null, "Ben C. · Cut"] },
  { time: "1:00", days: [null, "Grace K. · Bridal trial", null] },
  { time: "3:00", days: ["Maya F. · Haircut", null, null] },
  { time: "4:30", days: [null, "Omar H. · Beard trim", "Lina H. · Cut"] },
];

function BookingsUi() {
  return (
    <div className="overflow-hidden rounded-m-md border border-neutral-200 text-[12.5px]">
      <div className="grid grid-cols-[52px_repeat(3,minmax(0,1fr))] border-b border-neutral-200 bg-neutral-50 text-neutral-500">
        <span />
        {["Tue", "Wed", "Thu"].map((d) => <span key={d} className="px-2.5 py-2 font-medium">{d}</span>)}
      </div>
      {SLOTS.map((row) => (
        <div key={row.time} className="grid grid-cols-[52px_repeat(3,minmax(0,1fr))] border-b border-neutral-100 last:border-0">
          <span className="px-2.5 py-2.5 tabular text-neutral-500">{row.time}</span>
          {row.days.map((b, i) => {
            const fresh = row.time === "3:00" && i === 0;
            return (
              <span key={i} className="border-l border-neutral-100 p-1">
                {b ? (
                  <span className={cn("block truncate rounded-[6px] px-2 py-1.5", fresh ? "bg-primary text-white" : "bg-neutral-100 text-neutral-700")}>{b}</span>
                ) : (
                  <span className="block px-2 py-1.5 text-neutral-500">Free</span>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function OrderUi() {
  const items: [string, string][] = [["2 × Chicken kottu", "$18.00"], ["1 × Large lime juice", "$6.00"], ["Delivery to 14 Park Road", "$3.00"]];
  return (
    <div className="rounded-m-md border border-neutral-200 p-4 text-[13px]">
      <div className="flex items-baseline justify-between">
        <p className="font-medium text-neutral-950">Order #1042</p>
        <p className="text-[12px] text-neutral-500">via WhatsApp call · 7:15 PM</p>
      </div>
      <dl className="mt-3 space-y-1.5 text-neutral-700">
        {items.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4"><dt>{k}</dt><dd className="tabular">{v}</dd></div>
        ))}
        <div className="flex justify-between gap-4 border-t border-neutral-200 pt-2 font-medium text-neutral-950"><dt>Total</dt><dd className="tabular">$27.00</dd></div>
      </dl>
      <p className="mt-3 rounded-m-sm bg-neutral-50 px-2.5 py-2 text-[12.5px] text-neutral-600">Payment: cash on delivery. Summary sent to the customer on WhatsApp.</p>
    </div>
  );
}

function HandoffUi() {
  return (
    <div className="rounded-m-md border border-neutral-200 bg-neutral-50 p-3.5 text-[12.5px] leading-5">
      <p className="flex items-center justify-between text-neutral-500"><span className="font-medium text-neutral-800">WhatsApp alert</span><span>now</span></p>
      <p className="mt-1.5 text-neutral-700"><span className="font-medium text-neutral-950">Priya Nair</span> wants to speak to a person about a missing item from tonight's order.</p>
      <p className="mt-1.5 text-neutral-500">+1 555-0164 · summary attached</p>
    </div>
  );
}

function LeadUi() {
  const rows: [string, string][] = [["Need", "Catering, about 40 people"], ["Date", "14 Dec"], ["Next step", "Quote by Monday"]];
  return (
    <div className="rounded-m-md border border-neutral-200 p-3.5 text-[12.5px]">
      <p className="flex items-center gap-2 font-medium text-neutral-950"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />New lead · Daniel Okafor</p>
      <dl className="mt-2.5 space-y-1">
        {rows.map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-16 shrink-0 text-neutral-500">{k}</dt><dd className="text-neutral-800">{v}</dd></div>)}
      </dl>
    </div>
  );
}

export function FeatureBento() {
  return (
    <section aria-labelledby="more-title" className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
      <Reveal><h2 id="more-title" className="max-w-[20ch] text-[28px] font-semibold leading-tight sm:text-[34px]">What it does after it picks up</h2></Reveal>
      <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-6">
        <Tile className="md:col-span-4" title="Books appointments" body="It checks your real availability before offering a time, so two customers never get the same slot.">
          <BookingsUi />
        </Tile>
        <Tile className="md:col-span-2" delay={120} title="Tells you when someone wants a person" body="You get a WhatsApp alert with the customer's details and a summary of the conversation, so you can take over.">
          <HandoffUi />
        </Tile>
        <Tile className="md:col-span-2" title="Captures leads" body="Inquiries are qualified and land with you as a lead, with a summary of what the customer is after.">
          <LeadUi />
        </Tile>
        <Tile className="md:col-span-4" delay={120} title="Takes orders" body="Items, totals and delivery fees add up correctly, and the customer gets your payment instructions.">
          <OrderUi />
        </Tile>
        <Tile className="md:col-span-2" title="Speaks your customers' language" body="Set a default language. When a customer switches to another one, the agent follows." />
        <Tile className="md:col-span-2" delay={120} title="Recordings and transcripts" body="Every call is recorded, transcribed and summarised, and you can search them later." />
        <Tile className="md:col-span-2" delay={240} title="Replies to messages too" body="WhatsApp text messages get answers that use your prices, hours and policies." />
      </div>
    </section>
  );
}
