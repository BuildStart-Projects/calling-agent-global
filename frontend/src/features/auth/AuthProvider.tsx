import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

export type Workspace = {
  id: string;
  name: string;
  owner_id: string;
  country: string | null;
  timezone: string;
  currency: string;
  status: "active" | "suspended" | "pending_deletion";
  locale?: string;
  notify_email?: string | null;
  deletion_scheduled_for?: string | null;
  plan_id: string | null;
  plan_period_end?: string | null;
  stripe_customer_id?: string | null;
  market?: "global" | "local";
  /** Where "customer wants a person" WhatsApp alerts go (Calls page → Owner's contact no.). */
  owner_phone_e164?: string | null;
};

/** Local package usage (reports/LOCAL_INTEGRATION.md §8). Only for market = 'local'. */
export type LocalUsage = {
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

export type Wallet = {
  workspace_id: string;
  total: number;
  plan_remaining: number;
  plan_expires_at: string | null;
  topup_remaining: number;
  next_topup_expiry: string | null;
  next_topup_expiry_amount: number | null;
};

type AuthState = {
  ready: boolean;
  session: Session | null;
  user: User | null;
  workspace: Workspace | null;
  wallet: Wallet | null;
  /** True for accounts created by BuildStart on a local package (minutes + contacts, no credits). */
  isLocal: boolean;
  local: LocalUsage | null;
  isPlatformAdmin: boolean;
  role: "owner" | "admin" | "member" | null;
  emailVerified: boolean;
  signOut: () => Promise<void>;
  refresh: () => void;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);
  const qc = useQueryClient();

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      qc.invalidateQueries({ queryKey: ["me"] });
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);

  const userId = session?.user?.id;

  const meQuery = useQuery({
    queryKey: ["me", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data: membership } = await supabase
        .from("workspace_members")
        .select("role, workspace:workspaces(*)")
        .eq("user_id", userId!)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      const workspace = (membership?.workspace ?? null) as unknown as Workspace | null;
      let wallet: Wallet | null = null;
      let local: LocalUsage | null = null;
      if (workspace?.market === "local") {
        const { data } = await supabase.rpc("local_state", { ws: workspace.id });
        local = (data as LocalUsage) ?? null;
      } else if (workspace) {
        const { data } = await supabase.from("wallet_balance").select("*").eq("workspace_id", workspace.id).maybeSingle();
        wallet = (data as Wallet) ?? null;
      }
      const { data: isAdmin } = await supabase.rpc("is_platform_admin");
      return { workspace, wallet, local, isPlatformAdmin: Boolean(isAdmin), role: (membership?.role ?? null) as AuthState["role"] };
    },
  });

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      user: session?.user ?? null,
      workspace: meQuery.data?.workspace ?? null,
      wallet: meQuery.data?.wallet ?? null,
      isLocal: meQuery.data?.workspace?.market === "local",
      local: meQuery.data?.local ?? null,
      isPlatformAdmin: meQuery.data?.isPlatformAdmin ?? false,
      role: meQuery.data?.role ?? null,
      emailVerified: Boolean(session?.user?.email_confirmed_at),
      signOut: async () => {
        // "local": sign out this browser only. The default ("global") ends the account's sessions on every device,
        // so someone else signed in to the same account suddenly gets "Your session has expired".
        await supabase.auth.signOut({ scope: "local" });
        qc.clear();
      },
      refresh: () => qc.invalidateQueries({ queryKey: ["me"] }),
    }),
    [ready, session, meQuery.data, qc],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
