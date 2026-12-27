-- Skills, phase 2: a main skill with helper skills, catalogue marks (can be booked / ordered), discounts with a limit,
-- results that come from skills, and the prompt texts per skill.
-- Prompts: an agent with only a main skill keeps exactly the text it has now. The calling.type.* and messaging.type.*
-- texts are no longer used once the functions of this version run; they stay saved so the old functions keep working.
-- To go back: deploy the previous functions and activate calling.outbound version 2 again.

-- ───────────────────────────── Changing an agent's skills ─────────────────────────────
-- p_skills: [{"skill_key","role","enabled","settings","skill_version"}]. Rows that aren't listed stay as they are.
-- All or nothing: the agent always has exactly one main skill, and agents.type follows it. Rules about which skills go
-- together are checked before this, in the edge function.
create or replace function public.set_agent_skills(p_agent uuid, p_skills jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a public.agents; main_key text;
begin
  select * into a from public.agents where id = p_agent for update;
  if a.id is null then raise exception 'not_found'; end if;
  -- Step down first, so there are never two main skills at the same moment.
  update public.agent_skills s set role = x.role, enabled = x.enabled
    from jsonb_to_recordset(p_skills) as x(skill_key text, role text, enabled boolean)
    where s.agent_id = p_agent and s.skill_key = x.skill_key and (x.role <> 'main' or not x.enabled);
  insert into public.agent_skills (agent_id, workspace_id, skill_key, role, enabled, enabled_at, settings, skill_version)
    select p_agent, a.workspace_id, x.skill_key, x.role, x.enabled, case when x.enabled then now() end, coalesce(x.settings, '{}'::jsonb), coalesce(x.skill_version, 1)
    from jsonb_to_recordset(p_skills) as x(skill_key text, role text, enabled boolean, settings jsonb, skill_version int)
  on conflict (agent_id, skill_key) do update set
    role = excluded.role, enabled = excluded.enabled, enabled_at = coalesce(agent_skills.enabled_at, excluded.enabled_at),
    settings = excluded.settings, skill_version = excluded.skill_version;
  select skill_key into main_key from public.agent_skills where agent_id = p_agent and role = 'main' and enabled;
  if main_key is null then raise exception 'no_main_skill'; end if;
  update public.agents set type = main_key where id = p_agent and type is distinct from main_key;
  update public.agent_blueprints set pending_compile = true where agent_id = p_agent;
end $$;
revoke execute on function public.set_agent_skills from public, anon, authenticated;
grant execute on function public.set_agent_skills to service_role;

-- New agents: any skill that has a main text can be the main skill, so a new skill needs no change here. The edge function
-- agent-skills calls this as the signed-in owner. create_agent stays for the previous version of the functions.
create or replace function public.new_agent(p_main text, p_name text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare ws public.workspaces; lim int; cnt int; new_id uuid;
begin
  if not exists (select 1 from public.prompt_templates where key = 'skill.' || p_main || '.calling.main' and active) then raise exception 'unknown_skill'; end if;
  select w.* into ws from public.workspaces w
    join public.workspace_members m on m.workspace_id = w.id
    where m.user_id = auth.uid() and m.role in ('owner','admin')
    order by w.created_at limit 1;
  if ws.id is null then raise exception 'no workspace'; end if;
  if ws.status <> 'active' then raise exception 'workspace_suspended'; end if;
  select coalesce((p.limits->>'max_agents')::int, 1) into lim from public.plans p where p.id = ws.plan_id;
  select count(*) into cnt from public.agents where workspace_id = ws.id;
  if cnt >= coalesce(lim, 1) then raise exception 'agent_limit_reached' using hint = 'Upgrade your plan to add more agents.'; end if;
  insert into public.agents (workspace_id, name, type) values (ws.id, coalesce(nullif(trim(p_name), ''), initcap(p_main) || ' agent'), p_main) returning id into new_id;
  -- WhatsApp chat speaks the language and style chosen for calls until the owner changes it.
  update public.channel_configs set synced_from_calling = true where agent_id = new_id and channel = 'messaging';
  return new_id;
end $$;
revoke all on function public.new_agent(text, text) from public, anon;
grant execute on function public.new_agent(text, text) to authenticated;

-- ───────────────────────────── Catalogue: what can be booked, what can be ordered ─────────────────────────────
-- Both off = information only. One item can be both. Separate from kind (service / product), which stays.
alter table public.catalog_items add column bookable boolean, add column orderable boolean;
alter table public.catalog_items disable trigger trg_catalog_user_edit;   -- this isn't an edit: don't queue every agent
alter table public.catalog_items disable trigger trg_catalog_items_updated;
update public.catalog_items c set bookable = (a.type = 'booking'), orderable = (a.type = 'order') from public.agents a where a.id = c.agent_id;
alter table public.catalog_items enable trigger trg_catalog_user_edit;
alter table public.catalog_items enable trigger trg_catalog_items_updated;
alter table public.catalog_items alter column bookable set not null, alter column orderable set not null;

-- New items: with one of the two skills as the only skill, everything belongs to it. Otherwise items with a duration can
-- be booked and items without one can be ordered. Recalculated when a duration is added or removed, unless the same
-- change sets the marks itself. Skills that are still being set up count too.
create or replace function public.mark_catalog_item()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare books boolean; orders boolean; total int;
begin
  if tg_op = 'UPDATE' then
    if (new.duration_minutes is null) = (old.duration_minutes is null) or new.bookable is distinct from old.bookable or new.orderable is distinct from old.orderable then return new; end if;
    new.bookable := null; new.orderable := null;
  end if;
  if new.bookable is not null and new.orderable is not null then return new; end if;
  select coalesce(bool_or(skill_key = 'booking'), false), coalesce(bool_or(skill_key = 'order'), false), count(*) into books, orders, total
    from public.agent_skills where agent_id = new.agent_id and (enabled or enabled_at is null);
  new.bookable := coalesce(new.bookable, books and (total = 1 or new.duration_minutes is not null));
  new.orderable := coalesce(new.orderable, orders and (total = 1 or new.duration_minutes is null));
  return new;
end $$;
create trigger trg_catalog_marks before insert or update on public.catalog_items for each row execute function public.mark_catalog_item();

-- ───────────────────────────── Discounts ─────────────────────────────
alter table public.order_quotes add column discount_minor bigint not null default 0 check (discount_minor >= 0), add column discount_note text;
alter table public.orders       add column discount_minor bigint not null default 0 check (discount_minor >= 0), add column discount_note text;

-- ───────────────────────────── Results come from the skills ─────────────────────────────
-- The allowed values are checked in the code (each skill adds its own).
alter table public.campaign_targets drop constraint campaign_targets_outcome_check, add constraint campaign_targets_outcome_check check (outcome ~ '^[a-z_]{2,40}$');
alter table public.calls drop constraint calls_outcome_check, add constraint calls_outcome_check check (outcome ~ '^[a-z_]{2,40}$');
-- A campaign that needs a skill is paused when that skill is switched off.
alter table public.campaigns drop constraint campaigns_pause_reason_check, add constraint campaigns_pause_reason_check
  check (pause_reason in ('user','no_credits','agent_offline','failure_rate','admin','cycle_ended','minutes_exhausted','skill_off'));

-- ───────────────────────────── Test bookings never take a real time ─────────────────────────────
create or replace function public.get_available_slots(p_agent uuid, p_service uuid, p_from date, p_to date)
returns table (start_at timestamptz, end_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  bs public.booking_settings;
  dur int;
  d date;
  w record;
  s timestamptz;
  win_end timestamptz;
  block interval;
  last_day date;
begin
  if auth.uid() is not null and not public.is_member(public.agent_workspace(p_agent)) then return; end if;
  select * into bs from public.booking_settings where agent_id = p_agent;
  if bs.agent_id is null then return; end if;
  select coalesce(duration_minutes, bs.default_duration_minutes) into dur from public.catalog_items where id = p_service and agent_id = p_agent;
  dur := coalesce(dur, bs.default_duration_minutes);
  block := make_interval(mins => dur + bs.buffer_minutes);
  last_day := least(p_to, (now() at time zone bs.timezone)::date + bs.max_days_ahead);

  d := greatest(p_from, (now() at time zone bs.timezone)::date);
  while d <= last_day loop
    for w in
      select e.start_time as st, e.end_time as et from public.availability_exceptions e
        where e.agent_id = p_agent and e.date = d and not e.closed and e.start_time is not null
      union all
      select r.start_time, r.end_time from public.availability_rules r
        where r.agent_id = p_agent and r.weekday = extract(dow from d)::int
          and not exists (select 1 from public.availability_exceptions x where x.agent_id = p_agent and x.date = d)
    loop
      s := (d + w.st) at time zone bs.timezone;
      win_end := (d + w.et) at time zone bs.timezone;
      while s + make_interval(mins => dur) <= win_end loop
        if s >= now() + make_interval(mins => bs.min_notice_minutes)
           and (select count(*) from public.bookings b
                where b.agent_id = p_agent and b.status in ('pending','confirmed') and not b.is_test
                  and b.starts_at < s + block and b.ends_at + make_interval(mins => bs.buffer_minutes) > s) < bs.capacity then
          start_at := s; end_at := s + make_interval(mins => dur);
          return next;
        end if;
        s := s + make_interval(mins => bs.slot_interval_minutes);
      end loop;
    end loop;
    d := d + 1;
  end loop;
end $$;

-- ───────────────────────────── Prompt texts per skill ─────────────────────────────
-- Main texts: the text in use now, copied. Sales gets one addition that only shows when a helper can finish the next step.
do $$
declare b text; anchor text; added text;
begin
  insert into public.prompt_templates (key, version, body, active, notes)
  select m.new_key, 1, t.body, true, 'Copied from ' || t.key || ' version ' || t.version
  from (values ('calling.type.booking', 'skill.booking.calling.main'), ('messaging.type.booking', 'skill.booking.messaging.main'),
               ('calling.type.order', 'skill.order.calling.main'), ('messaging.type.order', 'skill.order.messaging.main')) as m(old_key, new_key)
  join public.prompt_templates t on t.key = m.old_key and t.active;

  select body into b from public.prompt_templates where key = 'calling.type.sales' and active;
  anchor := 'confirm in one sentence, and record it with capture_lead (intent "ready_to_buy").';
  added := '{{#next_step_done_now}} You can finish this yourself on this call: follow the matching part of ALSO ON THIS CALL below, then record it with capture_lead (intent "ready_to_buy"). Don''t say the team will arrange it.{{/next_step_done_now}}'
    || '{{#next_step_if}} If the next step is {{next_step_if}}, finish it yourself on this call: follow the matching part of ALSO ON THIS CALL below, then record it with capture_lead. Don''t say the team will arrange it.{{/next_step_if}}';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'calling.type.sales: the text to extend was not found exactly once'; end if;
  insert into public.prompt_templates (key, version, body, active, notes) values
    ('skill.sales.calling.main', 1, replace(b, anchor, anchor || added), true, 'Copied from calling.type.sales, plus who finishes the next step when a helper skill is on');

  select body into b from public.prompt_templates where key = 'messaging.type.sales' and active;
  anchor := 'collect {{collect_fields_label}} if needed and use capture_lead (intent "ready_to_buy")';
  added := '{{#next_step_done_now}} (you can finish this yourself in this chat: first follow the matching part of ALSO IN THIS CHAT below, and don''t say the team will arrange it){{/next_step_done_now}}'
    || '{{#next_step_if}} (if the next step is {{next_step_if}}, finish it yourself in this chat: first follow the matching part of ALSO IN THIS CHAT below, and don''t say the team will arrange it){{/next_step_if}}';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'messaging.type.sales: the text to extend was not found exactly once'; end if;
  insert into public.prompt_templates (key, version, body, active, notes) values
    ('skill.sales.messaging.main', 1, replace(b, anchor, anchor || added), true, 'Copied from messaging.type.sales, plus who finishes the next step when a helper skill is on');

  update public.prompt_templates set notes = 'Replaced by the skill.* texts. Changing this has no effect.' where key like 'calling.type.%' or key like 'messaging.type.%';

  -- Campaign calls: the results come from the agent's skills, and helpers also work on these calls.
  select body into b from public.prompt_templates where key = 'calling.outbound' and active;
  anchor := 'booked | ordered | interested | not_interested | callback_requested | wrong_number | do_not_call | unknown.';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'calling.outbound: the list of results was not found exactly once'; end if;
  b := replace(b, anchor, '{{campaign_outcomes}}.');
  anchor := '5. They ask for a person: use handoff_to_human as usual.';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'calling.outbound: rule 5 was not found exactly once'; end if;
  b := replace(b, anchor, anchor || E'{{#also_wants}}\n   They want {{also_wants}}: do it on this call, following ALSO ON THIS CALL.{{/also_wants}}');
  update public.prompt_templates set active = false where key = 'calling.outbound';
  insert into public.prompt_templates (key, version, body, active, notes)
    select 'calling.outbound', max(version) + 1, b, true, 'Results come from the agent''s skills; helper skills also work on campaign calls' from public.prompt_templates where key = 'calling.outbound';
end $$;

-- Helper texts: short, no style or length rules (those are in calling.base and the voice texts).
insert into public.prompt_templates (key, version, body, active, notes) values
('skill.booking.calling.helper', 1, $tpl$BOOKING: when the customer wants to come in or agrees to a visit, book it on this call.
1. Find out which service and which day or part of the day suits them, then check availability.
2. Offer up to two or three available times. Let them choose.
3. Collect their name{{#collect_extra}}, {{collect_extra}}{{/collect_extra}}. Read back the service, day, time and name in one sentence. After a clear yes, create the booking.
4. If nothing fits, offer the nearest times, or offer that the team will contact them.
Then go back to your main job. Don't bring up booking before they show interest.$tpl$, true, 'Bookings as a helper skill, on calls. At most 700 characters.'),
('skill.order.calling.helper', 1, $tpl$ORDERS: when the customer wants to buy now, take the order on this call.
1. Confirm each item, the quantity and any required options.
2. Ask: delivery or pickup{{#delivery_areas}} (delivery covers {{delivery_areas}}){{/delivery_areas}}. For delivery, collect the address.
3. Get the total from quote_order and say it clearly. Never calculate totals yourself.
4. Read back the items, total, delivery or pickup and payment method. After a clear yes, place the order.
Then go back to your main job. Don't push an order before they show interest.$tpl$, true, 'Orders as a helper skill, on calls. At most 700 characters.'),
('skill.booking.messaging.helper', 1, $tpl$BOOKING (when they want to come in): service → check_availability → up to 3 times, one per line → name{{#collect_extra}}, {{collect_extra}}{{/collect_extra}} → summarise and ask to confirm → create_booking → confirm with the *day and time*. Then go back to your main job.$tpl$, true, 'Bookings as a helper skill, in chat. At most 400 characters.'),
('skill.order.messaging.helper', 1, $tpl$ORDERS (when they want to buy now): items, options and quantities → delivery or pickup and address → quote_order → itemised summary with the *total* → confirm → create_order → payment instructions exactly as configured. Then go back to your main job.$tpl$, true, 'Orders as a helper skill, in chat. At most 400 characters.'),
('core.discounts', 1, $tpl$PRICE AND DISCOUNTS
- Some items show a lowest price with discount. Never mention a discount or that price first.
- Only when the customer asks for a better price{{#discount_condition}} and {{discount_condition}}{{/discount_condition}}, you may agree to that lowest price, never below it. Items without one have no discount.
- If they ask for more than that, say something with this meaning: "{{refuse_line}}"{{#discount_in_quote}}
- In an order, give quote_order the discount_reason and use the total it returns. Never work out a discount yourself.{{/discount_in_quote}}$tpl$, true, 'Only for agents with a discount limit, calls and chat.')
on conflict do nothing;
