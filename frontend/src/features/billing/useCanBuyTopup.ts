import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/features/auth/AuthProvider";

/** Top-ups are for paid plans only (Pro, Enterprise). Mirrors public.can_buy_topup, which the server enforces. */
export function useCanBuyTopup(): { canBuy: boolean; loading: boolean } {
  const { workspace } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["can-buy-topup", workspace?.id, workspace?.plan_id],
    enabled: Boolean(workspace?.id),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("can_buy_topup", { ws: workspace!.id });
      if (error) throw error;
      return Boolean(data);
    },
  });
  return { canBuy: data === true, loading: isLoading };
}
