// Orders: take an order with the right items, total and delivery.
import { baseSettings, collectsDetails, defineSkill } from "../types.ts";
import { ORDER_TOOLS } from "./tools.ts";

export default defineSkill({
  key: "order", version: 1,
  name: "Orders", description: "Takes orders for your products, with totals and delivery.",
  roles: ["main", "helper"],
  helpersAllowed: ["booking"],
  prompts: {
    calling: { main: "skill.order.calling.main", helper: "skill.order.calling.helper" },
    messaging: { main: "skill.order.messaging.main", helper: "skill.order.messaging.helper" },
    setup: "skill.order.setup",
  },
  promptVars: (c) => ({ has_order_tools: true, delivery_areas: c.blueprint.policies?.delivery?.enabled ? c.blueprint.policies.delivery.areas ?? "" : "" }),
  catalogHeading: "Products",
  tools: ORDER_TOOLS,
  settings: baseSettings,
  requirements: [
    { key: "catalog", label: "at least one product that can be ordered, with a price", card: "items", required: true, done: (k) => k.catalog.some((c) => c.orderable && c.price_minor != null) },
    { key: "fulfillment", label: "delivery or pickup", card: "delivery", required: true, done: (k) => Boolean(k.blueprint.policies?.delivery?.enabled || k.blueprint.policies?.pickup?.enabled) },
    { key: "payments", label: "payment methods", card: "payments", required: false, done: (k) => (k.blueprint.policies?.payment_methods?.length ?? 0) > 0 },
    { key: "collect", label: "order details to collect", card: "collect", required: false, done: collectsDetails },
  ],
  completesNextSteps: { actions: ["order"], phrase: "an order" },
  customerWants: "to order something",
  outcomes: [{ outcome: "ordered", tool: "create_order", rank: 2 }],
  covers: { column: "orderable", mark: "can be ordered", preselect: (i) => i.duration_minutes == null },
  appliesDiscount: true,
  confirmationKind: "order",
});
