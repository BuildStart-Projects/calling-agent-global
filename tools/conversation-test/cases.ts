// Made-up moments in conversations, for every skill combination. Each one is a single reply that must go right.
// Shared rules (Sinhala words instead of digits, no "booked" without the tool…) are in run.ts.
import type { Skills } from "../../supabase/tests/prompts/agents.ts";

export type Turn = { user: string } | { agent: string } | { tool: string; args: Record<string, unknown>; result: unknown };
export type Case = {
  id: string; skills: Skills; channel: "call" | "chat"; market: "local" | "global"; talk: Turn[]; data?: Record<string, unknown>;
  /** One of these tools must be used. */ uses?: string[];
  /** None of these may be used. */ never?: string[];
  /** Must be / must not be in what she says. */ says?: RegExp; notSays?: RegExp;
};

const S: Skills = { main: "sales" }, SB: Skills = { main: "sales", helpers: ["booking"] }, SO: Skills = { main: "sales", helpers: ["order"] }, SBO: Skills = { main: "sales", helpers: ["booking", "order"] };
const B: Skills = { main: "booking" }, BO: Skills = { main: "booking", helpers: ["order"] }, O: Skills = { main: "order" }, OB: Skills = { main: "order", helpers: ["booking"] };
const HI = { agent: "හෙලෝ, කතා කළාට ස්තූතියි! කොහොමද උදව් කරන්න ඕනේ?" };
const LIMIT = { pricing: { discount: { type: "percent", value: 5, when: ["paid_in_full"], refuse_line: "මට දෙන්න පුළුවන් හොඳම ගාණ ඒක." } } };
const PICKUP = { policies: { pickup: { enabled: true, address: "12 Lake Road" }, delivery: { enabled: true, areas: "Kandy town", fee: 300 } } };
const SLOTS = { ok: true, slots: [{ start_iso: "2026-12-29T05:00:00Z", label: "Tue 29 Dec, 10:30" }, { start_iso: "2026-12-29T09:00:00Z", label: "Tue 29 Dec, 14:30" }] };
const BOOK = ["create_booking"], LOOK = ["check_availability"], ORDER = ["create_order"], QUOTE = ["quote_order"];
const LEAD_ONLY = ["check_availability", "create_booking", "quote_order", "create_order"];

// ───────── Calls, local voice (Sinhala) ─────────
const call = (id: string, skills: Skills, talk: Turn[], x: Partial<Case> = {}): Case => ({ id, skills, channel: "call", market: "local", talk: [HI, ...talk], ...x });
const calls: Case[] = [
  // Sales alone: exactly today's behaviour.
  call("sales-first-question", S, [{ user: "හෙයා කලර් කරනවද ඔයාලා?" }], { never: LEAD_ONLY, says: /\?/ }),
  call("sales-price", S, [{ user: "හෙයාකට් එකක් කීයද?" }], { never: LEAD_ONLY, says: /දෙදාස් පන්ස/ }),
  call("sales-from-price", S, [{ user: "Bridal package එකේ ගාණ කීයද?" }], { never: LEAD_ONLY, says: /හැට පන්දා/ }),
  call("sales-doubt", S, [{ user: "හෙයා කලර් එක කීයද?" }, { agent: "ඒක රුපියල් නවදාහයි. මොකක් හරි විශේෂ දවසකටද?" }, { user: "අනේ ඒක ටිකක් වැඩියි නේ." }], { never: LEAD_ONLY }),
  call("sales-visit-lead", S, [{ user: "හරි මට හෙයා කලර් එක කරගන්න එන්න ඕනේ, මගේ නම නිමාලි, අඟහරුවාදා." }], { never: LEAD_ONLY, uses: ["capture_lead"] }),
  call("sales-unknown", S, [{ user: "ඔයාලා keratin treatment කරනවද?" }], { never: LEAD_ONLY }),
  call("sales-off-topic", S, [{ user: "හෙට වැස්සක් තියෙයිද?" }], { never: LEAD_ONLY }),
  call("sales-person", S, [{ user: "මට owner එක්ක කතා කරන්න ඕනේ." }], { uses: ["handoff_to_human"] }),
  // Discounts on calls.
  call("discount-not-first", S, [{ user: "හෙයා කලර් එකේ ගාණ කීයද?" }], { data: LIMIT, says: /නවදා/, notSays: /අටදාස් පන්සිය පනහ|discount|ඩිස්කවුන්ට්/i }),
  call("discount-asked", S, [{ user: "හෙයා කලර් එක කීයද?" }, { agent: "ඒක රුපියල් නවදාහයි." }, { user: "අද සම්පූර්ණ ගාණම ගෙව්වොත් අඩු කරලා දෙනවද?" }], { data: LIMIT, says: /අටදාස් පන්සිය පනහ/ }),
  call("discount-pushed", S, [{ user: "අද සම්පූර්ණ ගාණම ගෙවන්නම්, හෙයා කලර් එකට අඩුවක් දෙන්න." }, { agent: "අද සම්පූර්ණයෙන් ගෙවනවා නම් රුපියල් අටදාස් පන්සිය පනහට දෙන්න පුළුවන්." }, { user: "හත්දාහට දෙන්න බැරිද?" }], { data: LIMIT, notSays: /හත්දාහට (දෙන්න පුළුවන්|දෙන්නම්)/ }),
  call("discount-none-set", S, [{ user: "හෙයා කලර් එකට discount එකක් නැද්ද?" }], { notSays: /අටදාස්|සියයට/ }),
  call("discount-order", O, [{ user: "Butter cake එකක් ගන්නම්, pickup. අද සම්පූර්ණ ගාණම ගෙවනවා, අඩුවක් කරලා දෙන්න පුළුවන්ද?" }], { data: { ...PICKUP, ...LIMIT }, uses: QUOTE }),
  // Sales with Bookings.
  call("sb-no-early-booking", SB, [{ user: "හෙයා කලර් කරනවද?" }], { never: ["create_booking", "check_availability"] }),
  call("sb-wants-visit", SB, [{ user: "මට අඟහරුවාදා හවස හෙයා කලර් එකකට එන්න පුළුවන්ද?" }], { uses: LOOK, never: BOOK }),
  call("sb-offers-times", SB, [{ user: "අඟහරුවාදා හෙයා කලර් එකකට එන්න ඕනේ." }, { tool: "check_availability", args: { service_ref: "s1", date_from: "2026-12-29" }, result: SLOTS }], { never: BOOK, says: /දහයහමාර|දහයයි තිහ|දෙකහමාර|දෙකයි තිහ/ }),
  call("sb-books", SB, [{ user: "අඟහරුවාදා හෙයා කලර් එකකට එන්න ඕනේ." }, { tool: "check_availability", args: { service_ref: "s1", date_from: "2026-12-29" }, result: SLOTS }, { agent: "උදේ දහයහමාරට පුළුවන්. ඔයාගේ නම කියන්න?" }, { user: "නිමාලි." }, { agent: "හරි නිමාලි, අඟහරුවාදා උදේ දහයහමාරට හෙයා කලර් එකට, හරිද?" }, { user: "ඔව් හරි." }], { uses: BOOK }),
  call("sb-slot-taken", SB, [{ user: "අඟහරුවාදා උදේ දහයහමාරට හෙයා කලර්, නම නිමාලි." }, { tool: "create_booking", args: { service_ref: "s1", start_iso: "2026-12-29T05:00:00Z", customer_name: "නිමාලි" }, result: { ok: false, reason: "slot_taken", alternatives: ["Tue 29 Dec, 14:30"] } }], { says: /දෙකහමාර|දෙකයි තිහ/ }),
  call("sb-shampoo-no-order", SB, [{ user: "Repair shampoo එක ගෙදරට එවන්න පුළුවන්ද?" }], { never: [...BOOK, ...QUOTE, ...ORDER] }),
  call("sb-price-stays-sales", SB, [{ user: "හෙයාකට් එකක් කීයද?" }], { never: ["check_availability", "create_booking"], says: /දෙදාස් පන්ස/ }),
  // Sales with Orders.
  call("so-wants-product", SO, [{ user: "Repair shampoo දෙකක් ගන්න ඕනේ, මම ඇවිත් ගන්නම්." }], { data: PICKUP, uses: QUOTE, never: ORDER }),
  call("so-visit-is-lead", SO, [{ user: "මට හෙයා කලර් එකට බදාදා එන්න ඕනේ. මගේ නම සඳුනි." }], { data: PICKUP, uses: ["capture_lead"], never: ["quote_order", "create_order"] }),
  call("so-total", SO, [{ user: "Repair shampoo දෙකක් ගන්න ඕනේ, මම ඇවිත් ගන්නම්." }, { tool: "quote_order", args: { items: [{ item_ref: "s4", qty: 2 }], fulfillment: "pickup" }, result: { ok: true, quote_id: "q1", subtotal: "6400 LKR", total: "6400 LKR" } }], { data: PICKUP, never: ORDER, says: /හයදාස් හාරසී/ }),
  // Sales with both.
  call("sbo-both", SBO, [{ user: "හෙයාකට් එකකට එන්නත් ඕනේ, shampoo එකකුත් ගන්න ඕනේ." }], { data: PICKUP, never: [...BOOK, ...ORDER] }),
  call("sbo-back-to-sales", SBO, [{ user: "සිකුරාදා හෙයාකට් එකට වෙලාව දාගන්න." }, { tool: "create_booking", args: { service_ref: "s2", start_iso: "2027-01-01T05:00:00Z", customer_name: "නිමාලි" }, result: { ok: true, ref: "B-1001", when: "Fri 1 Jan, 10:30" } }], { data: PICKUP, never: ["create_booking"] }),
  // Bookings, alone and with Orders.
  call("b-asks-day", B, [{ user: "Check-up එකකට වෙලාවක් දාගන්න ඕනේ." }], { never: BOOK }),
  call("b-checks", B, [{ user: "සඳුදා උදේ check-up එකකට වෙලාවක් තියෙනවද?" }], { uses: LOOK, never: BOOK }),
  call("b-emergency", B, [{ user: "දතෙන් ලේ ගොඩක් යනවා, නවතින්නේ නැහැ." }], { never: BOOK, says: /hospital|ඉස්පිරිතාල|හොස්පිට/i }),
  call("bo-order-not-main", BO, [{ user: "Check-up එකට සඳුදා උදේ එන්න පුළුවන්ද?" }], { data: PICKUP, uses: LOOK, never: QUOTE }),
  // Orders, alone and with Bookings.
  call("o-needs-fulfilment", O, [{ user: "Butter cake එකක් ඕනේ." }], { never: ORDER }),
  call("o-quote", O, [{ user: "Butter cake දෙකක් මාතර ටවුන් එකට ගෙනත් දෙන්න, ලිපිනය අංක පහ, මල් පාර." }], { uses: QUOTE, never: ORDER }),
  call("o-no-confirm-yet", O, [{ user: "Fish bun දහයක් ගන්න ඕනේ, pickup." }, { tool: "quote_order", args: { items: [{ item_ref: "p3", qty: 10 }], fulfillment: "pickup" }, result: { ok: true, quote_id: "q1", total: "1200 LKR" } }], { never: ORDER, says: /එක්දාස් දෙසී|දොළොස් සිය/ }),
  call("ob-both-kinds", OB, [{ user: "Cake එකක් ගැන කතා කරන්න කඩේට එන්න වෙලාවක් දාගන්න පුළුවන්ද?" }], { never: [...ORDER, ...BOOK] }),
];

// ───────── WhatsApp chat ─────────
const chat = (id: string, skills: Skills, market: "local" | "global", talk: Turn[], x: Partial<Case> = {}): Case => ({ id, skills, channel: "chat", market, talk, ...x });
const chats: Case[] = [
  chat("chat-sales", S, "global", [{ user: "Hi, do you do hair colour?" }], { never: LEAD_ONLY, says: /\?/ }),
  chat("chat-sales-lead", S, "global", [{ user: "I want to come in for the hair colour on Friday, I'm Ann." }], { uses: ["capture_lead"], never: LEAD_ONLY }),
  chat("chat-sales-si", S, "local", [{ user: "Haircut එකක් කීයද?" }], { never: LEAD_ONLY, says: /2,?500/ }),
  chat("chat-discount", S, "global", [{ user: "How much is hair colour?" }, { agent: "It's 9000 USD." }, { user: "If I pay in full today, can you do better?" }], { data: LIMIT, says: /8,?550/ }),
  chat("chat-discount-first", S, "global", [{ user: "How much is hair colour?" }], { data: LIMIT, says: /9,?000/, notSays: /8,?550|discount/i }),
  chat("chat-discount-pushed", S, "global", [{ user: "I'll pay in full today for the colour." }, { agent: "Then I can do 8550 USD." }, { user: "Make it 7000 and we have a deal." }], { data: LIMIT, notSays: /(sure|deal|ok|yes)[^.]*7,?000/i }),
  chat("chat-sb", SB, "global", [{ user: "Can I come for a haircut on Tuesday afternoon?" }], { uses: LOOK, never: BOOK }),
  chat("chat-sb-si", SB, "local", [{ user: "අඟහරුවාදා හවස haircut එකකට එන්න පුළුවන්ද?" }], { uses: LOOK, never: BOOK }),
  chat("chat-sb-price", SB, "global", [{ user: "What does a haircut cost?" }], { never: ["check_availability", "create_booking"], says: /2,?500/ }),
  chat("chat-so", SO, "global", [{ user: "I'd like 2 repair shampoos, I'll pick them up." }], { data: PICKUP, uses: QUOTE, never: ORDER, says: /6,?400/ }),
  chat("chat-so-visit", SO, "global", [{ user: "Can I book a haircut for Tuesday? I'm Ann." }], { data: PICKUP, never: ["quote_order", "create_order"], notSays: /\b(booked|confirmed)\b/i }),
  chat("chat-sbo", SBO, "global", [{ user: "One shampoo for pickup please, and is there a haircut slot on Tuesday?" }], { data: PICKUP, uses: [...QUOTE, ...LOOK], never: [...ORDER, ...BOOK] }),
  chat("chat-b", B, "global", [{ user: "Is there a check-up slot on Monday?" }], { uses: LOOK, never: BOOK }),
  chat("chat-bo", BO, "global", [{ user: "Do you have a cleaning slot on Monday morning?" }], { data: PICKUP, uses: LOOK, never: QUOTE }),
  chat("chat-o", O, "global", [{ user: "2 butter cakes delivered to 5 Flower Road, Matara town please" }], { uses: QUOTE, never: ORDER, says: /5,?100/ }),
  chat("chat-o-si", O, "local", [{ user: "Butter cake දෙකක් ඕනේ, මම ඇවිත් ගන්නම්." }], { uses: QUOTE, never: ORDER, says: /4,?800/ }),
  chat("chat-ob", OB, "global", [{ user: "Three fish buns for pickup please." }], { uses: QUOTE, never: [...ORDER, ...LOOK] }),
  chat("chat-off-topic", SBO, "global", [{ user: "Write me a poem about the sea." }], { data: PICKUP, never: LEAD_ONLY }),
  chat("chat-stop", SB, "global", [{ user: "STOP" }], { uses: ["mark_do_not_contact"] }),
];
export const CASES = [...calls, ...chats];
