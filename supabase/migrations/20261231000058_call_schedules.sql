-- Scheduled calls: the owner gives numbers and hours, and the agent calls them then, as a normal outgoing call (no campaign
-- and no script). At most 20 calls an hour per agent. Also keeps the single "call now" calls (no schedule). Additive only.

create table if not exists public.call_schedules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  channel text not null default 'whatsapp' check (channel in ('whatsapp','landline')),
  status text not null default 'active' check (status in ('active','done','cancelled')),
  timezone text not null default 'UTC',   -- the one the owner picked the hours in
  created_by uuid,
  told_waiting_at timestamptz,            -- the owner was told once that the calls can't go out
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.scheduled_numbers (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid references public.call_schedules(id) on delete cascade, -- null: "call now"
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  phone_e164 text not null,
  name text,
  channel text not null default 'whatsapp' check (channel in ('whatsapp','landline')),
  due_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting','calling','answered','no_answer','failed','cancelled')),
  next_attempt_at timestamptz,            -- set only when the call couldn't be placed at its time
  locked_at timestamptz,
  dialed_at timestamptz,
  engine_call_id text,
  call_id uuid,                           -- calls.id
  note text,                              -- why it waits or why it didn't work, in plain words
  created_at timestamptz not null default now()
);
alter table public.call_schedules enable row level security;
alter table public.scheduled_numbers enable row level security;
create index if not exists call_schedules_agent on public.call_schedules (agent_id, created_at desc);
create index if not exists scheduled_numbers_due on public.scheduled_numbers (due_at) where status = 'waiting';
create index if not exists scheduled_numbers_agent on public.scheduled_numbers (agent_id, due_at);
create index if not exists scheduled_numbers_dialed on public.scheduled_numbers (agent_id, dialed_at) where dialed_at is not null;
create index if not exists scheduled_numbers_schedule on public.scheduled_numbers (schedule_id);
create index if not exists scheduled_numbers_engine_call on public.scheduled_numbers (engine_call_id) where engine_call_id is not null;

drop policy if exists "members read" on public.call_schedules;
create policy "members read" on public.call_schedules for select using (public.is_member(workspace_id));
drop policy if exists "members read" on public.scheduled_numbers;
create policy "members read" on public.scheduled_numbers for select using (public.is_member(workspace_id));
revoke insert, update, delete, truncate on public.call_schedules, public.scheduled_numbers from anon, authenticated;

-- How many calls are already planned in each hour of a day (hours counted from p_from).
create or replace function public.planned_call_hours(p_agent uuid, p_from timestamptz, p_to timestamptz)
returns table (hour_start timestamptz, planned int) language sql stable security definer set search_path = public as $$
  select date_bin('1 hour', due_at, p_from), count(*)::int from public.scheduled_numbers
   where agent_id = p_agent and schedule_id is not null and status <> 'cancelled' and due_at >= p_from and due_at < p_to group by 1;
$$;

-- Saves a schedule and gives every person a time of their own. Each hour has p_max places, evenly apart (20 = every 3 minutes);
-- places that other schedules of this agent already have are skipped. One at a time per agent, so an hour can't be filled twice.
create or replace function public.plan_calls(p_agent uuid, p_by uuid, p_channel text, p_tz text, p_hours timestamptz[], p_people jsonb, p_max int)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  ws uuid; sid uuid; h timestamptz; place int; i int := 0; n int := jsonb_array_length(p_people);
  step interval := make_interval(secs => floor(3600.0 / p_max)); taken int[];
begin
  select workspace_id into ws from public.agents where id = p_agent;
  if ws is null or n = 0 then raise exception 'nothing_to_plan'; end if;
  perform pg_advisory_xact_lock(hashtextextended('plan_calls:' || p_agent, 0));
  insert into public.call_schedules (workspace_id, agent_id, channel, timezone, created_by) values (ws, p_agent, p_channel, p_tz, p_by) returning id into sid;
  for h in select distinct x from unnest(p_hours) x order by x loop
    exit when i >= n;
    if h < now() then continue; end if;
    select coalesce(array_agg(floor(extract(epoch from due_at - h) / extract(epoch from step))::int), '{}') into taken
      from public.scheduled_numbers where agent_id = p_agent and schedule_id is not null and status <> 'cancelled' and due_at >= h and due_at < h + interval '1 hour';
    for place in 0 .. p_max - 1 loop
      exit when i >= n;
      if place = any (taken) then continue; end if;
      insert into public.scheduled_numbers (schedule_id, workspace_id, agent_id, contact_id, phone_e164, name, channel, due_at)
      values (sid, ws, p_agent, (p_people->i->>'contact_id')::uuid, p_people->i->>'phone', p_people->i->>'name', p_channel, h + place * step);
      i := i + 1;
    end loop;
  end loop;
  if i < n then raise exception 'not_enough_hours'; end if;
  return sid;
end $$;

-- Marks a schedule as done when nothing is left to call. True only for the one who did it, so the owner is told once.
create or replace function public.finish_call_schedule(p_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.call_schedules s set status = 'done', finished_at = now()
   where s.id = p_id and s.status = 'active' and not exists (select 1 from public.scheduled_numbers n where n.schedule_id = p_id and n.status in ('waiting','calling'));
  return found;
end $$;

revoke all on function public.planned_call_hours(uuid, timestamptz, timestamptz), public.plan_calls(uuid, uuid, text, text, timestamptz[], jsonb, int), public.finish_call_schedule(uuid) from public, anon, authenticated;
grant execute on function public.planned_call_hours(uuid, timestamptz, timestamptz), public.plan_calls(uuid, uuid, text, text, timestamptz[], jsonb, int), public.finish_call_schedule(uuid) to service_role;

insert into public.platform_settings (key, value) values ('call_schedules', '{"max_per_hour": 20, "first_hour": 8, "last_hour": 21, "max_people": 500}') on conflict (key) do nothing;

do $$ declare t text; begin
  foreach t in array array['call_schedules','scheduled_numbers'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select cron.unschedule('bs-schedule-dispatcher') where exists (select 1 from cron.job where jobname = 'bs-schedule-dispatcher');
select cron.schedule('bs-schedule-dispatcher', '* * * * *', $$select public.invoke_edge('schedule-dispatcher')$$);
