-- Scheduled callbacks: when a caller asks to be called later, the agent agrees a time (or, with no time given, we call
-- that night in the owner's time zone) and the callback-dispatcher places the call at that time. Works for every call:
-- inbound and campaign, WhatsApp and landline, every agent type. Additive only.

-- ───────────────────────────── Calls: "Asked to call later" ─────────────────────────────
alter table public.calls drop constraint if exists calls_outcome_check;
alter table public.calls add constraint calls_outcome_check check (outcome in
  ('booked','ordered','lead','answered','missed','handoff','unanswered','agent_disabled','callback_scheduled'));
-- Set on the call that a scheduled callback placed (so the list can label it "Scheduled callback").
alter table public.calls add column if not exists scheduled_call_id uuid;

-- ───────────────────────────── Scheduled calls ─────────────────────────────
create table if not exists public.scheduled_calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  phone_e164 text not null,
  channel text not null check (channel in ('whatsapp','landline')),
  due_at timestamptz not null,
  time_source text not null check (time_source in ('customer','default_night')),
  requested_text text,            -- what the customer said ("after 6", "tomorrow morning")
  note text,                      -- what to talk about on the callback
  origin_call_id text,            -- engine call id of the call where the callback was promised
  campaign_target_id uuid,
  status text not null default 'scheduled' check (status in ('scheduled','dialing','completed','failed','cancelled')),
  attempts int not null default 0, -- dial attempts that reached the customer's phone (no answer / busy count)
  next_attempt_at timestamptz,     -- retry time; null = due_at
  locked_at timestamptz,
  last_engine_call_id text,
  last_error text,
  result_call_id uuid,             -- calls.id of the callback that connected
  owner_alerted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.scheduled_calls enable row level security;
create index if not exists scheduled_calls_due on public.scheduled_calls (status, due_at);
create index if not exists scheduled_calls_ws on public.scheduled_calls (workspace_id, due_at desc);
create index if not exists scheduled_calls_engine_call on public.scheduled_calls (last_engine_call_id) where last_engine_call_id is not null;
create index if not exists scheduled_calls_origin on public.scheduled_calls (origin_call_id) where origin_call_id is not null;
-- One waiting callback per agent and number: asking again moves it instead of adding another call.
create unique index if not exists scheduled_calls_one_open on public.scheduled_calls (agent_id, phone_e164) where status = 'scheduled';

drop policy if exists "members read" on public.scheduled_calls;
create policy "members read" on public.scheduled_calls for select using (public.is_member(workspace_id));

-- Owners and team members can cancel a waiting callback (they'll call the customer themselves).
create or replace function public.cancel_scheduled_call(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.scheduled_calls;
begin
  select * into r from public.scheduled_calls where id = p_id;
  if r.id is null or not public.is_member(r.workspace_id) then raise exception 'not_found'; end if;
  if r.status <> 'scheduled' then raise exception 'not_cancellable'; end if;
  update public.scheduled_calls set status = 'cancelled', last_error = 'Cancelled by the team', updated_at = now()
   where id = p_id and status = 'scheduled';
end $$;
revoke all on function public.cancel_scheduled_call(uuid) from public, anon;
grant execute on function public.cancel_scheduled_call(uuid) to authenticated;

-- Live updates on the Calls page.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'scheduled_calls') then
    alter publication supabase_realtime add table public.scheduled_calls;
  end if;
end $$;

-- Every minute, like the campaign dispatcher.
select cron.unschedule('bs-callback-dispatcher') where exists (select 1 from cron.job where jobname = 'bs-callback-dispatcher');
select cron.schedule('bs-callback-dispatcher', '* * * * *', $$select public.invoke_edge('callback-dispatcher')$$);
