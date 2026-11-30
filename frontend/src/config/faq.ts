// Landing page FAQ. Also read at build time (plugins/site.ts) to emit FAQPage JSON-LD, so keep it free of
// browser APIs and `import.meta.env`.
import { SETUP_TIME } from "./marketing";

export type FaqItem = {
  q: string;
  a: string;
  /** Optional link appended after the answer. */
  link?: { href: string; label: string };
  /** Placeholder answer that still needs the founder's input. Excluded from FAQPage JSON-LD until filled. */
  todo?: boolean;
};

export const FAQ: FaqItem[] = [
  {
    q: "Do I need Meta / WhatsApp Business API verification?",
    a: `No. You connect by scanning a QR code in your dashboard, the same way you link WhatsApp Web. There's no Meta business verification, no WhatsApp Business API application and no waiting for approval. The whole setup takes ${SETUP_TIME}.`,
  },
  {
    q: "Do I keep my own WhatsApp number?",
    a: "Yes. You link your existing WhatsApp or WhatsApp Business number by scanning a QR code, just like WhatsApp Web.",
  },
  {
    q: "How do WhatsApp voice calls work with the agent?",
    a: "Once your number is linked, the agent picks up incoming WhatsApp voice calls day and night and talks with the caller in a natural voice. You choose one of 30 voices and a default language, and it switches language when the customer does. Every call is recorded, transcribed, summarised and searchable in your dashboard.",
  },
  {
    q: "Can the agent make outbound calls?",
    a: "Yes. With campaigns, the agent calls a list of customers on WhatsApp. Import numbers from Excel, a PDF or even a photo, or pick a segment such as everyone who inquired yesterday, missed callers, tomorrow's bookings or old customers you'd like to win back. It only calls inside the hours you choose, handles retries and opt-outs, and shows live progress. It books people in and reports how each call went.",
  },
  {
    q: "Does my phone need to stay on?",
    a: "Your phone should come online at least every few days so the link stays active. Calls and messages are handled by your AI agent in the meantime.",
  },
  {
    q: "What languages does it speak?",
    a: "Many. Pick a default language and it adapts when a customer speaks another one.",
  },
  {
    q: "What if a customer wants a real person?",
    a: "Your agent sends you a WhatsApp alert with the customer's details and a summary so you can take over.",
  },
  {
    q: "Will it make things up?",
    a: "No. It only uses the information you give it. Prices, totals and available times come straight from your data.",
  },
  {
    // TODO(founder): add the exact credit conversion (e.g. how many credits a call minute or a message uses).
    q: "What is a credit?",
    a: "Credits are how usage is counted on BuildStart. Calls, messages and other AI work use credits, and your Usage page shows how many each agent has used.",
    todo: true,
  },
  {
    // TODO(founder): write a short, specific answer about storage, encryption, access and recording retention.
    q: "Is my customers' data safe?",
    a: "Our Privacy Policy explains what data we collect, how we use it and how we protect it.",
    link: { href: "/privacy", label: "Read the Privacy Policy" },
    todo: true,
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. Plans are monthly and you can cancel from your billing page at any time.",
  },
];
