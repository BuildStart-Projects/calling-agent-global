// The Schedule tab of an agent: free hours of a day, plan calls, call one number now, cancel.
import { z } from "npm:zod@3.25.76";
import { HttpError, json, readJson, serveHandler } from "../_shared/http.ts";
import { requireAgentAccess, serviceClient } from "../_shared/supabase.ts";
import { ownerTimezone } from "../_shared/callbacks.ts";
import { agentProfile, normalizePhone } from "../_shared/campaigns.ts";
import { callsInLastHour, canCall, dayHours, finish, limits, mustNotCall, placeCall } from "../_shared/call-schedules.ts";

const agent_id = z.string().uuid(), channel = z.enum(["whatsapp", "landline"]).default("whatsapp"), name = z.string().max(120).nullish();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("hours"), agent_id, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal("plan"), agent_id, channel, people: z.array(z.object({ phone: z.string().max(40), name })).min(1).max(2000), hours: z.array(z.string().datetime({ offset: true })).min(1).max(400) }),
  z.object({ action: z.literal("call_now"), agent_id, channel, phone: z.string().max(40), name }),
  z.object({ action: z.literal("cancel"), agent_id, schedule_id: z.string().uuid() }),
  z.object({ action: z.literal("remove"), agent_id, number_id: z.string().uuid() }),
]);
const MAX_DAYS = 60;

serveHandler("call-schedule", async (req) => {
  const body = Body.parse(await readJson(req));
  const db = serviceClient();
  const { agent, user } = await requireAgentAccess(req, body.agent_id, ["owner", "admin"]);
  const now = new Date(), l = await limits(db);

  switch (body.action) {
    case "hours": {
      const timezone = await ownerTimezone(db, agent.workspace_id, agent.id);
      const hours = dayHours(body.date, timezone, l), from = hours[0]!, to = new Date(+hours.at(-1)! + 3600_000);
      const { data, error } = await db.rpc("planned_call_hours", { p_agent: agent.id, p_from: from.toISOString(), p_to: to.toISOString() });
      if (error) throw error;
      const planned = new Map((data as Array<{ hour_start: string; planned: number }>).map((h) => [+new Date(h.hour_start), h.planned]));
      return json(req, { timezone, max_per_hour: l.max_per_hour, max_people: l.max_people,
        hours: hours.map((h) => ({ start: h.toISOString(), free: h > now ? Math.max(0, l.max_per_hour - (planned.get(+h) ?? 0)) : 0, past: h <= now })) });
    }

    case "plan": {
      await mayCall(body.channel);
      const timezone = await ownerTimezone(db, agent.workspace_id, agent.id);
      const valid = (iso: string) => {
        const h = new Date(iso), day = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(h);
        return h > now && +h - +now < MAX_DAYS * 86_400_000 && dayHours(day, timezone, l).some((x) => +x === +h);
      };
      if (!body.hours.every(valid)) throw new HttpError(400, "bad_hours", "One of the hours has passed. Please pick the hours again.");
      const { country } = await agentProfile(db, agent);
      const [{ data: dncRows }, { data: blocked }] = await Promise.all([
        db.from("dnc_list").select("phone_e164").eq("workspace_id", agent.workspace_id).limit(20_000),
        db.from("contacts").select("phone_e164").eq("workspace_id", agent.workspace_id).eq("do_not_contact", true).limit(20_000),
      ]);
      const dnc = new Set([...(dncRows ?? []), ...(blocked ?? [])].map((d) => d.phone_e164)), seen = new Set<string>();
      const people: Array<{ phone: string; name: string | null; contact_id: string | null }> = [];
      let invalid = 0, skipped = 0;
      for (const p of body.people) {
        const n = normalizePhone(p.phone, country, { landline: body.channel === "landline" });
        if (!n) { invalid++; continue; }
        if (seen.has(n.e164)) continue;
        seen.add(n.e164);
        if (dnc.has(n.e164)) { skipped++; continue; }
        people.push({ phone: n.e164, name: p.name?.trim() || null, contact_id: null });
      }
      if (!people.length) throw new HttpError(400, "no_numbers", skipped ? "Everyone on this list asked not to be called." : "None of these numbers can be called.");
      if (people.length > l.max_people) throw new HttpError(400, "too_many", `You can plan up to ${l.max_people} calls at a time.`);
      for (let i = 0; i < people.length; i += 200) {
        const part = people.slice(i, i + 200);
        const { data } = await db.from("contacts").select("id,name,push_name,phone_e164").eq("workspace_id", agent.workspace_id).in("phone_e164", part.map((p) => p.phone));
        for (const c of data ?? []) { const p = part.find((x) => x.phone === c.phone_e164)!; p.contact_id = c.id; p.name ??= c.name ?? c.push_name ?? null; }
      }
      const { data: id, error } = await db.rpc("plan_calls", { p_agent: agent.id, p_by: user.id, p_channel: body.channel, p_tz: timezone, p_hours: body.hours, p_people: people, p_max: l.max_per_hour });
      if (error?.message.includes("not_enough_hours")) throw new HttpError(409, "not_enough_hours", "Those hours just filled up. Please pick one more hour.");
      if (error) throw error;
      return json(req, { schedule_id: id, planned: people.length, invalid, skipped });
    }

    case "call_now": {
      const can = await mayCall(body.channel);
      const { country } = await agentProfile(db, agent);
      const n = normalizePhone(body.phone, country, { landline: body.channel === "landline" });
      if (!n) throw new HttpError(400, "bad_number", body.channel === "landline" ? "That isn't a Sri Lankan phone number." : "That isn't a mobile number we can call on WhatsApp. Add the country code, like +94 77 123 4567.");
      if (await mustNotCall(db, agent.workspace_id, n.e164)) throw new HttpError(409, "do_not_call", "This person asked not to be called.");
      const { data: same } = await db.from("scheduled_numbers").select("id").eq("agent_id", agent.id).eq("phone_e164", n.e164).eq("status", "calling").gt("locked_at", new Date(+now - 5 * 60_000).toISOString()).limit(1);
      if (same?.length) throw new HttpError(409, "already_calling", "She's already calling this number.");
      if (await callsInLastHour(db, agent.id, now) >= l.max_per_hour) throw new HttpError(429, "hour_full", `She has already made ${l.max_per_hour} calls in the last hour. Please try again a little later.`);
      const { data: contact } = await db.from("contacts").select("id,name,push_name").eq("workspace_id", agent.workspace_id).eq("phone_e164", n.e164).limit(1).maybeSingle();
      const { data: row, error } = await db.from("scheduled_numbers").insert({
        workspace_id: agent.workspace_id, agent_id: agent.id, contact_id: contact?.id ?? null, phone_e164: n.e164, name: body.name?.trim() || contact?.name || contact?.push_name || null,
        channel: body.channel, due_at: now.toISOString(), status: "calling", locked_at: now.toISOString(),
      }).select("*").single();
      if (error) throw error;
      const res = await placeCall(db, agent, row, can.maxSeconds);
      if (res === "placed") return json(req, { number_id: row.id, phone: n.e164 });
      // Nothing places it later: a "call now" either goes out now or not at all.
      if (res === "again") await db.from("scheduled_numbers").update({ status: "failed", next_attempt_at: null }).eq("id", row.id);
      throw new HttpError(502, "not_placed", res === "failed" ? "This number can't be called." : "The call couldn't be placed. Please try again.");
    }

    case "cancel": {
      const { data: s } = await db.from("call_schedules").update({ status: "cancelled", finished_at: now.toISOString() }).eq("id", body.schedule_id).eq("agent_id", agent.id).eq("status", "active").select("id").maybeSingle();
      if (!s) throw new HttpError(409, "not_active", "These calls are already finished.");
      await db.from("scheduled_numbers").update({ status: "cancelled", note: null }).eq("schedule_id", s.id).eq("status", "waiting");
      return json(req, { ok: true });
    }

    case "remove": {
      const { data: r } = await db.from("scheduled_numbers").update({ status: "cancelled", note: null }).eq("id", body.number_id).eq("agent_id", agent.id).eq("status", "waiting").select("schedule_id").maybeSingle();
      if (!r) throw new HttpError(409, "not_waiting", "This call has already started.");
      if (r.schedule_id) await finish(db, r.schedule_id);
      return json(req, { ok: true });
    }
  }

  async function mayCall(ch: "whatsapp" | "landline") {
    if (!user.email_confirmed_at) throw new HttpError(403, "email_unverified", "Verify your email first: check your inbox for the link.");
    const can = await canCall(db, agent, ch);
    if (can.why !== undefined) throw new HttpError(409, "cannot_call", can.why);
    return can;
  }
});
