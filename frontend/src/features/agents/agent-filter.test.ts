import { describe, expect, it } from "vitest";
import { chosenAgent, isFilteredPage } from "./agent-filter";
import { agentInitial } from "./AgentBadge";
import type { AgentSummary } from "./useAgents";

const agent = (id: string) => ({ id, name: id, color: 0, skills: [], status: "live", wa_status: "connected", wa_phone: null, created_at: "" }) as AgentSummary;
const two = [agent("a"), agent("b")];

describe("the agent chosen for the lists", () => {
  it("is all agents until one is chosen", () => expect(chosenAgent(two, null, null)).toBeNull());
  it("is remembered", () => expect(chosenAgent(two, null, "b")?.id).toBe("b"));
  it("follows the address first", () => expect(chosenAgent(two, "a", "b")?.id).toBe("a"));
  it("is all agents when that agent isn't there any more", () => { expect(chosenAgent(two, "gone", "b")).toBeNull(); expect(chosenAgent(two, null, "gone")).toBeNull(); });
  it("never filters an account with one agent", () => expect(chosenAgent([agent("a")], "a", "a")).toBeNull());
  it("is only for the Business lists", () => { expect(isFilteredPage("/app/orders")).toBe(true); expect(isFilteredPage("/app/knowledge")).toBe(false); });
});

it("an agent's initial works in any language", () => { expect(agentInitial("  colombo")).toBe("C"); expect(agentInitial("★ Kandy")).toBe("K"); expect(agentInitial("අනුෂා")).toBe("අ"); expect(agentInitial("…")).toBe("A"); });
