import { format } from "date-fns";

/** 7,265 s → "121 min" (whole minutes, rounded down for remaining, up for used). */
export const minutes = (s?: number, mode: "floor" | "ceil" = "floor") => `${(mode === "floor" ? Math.floor : Math.ceil)((s ?? 0) / 60).toLocaleString()} min`;
export const renewDay = (iso?: string | null) => (iso ? format(new Date(iso), "d MMM") : "—");
