// Six made-up agents: every type, local (Sinhala voice) and global (English). Businesses, prices and numbers are invented.
import type { Tables } from "../support/fake-db.ts";
import templates from "./templates.json" with { type: "json" };

export type Skills = { main: string; helpers?: string[] };
const HOURS = { mon: [["09:00", "18:00"]], tue: [["09:00", "18:00"]], wed: [["09:00", "18:00"]], thu: [["09:00", "18:00"]], fri: [["09:00", "18:00"]], sat: [["10:00", "15:00"]] };

type Item = { name: string; price?: number; from?: boolean; minutes?: number; description?: string };
const LINES: Record<string, { business: Record<string, string>; items: Item[]; data: Record<string, unknown>; faqs: Array<[string, string]> }> = {
  sales: {
    business: { name: "Amaya Salon", industry: "hair salon", description: "Hair colour, cuts and bridal styling", address: "12 Lake Road, Kandy" },
    items: [{ name: "Hair colour", price: 9000, minutes: 90, description: "Full colour with a wash" }, { name: "Haircut", price: 2500, minutes: 30 }, { name: "Bridal package", price: 65000, from: true }, { name: "Repair shampoo", price: 3200 }],
    data: {
      hours: HOURS, collect_fields: ["name", "preferred_day"], response_time: "within one hour",
      sales: { who_buys: "Women getting ready for an event", why_they_buy: "They want colour that lasts", hesitations: "Price", next_step: "visit", next_step_how: "Come to the salon" },
      sales_playbook: {
        customer_types: [{ name: "Event guest", how_to_spot: "mentions a wedding or party", problems: ["short on time"], pitch_points: ["colour and wash in one visit"] }],
        discovery_questions: ["Is it for a special day?"], objections: [{ objection: "It's expensive", answer: "The wash is included" }], proof: [], offer: null,
        next_step: { action: "visit", how: "Come to the salon" }, never_say: [],
      },
    },
    faqs: [["Is there parking?", "Yes, behind the salon."]],
  },
  booking: {
    business: { name: "Serene Dental", industry: "dental clinic", description: "Family dentistry", service_area: "Galle" },
    items: [{ name: "Check-up", price: 3500, minutes: 30 }, { name: "Cleaning", price: 6000, minutes: 45, description: "Scaling and polishing" }],
    data: { collect_fields: ["name", "reason_for_visit"], policies: { cancellation: "Tell us a day before" }, emergency_rule: "For heavy bleeding, tell them to go to the nearest hospital" },
    faqs: [["Do you treat children?", "Yes, from three years."]],
  },
  order: {
    business: { name: "Crumb Bakery", industry: "bakery", description: "Cakes and short eats", address: "5 Temple Street, Matara" },
    items: [{ name: "Butter cake 1kg", price: 2400 }, { name: "Chocolate cake 1kg", price: 3600, description: "With cashew" }, { name: "Fish bun", price: 120 }],
    data: { hours: HOURS, collect_fields: ["name", "delivery_time"], policies: { delivery: { enabled: true, areas: "Matara town", fee: 300, free_over: 10000 }, pickup: { enabled: true, address: "5 Temple Street" }, payment_methods: ["cash_on_delivery"], payment_instructions: "Pay in cash when it arrives." } },
    faqs: [["Can you write a name on the cake?", "Yes, at no extra cost."]],
  },
};

const VOICE = {
  enabled_for_local: true, voices: [{ name: "el:hasini", voice_id: "TestVoice1234567890", label: "Hasini" }], default_voice: "el:hasini", fallback_gemini_voice: "Zephyr",
  tts_model: "eleven_v4_turbo", llm: "openai/gpt-6.1-terra", llm_backup: "openai/gpt-6-luna", language: "si", expressive: { speed: 1.1, stability: 0.3, pronunciation_dictionary: { id: "dict", version_id: "v1" } },
};

/** Database rows for one made-up agent. `items`/`data` change its knowledge, `skills` adds agent_skills rows. */
export function agentTables(line: keyof typeof LINES, market: "local" | "global", o: { id?: string; skills?: Skills; data?: Record<string, unknown>; rules?: boolean; items?: Item[] } = {}): Tables {
  const L = LINES[line]!, id = o.id ?? `${line}-${market}`, ws = `ws-${id}`, local = market === "local";
  const language = local ? "si-LK" : "en-US";
  const skills = o.skills ?? { main: line };
  const books = skills.main === "booking" || skills.helpers?.includes("booking");
  const orders = skills.main === "order" || skills.helpers?.includes("order");
  const single = !(skills.helpers?.length);
  const words = (en: string, si: string) => (local ? si : en);
  const cfg = {
    agent_id: id, language, adapt_language: true, persona_style: "friendly", custom_instructions: null, synced_from_calling: true, emoji_level: "light",
    off_topic_reply: words("I can only help with our services.", "මට උදව් කරන්න පුළුවන් අපේ services ගැන විතරයි."), handoff_caller_line: words("Someone will call you shortly.", "අපේ කෙනෙක් ටිකකින් call කරයි."),
  };
  return {
    agents: [{ id, workspace_id: ws, name: "Test agent", status: "live", industry_key: null, calling_enabled: true, messaging_enabled: true, handoff_phone_e164: "+94110000000", wa_status: "connected", engine_session_id: "s1" }],
    agent_skills: [skills.main, ...(skills.helpers ?? [])].map((k, i) => ({ agent_id: id, workspace_id: ws, skill_key: k, role: i ? "helper" : "main", enabled: true, enabled_at: "2026-12-24T00:00:00Z", settings: {} })),
    agent_blueprints: [{ agent_id: id, data: { ...L.data, business: { ...L.business, currency: local ? "LKR" : "USD" }, ...(o.data ?? {}) } }],
    catalog_items: (o.items ?? L.items).map((i, n) => ({
      id: `${id}-i${n}`, agent_id: id, ref: `${line === "order" ? "p" : "s"}${n + 1}`, kind: i.minutes ? "service" : "product", name: i.name, description: i.description ?? null, price_minor: i.price == null ? null : i.price * 100,
      price_from: Boolean(i.from), currency: local ? "LKR" : "USD", duration_minutes: i.minutes ?? null, variants: [], active: true, in_calling: true, in_messaging: true, sort: n, created_at: `2026-12-24T00:00:0${n}Z`,
      bookable: books ? (single || Boolean(i.minutes)) : false, orderable: orders ? (single || !i.minutes) : false,
    })),
    faqs: L.faqs.map(([question, answer], n) => ({ id: `${id}-f${n}`, agent_id: id, question, answer, active: true, in_calling: true, in_messaging: true, sort: n, created_at: `2026-12-24T00:00:0${n}Z` })),
    availability_rules: books && o.rules !== false ? [1, 2, 3, 4, 5].map((weekday) => ({ agent_id: id, weekday, start_time: "10:00:00", end_time: "16:00:00" })) : [],
    booking_settings: books ? [{ agent_id: id, timezone: local ? "Asia/Colombo" : "America/New_York" }] : [],
    channel_configs: [
      { ...cfg, channel: "calling", voice_name: local ? "el:hasini" : "Aoede", greeting: words("Hi, thanks for calling!", "හෙලෝ, කතා කළාට ස්තූතියි!"), callback_greeting: words("Hi, returning your call.", "හෙලෝ, ඔයාගේ call එකට කතා කරන්නේ."), missed_call_message: "Sorry we missed you." },
      { ...cfg, channel: "messaging", welcome_message: words("Hello and welcome!", "ආයුබෝවන්!") },
    ],
    workspaces: [{ id: ws, market, plan_id: "plan", locale: language, timezone: local ? "Asia/Colombo" : "America/New_York", currency: local ? "LKR" : "USD" }],
    plans: [{ id: "plan", limits: { max_call_seconds: 900 } }],
    languages: [{ code: "si-LK", label: "Sinhala" }, { code: "en-US", label: "English (US)" }],
    prompt_templates: structuredClone(templates) as any,
    platform_settings: [{ key: "elevenlabs", value: VOICE }],
    elevenlabs_agents: [], elevenlabs_tools: [], contacts: [], leads: [], bookings: [], orders: [], order_quotes: [], notifications: [],
    local_state: (local ? { [ws]: { active: true, calling_blocked: false, call_seconds_remaining: 6000 } } : {}) as any,
  };
}

export const SIX: Array<[keyof typeof LINES, "local" | "global"]> = [["sales", "local"], ["booking", "local"], ["order", "local"], ["sales", "global"], ["booking", "global"], ["order", "global"]];
