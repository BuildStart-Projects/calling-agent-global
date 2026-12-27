// One choice of agent for Leads, Orders, Bookings and Contacts: picked in the left menu, remembered in this browser and
// kept in the page address (?agent=…), so a link can open a list that is already filtered.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";
import { useAgents, type AgentSummary } from "./useAgents";

const PAGES = ["/app/leads", "/app/orders", "/app/bookings", "/app/contacts"];
export const isFilteredPage = (path: string) => PAGES.includes(path);

/** The agent the lists show, or null for all. The address wins; an agent that isn't there (any more) counts as "all", and so does an account with one agent. */
export function chosenAgent(agents: AgentSummary[] | undefined, inAddress: string | null, remembered: string | null): AgentSummary | null {
  if (!agents || agents.length < 2) return null;
  return agents.find((a) => a.id === inAddress) ?? (inAddress ? null : agents.find((a) => a.id === remembered) ?? null);
}

const listeners = new Set<() => void>();
const storageKey = (workspace: string | undefined) => `bs.agent-filter.${workspace ?? ""}`;
function remember(workspace: string | undefined, id: string | null) {
  if (id) localStorage.setItem(storageKey(workspace), id); else localStorage.removeItem(storageKey(workspace));
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useAgentFilter() {
  const { workspace } = useAuth(), { data: agents } = useAgents(), { pathname } = useLocation(), [params, setParams] = useSearchParams();
  const remembered = useSyncExternalStore(subscribe, () => localStorage.getItem(storageKey(workspace?.id)), () => null);
  const here = isFilteredPage(pathname), agent = chosenAgent(agents, here ? params.get("agent") : null, remembered);
  const choose = useCallback((id: string | null) => {
    remember(workspace?.id, id);
    if (here) setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("agent", id); else n.delete("agent"); n.delete("open"); return n; }, { replace: true });
  }, [workspace?.id, here, setParams]);
  return {
    /** Null: all agents. */
    agent, choose, agents: agents ?? [], several: (agents?.length ?? 0) > 1,
    byId: (id: string) => agents?.find((a) => a.id === id),
  };
}

/** Keeps the choice and the address the same. Used once, in the layout. */
export function useKeepAgentInAddress() {
  const { workspace } = useAuth(), { data: agents } = useAgents(), { pathname } = useLocation(), [params, setParams] = useSearchParams();
  const inAddress = params.get("agent"), loaded = Boolean(agents);
  useEffect(() => {
    if (!agents || !isFilteredPage(pathname)) return;
    const now = localStorage.getItem(storageKey(workspace?.id)), agent = chosenAgent(agents, inAddress, now);
    if (inAddress && agent) { if (now !== agent.id) remember(workspace?.id, agent.id); return; }
    if ((agent?.id ?? null) !== inAddress) setParams((p) => { const n = new URLSearchParams(p); if (agent) n.set("agent", agent.id); else n.delete("agent"); return n; }, { replace: true });
    // Only when the page or the address changes: `choose` updates both itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, pathname, inAddress, workspace?.id]);
}

/** A link to one row (?open=…): loads it, also when it is too old for the list, and goes back to all agents if it belongs to another one. */
export function useOpenedRow<T extends { agent_id: string }>(table: "leads" | "orders" | "bookings", onRow: (row: T) => void) {
  const [params, setParams] = useSearchParams(), wanted = params.get("open"), { agent, choose } = useAgentFilter(), { data: agents } = useAgents(), ready = Boolean(agents);
  useEffect(() => {
    if (!wanted || !ready) return;
    let gone = false;
    void supabase.from(table).select("*").eq("id", wanted).maybeSingle().then(({ data }) => {
      if (gone) return;
      if (data) onRow(data as T);
      if (data && agent && agent.id !== (data as T).agent_id) choose(null); // also takes ?open= away
      else setParams((p) => { const n = new URLSearchParams(p); n.delete("open"); return n; }, { replace: true });
    });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, ready, agent?.id]);
}
