import type { ReactNode } from "react";
import { ChevronDown, Paperclip, Play } from "lucide-react";
import { SETUP_TIME_LABEL } from "@/config/marketing";
import { cn } from "@/lib/utils";
import { FakeQr } from "./FakeQr";
import { Reveal } from "./ui";

type Step = { at: string; title: string; body: string; ui: ReactNode };

const STEPS: Step[] = [
  {
    at: "0:00",
    title: "Tell us about your business",
    body: "Chat with our setup AI or upload your price list. Your services, prices, hours and policies become what the agent knows.",
    ui: (
      <div className="space-y-2 text-[12.5px] leading-snug">
        <p className="max-w-[90%] rounded-[10px] rounded-tl-[3px] bg-neutral-100 px-2.5 py-2 text-neutral-700">What do you offer, and what should customers be able to book?</p>
        <p className="ml-auto max-w-[90%] rounded-[10px] rounded-tr-[3px] bg-neutral-900 px-2.5 py-2 text-white">Hair salon. Cuts, colour and bridal. Open Tue–Sun, 9 to 7.</p>
        <p className="ml-auto inline-flex w-fit items-center gap-1.5 rounded-m-sm border border-neutral-200 px-2 py-1 text-neutral-600"><Paperclip className="h-3 w-3" aria-hidden />price-list.pdf</p>
      </div>
    ),
  },
  {
    at: "~2:00",
    title: "Pick a voice",
    body: "Choose from 30 voices and a default language. Play the samples before you decide.",
    ui: (
      <div className="text-[12.5px]">
        {[["Aoede", "Breezy", true], ["Kore", "Firm", false], ["Puck", "Upbeat", false]].map(([name, tone, sel]) => (
          <div key={name as string} className={cn("flex items-center gap-2.5 rounded-m-sm px-2 py-1.5", sel && "bg-neutral-100")}>
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-neutral-300 bg-white"><Play className="ml-px h-2.5 w-2.5 fill-current text-neutral-700" aria-hidden /></span>
            <span className="font-medium text-neutral-900">{name as string}</span>
            <span className="text-neutral-500">{tone as string}</span>
            {sel && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />}
          </div>
        ))}
        <div className="mt-2 flex items-center justify-between rounded-m-sm border border-neutral-200 px-2.5 py-1.5 text-neutral-700">English <ChevronDown className="h-3.5 w-3.5 text-neutral-500" aria-hidden /></div>
      </div>
    ),
  },
  {
    at: "~4:00",
    title: "Scan the QR code",
    body: "Link your WhatsApp number the way you'd link WhatsApp Web. You keep your number and your phone.",
    ui: (
      <div className="flex items-center gap-3">
        <FakeQr className="h-[76px] w-[76px] shrink-0 rounded-[4px] border border-neutral-200 p-1" />
        <p className="text-[12px] leading-5 text-neutral-500">Open WhatsApp on your phone, then <span className="text-neutral-800">Linked devices</span>.</p>
      </div>
    ),
  },
  {
    at: "Live",
    title: "It starts answering",
    body: "Calls and messages to your number are handled by the agent from this moment.",
    ui: (
      <div className="text-[12.5px]">
        <p className="flex items-center gap-2 font-medium text-neutral-950"><span className="h-2 w-2 rounded-full bg-primary" aria-hidden />Agent is live</p>
        <p className="mt-1.5 text-neutral-500">Answering calls and messages on +1 555-0142</p>
        <div className="mt-3 flex gap-1.5">
          <span className="rounded-full border border-neutral-200 px-2 py-0.5 text-[11.5px] text-neutral-600">Calls on</span>
          <span className="rounded-full border border-neutral-200 px-2 py-0.5 text-[11.5px] text-neutral-600">Messages on</span>
        </div>
      </div>
    ),
  },
];

export function SetupTimeline() {
  return (
    <section id="how" aria-labelledby="how-title" className="border-y border-neutral-200 bg-neutral-50/60">
      <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
        <Reveal className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="how-title" className="text-[30px] font-semibold leading-tight sm:text-[40px]">{SETUP_TIME_LABEL}, start to finish</h2>
          <p className="max-w-[44ch] text-[17px] leading-7 text-neutral-600">No scripts to write and no phone system to install. Three steps, then your agent is answering.</p>
        </Reveal>

        <ol className="relative mt-14 grid grid-cols-1 gap-10 lg:grid-cols-4 lg:gap-6">
          <span className="absolute left-0 right-0 top-[11px] hidden h-px bg-neutral-300 lg:block" aria-hidden />
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 150} className="relative pl-8 lg:pl-0">
              {i < STEPS.length - 1 && <span className="absolute left-[11px] top-6 h-[calc(100%+16px)] w-px bg-neutral-300 lg:hidden" aria-hidden />}
              <div className="flex items-center gap-3">
                <span className={cn("absolute left-0 top-0 h-[23px] w-[23px] rounded-full border-[5px] lg:relative", i === STEPS.length - 1 ? "border-brand-50 bg-primary" : "border-neutral-50 bg-neutral-900")} aria-hidden />
                <span className="text-[13px] font-medium tabular text-neutral-500">{s.at === "Live" ? <span className="text-primary">Live</span> : s.at}</span>
              </div>
              <h3 className="mt-4 text-[17px] font-medium text-neutral-950">{s.title}</h3>
              <p className="mt-2 text-[15px] leading-6 text-neutral-600">{s.body}</p>
              <div className="mt-5 rounded-m-md border border-neutral-200 bg-white p-3.5">{s.ui}</div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
