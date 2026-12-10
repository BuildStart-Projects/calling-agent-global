-- Confirmation calls: the agent calls customers to confirm bookings (automatically the day before, during the day) and
-- orders (before they're sent), or on demand from the Bookings / Orders pages ("Confirm by call", "Confirm all by call").
-- confirmation-dispatcher places the calls in priority order (soonest booking / oldest order first) without overlapping
-- campaigns or callbacks on the same agent. Additive only: existing booking/order flows are unchanged.

-- ───────────────────────────── Bookings / orders: customer confirmation ─────────────────────────────
alter table public.bookings add column if not exists customer_confirmed_at timestamptz;
alter table public.bookings add column if not exists confirm_call_status text;   -- latest confirmation call state (display)
alter table public.orders add column if not exists customer_confirmed_at timestamptz;
alter table public.orders add column if not exists confirm_call_status text;
-- Automatic day-before confirmation calls (booking agents). On by default.
alter table public.booking_settings add column if not exists auto_confirm_calls boolean not null default true;
grant update (auto_confirm_calls) on public.booking_settings to authenticated;

-- A booking moved to another time needs confirming again.
create or replace function public.bookings_reset_confirmation()
returns trigger language plpgsql as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.customer_confirmed_at := null;
    new.confirm_call_status := null;
  end if;
  return new;
end $$;
drop trigger if exists bookings_reset_confirmation on public.bookings;
create trigger bookings_reset_confirmation before update of starts_at on public.bookings
  for each row execute function public.bookings_reset_confirmation();

-- The call a confirmation placed (Calls page label "Confirmation call").
alter table public.calls add column if not exists confirmation_call_id uuid;

-- ───────────────────────────── Queue ─────────────────────────────
create table if not exists public.confirmation_calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  kind text not null check (kind in ('booking','order')),
  booking_id uuid references public.bookings(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  phone_e164 text not null,
  trigger text not null check (trigger in ('auto','manual','bulk')),
  priority_at timestamptz not null,   -- booking start / order time: earliest first
  not_before timestamptz not null default now(),
  not_after timestamptz,              -- give up after this (auto: end of the day-before window; bookings: 1h before start)
  status text not null default 'queued' check (status in
    ('queued','calling','confirmed','cancelled','rescheduled','changes_requested','wrong_number','no_answer','unclear','skipped','failed')),
  attempts int not null default 0,
  next_attempt_at timestamptz,
  locked_at timestamptz,
  dialed_at timestamptz,
  channel text check (channel in ('whatsapp','landline')),
  last_engine_call_id text,
  result_call_id uuid,
  result_note text,
  last_error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'booking' and booking_id is not null and order_id is null) or (kind = 'order' and order_id is not null and booking_id is null))
);
alter table public.confirmation_calls enable row level security;
create index if not exists confirmation_calls_due on public.confirmation_calls (status, priority_at);
create index if not exists confirmation_calls_agent on public.confirmation_calls (agent_id, status);
create index if not exists confirmation_calls_dialed on public.confirmation_calls (agent_id, dialed_at desc) where dialed_at is not null;
create index if not exists confirmation_calls_engine_call on public.confirmation_calls (last_engine_call_id) where last_engine_call_id is not null;
create index if not exists confirmation_calls_booking on public.confirmation_calls (booking_id) where booking_id is not null;
create index if not exists confirmation_calls_order on public.confirmation_calls (order_id) where order_id is not null;
-- At most one open confirmation per booking / order.
create unique index if not exists confirmation_calls_one_open_booking on public.confirmation_calls (booking_id) where status in ('queued','calling');
create unique index if not exists confirmation_calls_one_open_order on public.confirmation_calls (order_id) where status in ('queued','calling');

drop policy if exists "members read" on public.confirmation_calls;
create policy "members read" on public.confirmation_calls for select using (public.is_member(workspace_id));

-- Every minute, like the other dispatchers.
select cron.unschedule('bs-confirmation-dispatcher') where exists (select 1 from cron.job where jobname = 'bs-confirmation-dispatcher');
select cron.schedule('bs-confirmation-dispatcher', '* * * * *', $$select public.invoke_edge('confirmation-dispatcher')$$);

-- The agents' calling tools now include record_confirmation: recompile so the engine gets it (bs-compile-sweep).
update public.agent_blueprints set pending_compile = true where pending_compile is distinct from true;
