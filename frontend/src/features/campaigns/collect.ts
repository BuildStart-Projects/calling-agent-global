// The answers a campaign collects: one column each in its results table. Same rules as supabase/functions/_shared/campaign-fields.ts.
import { format } from "date-fns";

export type CollectType = "yes_no" | "date_time" | "date" | "number" | "text";
export type CollectField = { key: string; label: string; type: CollectType };

export const MAX_FIELDS = 8;
export const TYPE_LABEL: Record<CollectType, string> = { yes_no: "Yes or no", date_time: "Date and time", date: "Date", number: "Number", text: "Words" };
/** What an answer of each type looks like, for the example row. */
export const EXAMPLE: Record<CollectType, string> = { yes_no: "yes", date_time: "2030-01-08T10:00", date: "2030-01-08", number: "2", text: "Their answer" };

/** Campaigns written before columns had types hold plain words. */
export function collectFields(raw: unknown): CollectField[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x, i): CollectField[] => {
    if (typeof x === "string") return x.trim() ? [{ key: `f${i + 1}`, label: x.trim(), type: "text" }] : [];
    return x && typeof x.label === "string" && x.label.trim() && typeof x.key === "string" ? [{ key: x.key, label: x.label, type: x.type in TYPE_LABEL ? x.type : "text" }] : [];
  });
}

export const newField = (): CollectField => ({ key: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label: "", type: "text" });

/** An answer as people read it: "2027-01-05T10:00" becomes "Tue 5 Jan, 10:00 AM". It is the customer's own time, so it is never converted. */
export function answerText(type: CollectType, value: string | undefined, now = new Date()): string {
  if (!value) return "";
  if (type === "yes_no") return value === "yes" ? "Yes" : value === "no" ? "No" : value;
  const m = type === "date" || type === "date_time" ? value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/) : null;
  if (!m) return value;
  const d = new Date(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0));
  if (isNaN(+d)) return value;
  return format(d, `EEE d MMM${d.getFullYear() === now.getFullYear() ? "" : " yyyy"}${m[4] ? ", h:mm a" : ""}`);
}
