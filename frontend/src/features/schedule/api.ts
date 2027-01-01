import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { callFunction, supabase } from "@/lib/supabase";
import { addDays, dayKey, fmt, zoned } from "@/lib/tz";
import type { Hour } from "./hours";

export type Channel = "whatsapp" | "landline";
export type Person = { phone: string; name: string | null };
export type NumberStatus = "waiting" | "calling" | "answered" | "no_answer" | "failed" | "cancelled";
export type ScheduledNumber = { id: string; phone_e164: string; name: string | null; due_at: string; status: NumberStatus; note: string | null; call_id: string | null; created_at: string };
export type CallSchedule = { id: string; channel: Channel; status: "active" | "done" | "cancelled"; timezone: string; created_at: string; numbers: ScheduledNumber[] };
export type DayHours = { timezone: string; max_per_hour: number; max_people: number; hours: Array<Hour & { past: boolean }> };

const NUMBER = "id,phone_e164,name,due_at,status,note,call_id,created_at";

export const schedule = <T,>(body: Record<string, unknown>) => callFunction<T>("call-schedule", body);

export const useDayHours = (agentId: string, date: string, enabled = true) => useQuery({
  queryKey: ["schedule-hours", agentId, date], enabled, staleTime: 30_000, refetchInterval: 5 * 60_000,
  queryFn: () => schedule<DayHours>({ action: "hours", agent_id: agentId, date }),
});

export const useSchedules = (agentId: string) => useQuery({
  queryKey: ["call-schedules", agentId], refetchInterval: 60_000,
  queryFn: async () => {
    const { data, error } = await supabase.from("call_schedules").select(`id,channel,status,timezone,created_at,numbers:scheduled_numbers(${NUMBER})`).eq("agent_id", agentId)
      .order("created_at", { ascending: false }).order("due_at", { referencedTable: "scheduled_numbers" }).limit(15);
    if (error) throw error;
    return data as unknown as CallSchedule[];
  },
});

/** The last "call now" calls. */
export const useQuickCalls = (agentId: string) => useQuery({
  queryKey: ["quick-calls", agentId], refetchInterval: 20_000,
  queryFn: async () => {
    const { data, error } = await supabase.from("scheduled_numbers").select(NUMBER).eq("agent_id", agentId).is("schedule_id", null).order("created_at", { ascending: false }).limit(3);
    if (error) throw error;
    return data as unknown as ScheduledNumber[];
  },
});

/** Results show up by themselves. */
export function useLiveSchedule(agentId: string) {
  const qc = useQueryClient();
  useEffect(() => {
    const refresh = () => { for (const k of ["call-schedules", "quick-calls"]) void qc.invalidateQueries({ queryKey: [k, agentId] }); };
    const ch = supabase.channel(`schedule-${agentId}`).on("postgres_changes", { event: "*", schema: "public", table: "scheduled_numbers", filter: `agent_id=eq.${agentId}` }, refresh).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [agentId, qc]);
}

export const time = (iso: string | Date, tz: string) => fmt(new Date(iso), tz, { hour: "numeric", minute: "2-digit" });
export const hourRange = (start: string, tz: string) => `${time(start, tz)} – ${time(new Date(+new Date(start) + 3600_000), tz)}`;
export function day(iso: string, tz: string) {
  const key = dayKey(zoned(new Date(iso), tz)), today = zoned(new Date(), tz);
  return key === dayKey(today) ? "Today" : key === dayKey(addDays(today, 1)) ? "Tomorrow" : fmt(new Date(iso), tz, { weekday: "short", day: "numeric", month: "short" });
}
/** "Asia/Colombo" → "Colombo time" */
export const zoneName = (tz: string) => `${tz.split("/").pop()!.replace(/_/g, " ")} time`;
