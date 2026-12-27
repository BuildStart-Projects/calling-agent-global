import { describe, expect, it } from "vitest";
import { cardGroups, cardOfPath, hoursText } from "./cards";
import type { Knowledge } from "./useAgentKnowledge";
import type { SkillStatus } from "@/features/agents/useAgentSetup";
import { setupOfTest } from "@/test/setup-data";

const skill = (key: string, role: "main" | "helper", state: SkillStatus["state"] = "on"): SkillStatus => ({ key, name: key, role, state, settings: {}, missing: [], recommended: [] });
const k = {
  agent: { handoff_phone_e164: null }, blueprint: { business: { name: "Anna's Salon", industry: "Hair salon" } }, faqs: [], daysOff: [], bookingSettings: null,
  catalog: [{ name: "Haircut", bookable: true, orderable: false }, { name: "Shampoo", bookable: false, orderable: true }],
  rules: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "09:00:00", end_time: "17:00:00" })),
} as unknown as Knowledge;

describe("cards", () => {
  it("shows the business, then the skills in use, then the optional parts", () => {
    const g = cardGroups(k, [skill("sales", "main"), skill("booking", "helper", "setting_up"), skill("order", "helper", "off")], setupOfTest);
    expect(g.map((x) => x.key)).toEqual(["business", "sales", "booking", "handoff", "whatsapp"]);
    expect(g[2]).toMatchObject({ settingUp: true, missing: 1 });
  });
  it("lists only the items a skill covers", () => {
    const g = cardGroups(k, [skill("sales", "main"), skill("booking", "helper"), skill("order", "helper")], undefined);
    const items = (key: string) => g.find((x) => x.key === key)!.cards.find((c) => c.open.card === "items")!.summary;
    expect([items("sales"), items("booking"), items("order")]).toEqual(["Haircut · Shampoo", "Haircut", "Shampoo"]);
  });
  it("shows payments once: with Orders, not under the business", () => {
    const where = (s: SkillStatus[]) => cardGroups(k, s, undefined).filter((g) => g.cards.some((c) => c.open.card === "payments")).map((g) => g.key);
    expect(where([skill("sales", "main")])).toEqual(["business"]);
    expect(where([skill("sales", "main"), skill("order", "helper")])).toEqual(["order"]);
  });
  it("says days in a row once", () => expect(hoursText((d) => (d >= 1 && d <= 5 ? [["09:00", "17:00"]] : []))).toBe("Mon–Fri 09:00–17:00"));
  it("finds the card of a change", () => {
    expect(["policies.delivery.fee", "sales.next_step", "sales.who_buys", "catalog", "availability.settings", "business.name"].map(cardOfPath)).toEqual(["delivery", "next_step", "customers", "items", "booking_rules", "business"]);
  });
});
