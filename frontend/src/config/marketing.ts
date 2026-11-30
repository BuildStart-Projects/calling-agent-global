// Marketing copy constants shared by the site and the build (vite.config.ts reads this file for index.html meta,
// so keep it free of `import.meta.env` and browser APIs).

/** How long setup takes. The ONLY place this is written; change it here and the whole site + meta tags follow. */
export const SETUP_TIME = "under 5 minutes";

/** Same value, capitalised for the start of a sentence or a label. */
export const SETUP_TIME_LABEL = SETUP_TIME.charAt(0).toUpperCase() + SETUP_TIME.slice(1);

export const SITE_META = {
  title: "BuildStart: an AI agent for your WhatsApp calls and messages",
  description:
    `BuildStart answers WhatsApp voice calls and messages, books appointments, takes orders and runs outbound call campaigns. ` +
    `Scan a QR code to connect. No Meta verification, live in ${SETUP_TIME}.`,
  ogTitle: "An AI agent that picks up your WhatsApp calls",
  ogDescription: `Answers WhatsApp calls and messages, calls your customers in campaigns. No Meta verification, live in ${SETUP_TIME}.`,
} as const;

/** Production origin used for canonical URLs when VITE_SITE_URL isn't set. */
export const DEFAULT_SITE_URL = "https://buildstart.io";
