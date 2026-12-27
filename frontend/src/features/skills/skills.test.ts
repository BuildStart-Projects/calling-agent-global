import { describe, expect, it } from "vitest";
import { visibleNav } from "@/app/nav";
import { everHadSkill, hasSkill, mainSkill, skillNames, type AgentSkillRow } from "@/features/agents/useAgents";
import { SKILLS, helpersFor, skillMeta } from "./meta";

const row = (skill_key: string, role: "main" | "helper", enabled: boolean, enabled_at: string | null = enabled ? "2026-12-24" : null): AgentSkillRow => ({ skill_key, role, enabled, enabled_at });

describe("skills in the dashboard", () => {
  it("names the main skill first and leaves out what is off", () => {
    const a = { skills: [row("booking", "helper", true), row("sales", "main", true), row("order", "helper", false)] };
    expect([skillNames(a), mainSkill(a), hasSkill(a, "order"), everHadSkill(a, "order")]).toEqual(["Sales + Bookings", "sales", false, false]);
  });
  it("keeps the menu item of a skill that was switched off", () => {
    const menu = (rows: AgentSkillRow[]) => visibleNav((k) => everHadSkill({ skills: rows }, k)).map((i) => i.label).filter((l) => ["Leads", "Orders", "Bookings"].includes(l));
    expect(menu([row("sales", "main", true)])).toEqual(["Leads"]);
    expect(menu([row("sales", "main", true), row("order", "helper", false, "2026-12-01")])).toEqual(["Orders", "Leads"]);
  });
  it("offers 8 combinations, the same as the server", () => {
    expect(SKILLS.filter((s) => s.main).reduce((n, s) => n + 2 ** helpersFor(s.key).length, 0)).toBe(8);
    expect(helpersFor("booking").map((s) => s.key)).toEqual(["order"]);
  });
  it("gives a skill it doesn't know yet a name", () => expect(skillMeta("price_quotes").name).toBe("Price quotes"));
});
