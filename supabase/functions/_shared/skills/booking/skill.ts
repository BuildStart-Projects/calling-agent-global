// Bookings: find a free time and book it, change it or cancel it.
import { baseSettings, collectsDetails, defineSkill } from "../types.ts";
import { BOOKING_TOOLS } from "./tools.ts";

export default defineSkill({
  key: "booking", version: 1,
  name: "Bookings", description: "Books, moves and cancels appointments in your calendar.",
  roles: ["main", "helper"],
  helpersAllowed: ["order"],
  prompts: {
    calling: { main: "skill.booking.calling.main", helper: "skill.booking.calling.helper" },
    messaging: { main: "skill.booking.messaging.main", helper: "skill.booking.messaging.helper" },
    setup: "skill.booking.setup",
  },
  promptVars: () => ({ has_booking_tools: true }),
  catalogHeading: "Services",
  tools: BOOKING_TOOLS,
  settings: baseSettings,
  requirements: [
    { key: "services", label: "at least one service that can be booked, with a duration", card: "items", required: true, done: (k) => k.catalog.some((c) => c.bookable && c.duration_minutes) },
    { key: "availability", label: "weekly booking hours", card: "booking_hours", required: true, done: (k) => k.bookingDays > 0 },
    { key: "collect", label: "customer details to collect", card: "collect", required: false, done: collectsDetails },
  ],
  setupTools: ["set_availability"],
  completesNextSteps: { actions: ["visit", "demo"], phrase: "a visit, a demo or an appointment" },
  customerWants: "to book a time",
  outcomes: [{ outcome: "booked", tool: "create_booking", rank: 1 }],
  usesBookingHours: true,
  covers: { column: "bookable", mark: "can be booked", preselect: (i) => i.duration_minutes != null },
  confirmationKind: "booking",
  campaignGoals: ["booking_confirmation"],
  // Without this row no free times are ever found.
  onAdd: async (db, agentId, timezone) => {
    const { data } = await db.from("booking_settings").select("agent_id").eq("agent_id", agentId).maybeSingle();
    if (data) return;
    const { data: bp } = await db.from("agent_blueprints").select("data").eq("agent_id", agentId).maybeSingle(); // the owner may have given another one
    const { error } = await db.from("booking_settings").insert({ agent_id: agentId, timezone: bp?.data?.business?.timezone ?? timezone });
    if (error) throw new Error(`Couldn't create the booking settings: ${error.message}`);
  },
});
