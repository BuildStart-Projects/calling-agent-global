import { Hourglass } from "lucide-react";
import { SETUP_TIME } from "@/config/marketing";
import { FakeQr } from "./FakeQr";
import { Reveal } from "./ui";

const API_ROUTE = [
  "Verify your business with Meta",
  "Sign up with a WhatsApp Business API provider",
  "Get your display name approved",
  "Get each message template approved",
];

export function NoVerification() {
  return (
    <section aria-labelledby="noverify-title" className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
      <Reveal className="max-w-[640px]">
        <h2 id="noverify-title" className="text-[30px] font-semibold leading-tight sm:text-[40px]">No Meta verification. No approval queue.</h2>
        <p className="mt-5 text-[17px] leading-7 text-neutral-600">
          If you've looked into putting an assistant on WhatsApp before, you've probably met the WhatsApp Business API and its
          paperwork. BuildStart connects another way: with the same QR code you scan to use WhatsApp Web.
        </p>
      </Reveal>

      <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Reveal from="left" className="rounded-m-lg border border-neutral-200 bg-neutral-50 p-6 sm:p-8">
          <h3 className="text-[15px] font-medium text-neutral-500">The usual WhatsApp Business API route</h3>
          <ol className="mt-6">
            {API_ROUTE.map((step, i) => (
              <li key={step}>
                <div className="flex items-center gap-3 text-[15px] text-neutral-700">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-neutral-300 text-[12px] tabular text-neutral-500">{i + 1}</span>
                  {step}
                </div>
                <div className="ml-3 flex items-center gap-2 border-l border-dashed border-neutral-300 py-2.5 pl-6 text-[13px] text-neutral-500">
                  <Hourglass className="h-3.5 w-3.5" aria-hidden />Wait
                </div>
              </li>
            ))}
            <li className="flex items-center gap-3 text-[15px] text-neutral-700">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-neutral-300 text-[12px] tabular text-neutral-500">{API_ROUTE.length + 1}</span>
              Then start building the bot
            </li>
          </ol>
        </Reveal>

        <Reveal from="right" delay={120} className="flex flex-col rounded-m-lg border border-neutral-900 bg-white p-6 sm:p-8">
          <h3 className="text-[15px] font-medium text-neutral-950">BuildStart</h3>
          <ol className="mt-6 space-y-5 text-[15px] text-neutral-800">
            {["Open your dashboard", "Scan the QR code with WhatsApp on your phone", "Done. The agent is live on the number you already use"].map((step, i) => (
              <li key={step} className="flex items-center gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[12px] tabular text-white">{i + 1}</span>
                {step}
              </li>
            ))}
          </ol>
          <div className="mt-8 flex items-center gap-5 rounded-m-md border border-neutral-200 p-4 sm:mt-auto">
            <FakeQr className="h-20 w-20 shrink-0" />
            <div className="text-[13px] leading-5 text-neutral-500">
              <p className="font-medium text-neutral-800">WhatsApp → Linked devices → Link a device</p>
              <p className="mt-1">The whole setup takes {SETUP_TIME}.</p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
