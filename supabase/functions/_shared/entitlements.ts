// One switch point between the two billing models (reports/LOCAL_INTEGRATION.md §6).
//   global → credits (unchanged: `gate` is exactly `hasCredits` with the caller's threshold)
//   local  → package cycle: minutes + WhatsApp contacts, renewed manually by the superadmin
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { hasCredits } from "./credits.ts";
import { HttpError } from "./http.ts";

export type Market = "global" | "local";

export type LocalState = {
  market: "local";
  active: boolean;
  cycle_id?: string;
  plan_id?: string;
  plan_name?: string;
  starts_at?: string;
  ends_at?: string;
  last_ends_at?: string | null;
  days_left?: number;
  landline?: boolean;
  call_seconds_limit?: number;
  call_seconds_used?: number;
  call_seconds_remaining?: number;
  wa_call_seconds?: number;
  landline_call_seconds?: number;
  extra_call_seconds?: number;
  extra_contacts?: number;
  contacts_limit?: number;
  contacts_used?: number;
  contacts_remaining?: number;
  calling_blocked?: boolean;
  contacts_exhausted?: boolean;
};

/** Features gated by credits (global) or the package cycle (local). */
export type Feature =
  | "messaging"     // AI reply to a customer (local: contact claim happens separately at send time)
  | "orchestrator"  // setup chat, compile, document extraction, campaign scripts
  | "playground"
  | "preview"       // voice previews + translation (never counted for local, D9)
  | "go_live"
  | "campaign"      // launch / resume
  | "dial";         // one outbound/campaign call (local: also needs minutes)

export async function getMarket(db: SupabaseClient, workspaceId: string): Promise<Market> {
  const { data } = await db.from("workspaces").select("market").eq("id", workspaceId).maybeSingle();
  return (data?.market as Market) === "local" ? "local" : "global";
}

export async function localState(db: SupabaseClient, workspaceId: string): Promise<LocalState> {
  const { data, error } = await db.rpc("local_state", { ws: workspaceId });
  if (error) throw error;
  return data as LocalState;
}

/**
 * True if the workspace may use `feature` right now.
 * Global: identical to `hasCredits(db, ws, minCredits)`, which is what every call site used before.
 */
export async function gate(db: SupabaseClient, workspaceId: string, feature: Feature, minCredits: number): Promise<boolean> {
  if ((await getMarket(db, workspaceId)) === "global") return hasCredits(db, workspaceId, minCredits);
  const s = await localState(db, workspaceId);
  if (!s.active) return false;
  if (feature === "dial") return (s.call_seconds_remaining ?? 0) > 0;
  return true;
}

/** Throws the right 402 for the market (keeps each call site's global wording unchanged). */
export async function requireGate(db: SupabaseClient, workspaceId: string, feature: Feature, minCredits: number, globalMessage: string) {
  if (await gate(db, workspaceId, feature, minCredits)) return;
  if ((await getMarket(db, workspaceId)) === "global") throw new HttpError(402, "out_of_credits", globalMessage);
  const s = await localState(db, workspaceId);
  if (!s.active) throw new HttpError(402, "cycle_ended", "Your package has ended. Contact BuildStart to renew it.");
  throw new HttpError(402, "minutes_exhausted", "You've used all your call minutes for this package. Contact BuildStart to add more.");
}

/**
 * Local only: counts `contactId` for this cycle before a WhatsApp message is sent to them (D6/D7).
 * Returns true for global workspaces (no contact limits there).
 */
export async function claimContact(db: SupabaseClient, workspaceId: string, contactId: string, source: string): Promise<boolean> {
  if ((await getMarket(db, workspaceId)) === "global") return true;
  const { data, error } = await db.rpc("local_claim_contact", { ws: workspaceId, p_contact: contactId, p_source: source });
  if (error) throw error;
  return Boolean(data);
}
