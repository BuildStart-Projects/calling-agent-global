// Small helpers for skill tools.
import type { RuntimeCtx } from "../runtime-tools.ts";

export const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
export const fmtMoney = (minor: number, cur: string) => `${(minor / 100).toFixed(minor % 100 ? 2 : 0)} ${cur}`;
/** `source` column of bookings and orders. */
export const sourceOf = (ctx: RuntimeCtx) => (ctx.channel === "call" ? "call" : ctx.channel === "playground" ? "playground" : "whatsapp");
