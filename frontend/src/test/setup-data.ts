import type { Setup } from "@/features/agents/useAgentSetup";

export const setupOfTest: Setup = {
  score: 50, blocking: [],
  missing: [{ group: "booking", group_name: "Bookings", key: "availability", label: "weekly booking hours", card: "booking_hours" }],
  groups: [
    { key: "business", name: "Business", role: null, state: null, items: [{ key: "business", label: "business name", card: "business", required: true, done: true }] },
    { key: "booking", name: "Bookings", role: "helper", state: "setting_up", items: [{ key: "availability", label: "weekly booking hours", card: "booking_hours", required: true, done: false }] },
  ],
};
