// How the dashboard shows each skill. The rules (combinations, what is required, results) are on the server:
// supabase/functions/_shared/skills. A new skill needs one entry here. See reports/HOW_TO_ADD_A_SKILL.md.
import { CalendarDays, ShoppingBag, Sparkles, Target, type LucideIcon } from "lucide-react";
import type { CardId } from "@/features/knowledge/cards";

export type SkillMeta = {
  key: string;
  name: string;
  icon: LucideIcon;
  /** Step 1: the large card ("What should your agent mainly do?"). Null: can't be the main skill. */
  main: { title: string; promise: string; examples: string; aim: string } | null;
  /** Step 1: "She can also…". Null: can't be a helper. */
  helper: { title: string; example: string } | null;
  /** As the main skill, which helpers it can have (checked by the server too). */
  helpersAllowed: string[];
  /** The add-skill flow: what she'll do, with a short piece of a call. */
  does: string;
  callExample: Array<{ who: "caller" | "agent"; text: string }>;
  /** Its cards under "What she knows", in order. */
  cards: CardId[];
  /** Its list in the left menu. */
  results: { to: string; label: string };
};

export const SKILLS: SkillMeta[] = [
  {
    key: "sales", name: "Sales", icon: Target,
    main: { title: "Sell", promise: "Turns callers into customers", examples: "Courses · Property · Services", aim: "She'll find out what each caller needs, answer their doubts and take them to the next step." },
    helper: null, helpersAllowed: ["booking", "order"],
    does: "She finds out what callers need, answers their doubts and takes them to the next step.",
    callExample: [{ who: "caller", text: "Is this course right for my son?" }, { who: "agent", text: "How old is he? Then I can tell you which class fits him." }],
    cards: ["items", "next_step", "customers", "playbook", "discount", "collect"],
    results: { to: "/app/leads", label: "Leads" },
  },
  {
    key: "booking", name: "Bookings", icon: CalendarDays,
    main: { title: "Take bookings", promise: "Books visits into your calendar", examples: "Salons · Clinics · Home visits", aim: "She'll aim to book a visit on every call." },
    helper: { title: "Book a visit during the call", example: "A lead wants to come in on Saturday" }, helpersAllowed: ["order"],
    does: "When a caller wants to come in, she finds a free time in your calendar and books it.",
    callExample: [{ who: "caller", text: "Can I come on Saturday?" }, { who: "agent", text: "Yes. Ten in the morning or two in the afternoon are free. Which one suits you?" }],
    cards: ["items", "booking_hours", "days_off", "booking_rules", "collect"],
    results: { to: "/app/bookings", label: "Bookings" },
  },
  {
    key: "order", name: "Orders", icon: ShoppingBag,
    main: { title: "Take orders", promise: "Takes complete, priced orders", examples: "Food · Flowers · Shops", aim: "She'll aim to take a complete order on every call." },
    helper: { title: "Take an order during the call", example: "A caller wants to buy right now" }, helpersAllowed: ["booking"],
    does: "When a caller wants to buy, she takes the order, works out the total and confirms the details.",
    callExample: [{ who: "caller", text: "I want two chocolate cakes." }, { who: "agent", text: "Two chocolate cakes, that's nine thousand. Delivery or pickup?" }],
    cards: ["items", "delivery", "payments", "collect"],
    results: { to: "/app/orders", label: "Orders" },
  },
];

const UNKNOWN: Omit<SkillMeta, "key" | "name"> = { icon: Sparkles, main: null, helper: null, helpersAllowed: [], does: "", callExample: [], cards: [], results: { to: "/app/leads", label: "Leads" } };
/** A skill the server knows but this version of the dashboard doesn't yet still gets a box and a name. */
export const skillMeta = (key: string): SkillMeta => SKILLS.find((s) => s.key === key) ?? { ...UNKNOWN, key, name: key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ") };

/** Skills that can be added next to this main skill. */
export const helpersFor = (main: string) => SKILLS.filter((s) => s.helper && skillMeta(main).helpersAllowed.includes(s.key));
