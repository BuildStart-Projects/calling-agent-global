-- Local market on the global platform (reports/LOCAL_INTEGRATION.md, Phases 1–2).
-- Additive only. Every existing row stays 'global'; global behaviour is unchanged. New admin actions are gated by
-- feature_flags.local_market / feature_flags.landline (both false until switched on in superadmin).

-- ───────────────────────────── 1. Market columns ─────────────────────────────
alter table public.workspaces add column if not exists market text not null default 'global' check (market in ('global','local'));
alter table public.plans      add column if not exists market text not null default 'global' check (market in ('global','local'));
alter table public.calls      add column if not exists channel text not null default 'whatsapp' check (channel in ('whatsapp','landline'));
alter table public.campaigns  add column if not exists channel text not null default 'whatsapp' check (channel in ('whatsapp','landline'));
alter table public.conversations add column if not exists limit_notice_at timestamptz;
-- Translated fixed contact-limit message (D14/D23), cached per agent; used only by local workspaces.
alter table public.channel_configs add column if not exists limit_message text;
create index if not exists workspaces_market_idx on public.workspaces (market) where market = 'local';

-- Pause reasons used by local cycles (existing values kept).
alter table public.agents drop constraint if exists agents_pause_reason_check;
alter table public.agents add constraint agents_pause_reason_check check (pause_reason in ('user','no_credits','admin','cycle_ended'));
alter table public.campaigns drop constraint if exists campaigns_pause_reason_check;
alter table public.campaigns add constraint campaigns_pause_reason_check
  check (pause_reason in ('user','no_credits','agent_offline','failure_rate','admin','cycle_ended','minutes_exhausted'));

-- Only the service role (admin-api / migrations) may change a workspace's or plan's market. Not in client grants either.
create or replace function public.guard_market_change()
returns trigger language plpgsql as $$
begin
  if new.market is distinct from old.market and coalesce(auth.role(), 'service_role') <> 'service_role' then
    raise exception 'market_locked' using hint = 'Only the superadmin can change the market.';
  end if;
  return new;
end $$;
drop trigger if exists trg_workspaces_market_guard on public.workspaces;
create trigger trg_workspaces_market_guard before update of market on public.workspaces for each row execute function public.guard_market_change();
drop trigger if exists trg_plans_market_guard on public.plans;
create trigger trg_plans_market_guard before update of market on public.plans for each row execute function public.guard_market_change();

-- Local packages are invisible to visitors and other accounts; global plans keep today's rule.
drop policy if exists "plans readable when active" on public.plans;
create policy "plans readable when active" on public.plans for select using (
  (active and market = 'global')
  or (market = 'local' and exists (select 1 from public.workspaces w where w.plan_id = plans.id and public.is_member(w.id)))
  or public.is_platform_admin()
);

-- ───────────────────────────── 2. Cycles & usage tables ─────────────────────────────
create table if not exists public.local_cycles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('scheduled','active','ended','superseded')),
  limits jsonb not null default '{}'::jsonb,
  wa_call_seconds int not null default 0,
  landline_call_seconds int not null default 0,
  contacts_used int not null default 0,
  extra_call_seconds int not null default 0,
  extra_contacts int not null default 0,
  payment_amount_minor bigint, payment_currency text, payment_method text,
  payment_reference text, payment_note text, payment_received_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists local_cycles_one_active on public.local_cycles (workspace_id) where status = 'active';
create index if not exists local_cycles_ws_idx on public.local_cycles (workspace_id, starts_at desc);

create table if not exists public.local_cycle_adjustments (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.local_cycles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('minutes','contacts')),
  amount int not null check (amount <> 0),          -- minutes are stored as seconds
  note text not null check (char_length(note) between 3 and 300),
  payment_amount_minor bigint, payment_currency text, payment_method text, payment_reference text,
  created_by uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.local_cycle_contacts (
  cycle_id uuid not null references public.local_cycles(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  first_sent_at timestamptz not null default now(),
  source text not null,
  primary key (cycle_id, contact_id)
);

create table if not exists public.local_limit_notices (
  cycle_id uuid not null references public.local_cycles(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (cycle_id, contact_id)
);

create table if not exists public.local_call_usage (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.local_cycles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  call_id text not null unique,
  channel text not null check (channel in ('whatsapp','landline')),
  seconds int not null,
  billed_seconds int not null,
  created_at timestamptz not null default now()
);

-- One landline per local account (D19). The SIP password is AES-256-GCM ciphertext (key outside the database).
create table if not exists public.landline_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  extension text not null check (extension ~ '^[A-Za-z0-9._-]{1,64}$'),
  password_enc text not null,
  caller_id text not null check (char_length(caller_id) between 3 and 30),
  max_calls int not null default 2 check (max_calls between 1 and 10),
  inbound_enabled boolean not null default true,
  outbound_enabled boolean not null default true,
  enabled boolean not null default true,
  status text not null default 'unregistered' check (status in ('unregistered','registered','error')),
  last_error text,
  last_registered_at timestamptz,
  last_tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.local_cycles enable row level security;
alter table public.local_cycle_adjustments enable row level security;
alter table public.local_cycle_contacts enable row level security;
alter table public.local_limit_notices enable row level security;
alter table public.local_call_usage enable row level security;
alter table public.landline_lines enable row level security;
revoke all on public.local_cycles, public.local_cycle_adjustments, public.local_cycle_contacts, public.local_limit_notices,
  public.local_call_usage, public.landline_lines from anon, authenticated;

-- Members see their cycles (no payment columns) and adjustments (no payment columns); admins see everything via service role.
create policy "members read own cycles" on public.local_cycles for select using (public.is_member(workspace_id) or public.is_platform_admin());
grant select (id, workspace_id, plan_id, starts_at, ends_at, status, limits, wa_call_seconds, landline_call_seconds, contacts_used,
  extra_call_seconds, extra_contacts, created_at) on public.local_cycles to authenticated;
create policy "members read own adjustments" on public.local_cycle_adjustments for select using (public.is_member(workspace_id) or public.is_platform_admin());
grant select (id, cycle_id, workspace_id, kind, amount, created_at) on public.local_cycle_adjustments to authenticated;

-- Owner-visible landline facts (never the password).
create or replace view public.my_landline with (security_invoker = false) as
  select l.workspace_id, l.agent_id, l.caller_id, l.max_calls, l.enabled, l.status, l.last_registered_at
  from public.landline_lines l
  where public.is_member(l.workspace_id);
revoke all on public.my_landline from anon;
grant select on public.my_landline to authenticated;

-- ───────────────────────────── 3. Cycle functions ─────────────────────────────
-- Next renewal day: 00:00 local time on start day + (cycle_days + 1). 30 days ⇒ 7 Dec → 7 Jan (D22/D27).
create or replace function public.local_cycle_end(p_start timestamptz, p_tz text, p_days int)
returns timestamptz language sql immutable as $$
  select ((date_trunc('day', p_start at time zone coalesce(p_tz, 'Asia/Colombo')) + make_interval(days => coalesce(p_days, 30) + 1))
          at time zone coalesce(p_tz, 'Asia/Colombo'));
$$;

create or replace function public.local_active_cycle(ws uuid)
returns public.local_cycles language sql stable security definer set search_path = public as $$
  select * from public.local_cycles where workspace_id = ws and status = 'active' and ends_at > now() limit 1;
$$;

create or replace function public.local_state(ws uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.local_cycles; w public.workspaces; lim_s bigint; used_s bigint; lim_c int; landline boolean; pl public.plans;
begin
  if not (coalesce(auth.role(), 'service_role') = 'service_role' or public.is_member(ws) or public.is_platform_admin()) then
    raise exception 'not_found';
  end if;
  select * into w from public.workspaces where id = ws;
  if w.id is null or w.market <> 'local' then return jsonb_build_object('market', coalesce(w.market, 'global')); end if;
  c := public.local_active_cycle(ws);
  if c.id is null then
    select * into c from public.local_cycles where workspace_id = ws order by starts_at desc limit 1;
    select * into pl from public.plans where id = coalesce(c.plan_id, w.plan_id);
    return jsonb_build_object('market', 'local', 'active', false, 'plan_name', pl.name,
      'last_ends_at', c.ends_at, 'cycle_id', c.id);
  end if;
  select * into pl from public.plans where id = c.plan_id;
  landline := coalesce((c.limits->>'landline')::int, 0) = 1;
  lim_s := coalesce((c.limits->>'call_minutes')::bigint, 0) * 60 + c.extra_call_seconds;
  used_s := c.wa_call_seconds + case when landline then c.landline_call_seconds else 0 end;
  lim_c := coalesce((c.limits->>'wa_contacts')::int, 0) + c.extra_contacts;
  return jsonb_build_object(
    'market', 'local', 'active', true, 'cycle_id', c.id, 'plan_id', c.plan_id, 'plan_name', pl.name,
    'starts_at', c.starts_at, 'ends_at', c.ends_at,
    'days_left', greatest(0, ceil(extract(epoch from (c.ends_at - now())) / 86400))::int,
    'landline', landline,
    'call_seconds_limit', lim_s, 'call_seconds_used', used_s, 'call_seconds_remaining', greatest(0, lim_s - used_s),
    'wa_call_seconds', c.wa_call_seconds, 'landline_call_seconds', c.landline_call_seconds,
    'extra_call_seconds', c.extra_call_seconds, 'extra_contacts', c.extra_contacts,
    'contacts_limit', lim_c, 'contacts_used', c.contacts_used, 'contacts_remaining', greatest(0, lim_c - c.contacts_used),
    'calling_blocked', used_s >= lim_s, 'contacts_exhausted', c.contacts_used >= lim_c
  );
end $$;

-- Starts a cycle today (renewal day). The previous active cycle is superseded; counters and extras start at 0 (D16/D24).
create or replace function public.local_start_cycle(ws uuid, p_plan uuid, p_payment jsonb default null, p_admin uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare w public.workspaces; pl public.plans; cid uuid; s timestamptz := now();
begin
  select * into w from public.workspaces where id = ws for update;
  if w.id is null then raise exception 'unknown workspace'; end if;
  if w.market <> 'local' then raise exception 'not_local'; end if;
  select * into pl from public.plans where id = p_plan;
  if pl.id is null or pl.market <> 'local' then raise exception 'not_a_local_package'; end if;
  perform pg_advisory_xact_lock(hashtext('local:' || ws::text));
  update public.local_cycles set status = 'superseded' where workspace_id = ws and status in ('active','scheduled');
  insert into public.local_cycles (workspace_id, plan_id, starts_at, ends_at, status, limits, created_by,
    payment_amount_minor, payment_currency, payment_method, payment_reference, payment_note, payment_received_at)
  values (ws, pl.id, s, public.local_cycle_end(s, w.timezone, coalesce((pl.limits->>'cycle_days')::int, 30)), 'active', pl.limits, p_admin,
    (p_payment->>'amount_minor')::bigint, nullif(p_payment->>'currency', ''), nullif(p_payment->>'method', ''),
    nullif(p_payment->>'reference', ''), nullif(p_payment->>'note', ''), case when p_payment ? 'amount_minor' then now() end)
  returning id into cid;
  update public.workspaces set plan_id = pl.id, plan_period_start = s,
    plan_period_end = (select ends_at from public.local_cycles where id = cid) where id = ws;
  return cid;
end $$;

-- Superadmin top-up of the current cycle (D14). Minutes in, stored as seconds. Expires with the cycle (D24).
create or replace function public.local_add_allowance(ws uuid, p_kind text, p_amount int, p_note text, p_payment jsonb default null, p_admin uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.local_cycles; amt int;
begin
  if p_kind not in ('minutes','contacts') then raise exception 'invalid kind'; end if;
  if p_amount = 0 then raise exception 'amount must not be zero'; end if;
  perform pg_advisory_xact_lock(hashtext('local:' || ws::text));
  c := public.local_active_cycle(ws);
  if c.id is null then raise exception 'no_active_cycle' using hint = 'Renew the package first.'; end if;
  amt := case when p_kind = 'minutes' then p_amount * 60 else p_amount end;
  insert into public.local_cycle_adjustments (cycle_id, workspace_id, kind, amount, note, payment_amount_minor, payment_currency, payment_method, payment_reference, created_by)
  values (c.id, ws, p_kind, amt, p_note, (p_payment->>'amount_minor')::bigint, nullif(p_payment->>'currency',''), nullif(p_payment->>'method',''), nullif(p_payment->>'reference',''), p_admin);
  if p_kind = 'minutes' then
    update public.local_cycles set extra_call_seconds = extra_call_seconds + amt where id = c.id;
  else
    update public.local_cycles set extra_contacts = extra_contacts + amt where id = c.id;
  end if;
  return public.local_state(ws);
end $$;

-- A contact counts the first time the platform sends them a message in a cycle (D6/D7).
create or replace function public.local_claim_contact(ws uuid, p_contact uuid, p_source text)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.local_cycles; lim int;
begin
  perform pg_advisory_xact_lock(hashtext('local:' || ws::text));
  c := public.local_active_cycle(ws);
  if c.id is null then return false; end if;
  if exists (select 1 from public.local_cycle_contacts where cycle_id = c.id and contact_id = p_contact) then return true; end if;
  lim := coalesce((c.limits->>'wa_contacts')::int, 0) + c.extra_contacts;
  if c.contacts_used >= lim then return false; end if;
  insert into public.local_cycle_contacts (cycle_id, contact_id, source) values (c.id, p_contact, p_source);
  update public.local_cycles set contacts_used = contacts_used + 1 where id = c.id;
  return true;
end $$;

-- The fixed limit message goes to each contact at most once per cycle (D14). Returns true if it should be sent now.
create or replace function public.local_limit_notice_once(ws uuid, p_contact uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.local_cycles; n int;
begin
  c := public.local_active_cycle(ws);
  if c.id is null then return false; end if;
  insert into public.local_limit_notices (cycle_id, contact_id) values (c.id, p_contact) on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Counts a finished call by the second (D13), idempotent on call_id. Landline seconds count only if the package includes it.
create or replace function public.local_record_call(ws uuid, p_call_id text, p_channel text, p_seconds int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.local_cycles; billed int; landline boolean;
begin
  if p_channel not in ('whatsapp','landline') then raise exception 'invalid channel'; end if;
  perform pg_advisory_xact_lock(hashtext('local:' || ws::text));
  c := public.local_active_cycle(ws);
  if c.id is null then
    select * into c from public.local_cycles where workspace_id = ws order by starts_at desc limit 1;
  end if;
  if c.id is null then return jsonb_build_object('recorded', false, 'reason', 'no_cycle'); end if;
  landline := coalesce((c.limits->>'landline')::int, 0) = 1;
  billed := case when p_channel = 'landline' and not landline then 0 else greatest(0, coalesce(p_seconds, 0)) end;
  insert into public.local_call_usage (cycle_id, workspace_id, call_id, channel, seconds, billed_seconds)
  values (c.id, ws, p_call_id, p_channel, greatest(0, coalesce(p_seconds, 0)), billed)
  on conflict (call_id) do nothing;
  if not found then return jsonb_build_object('recorded', false, 'reason', 'duplicate') || public.local_state(ws); end if;
  if p_channel = 'whatsapp' then
    update public.local_cycles set wa_call_seconds = wa_call_seconds + billed where id = c.id;
  else
    update public.local_cycles set landline_call_seconds = landline_call_seconds + billed where id = c.id;
  end if;
  return jsonb_build_object('recorded', true) || public.local_state(ws);
end $$;

-- Cron: ends cycles whose renewal day has come. Returns the workspaces whose cycle just ended.
create or replace function public.local_roll_cycles()
returns uuid[] language plpgsql security definer set search_path = public as $$
declare ended uuid[];
begin
  with e as (update public.local_cycles set status = 'ended' where status = 'active' and ends_at <= now() returning workspace_id)
  select coalesce(array_agg(distinct workspace_id), '{}') into ended from e;
  return ended;
end $$;

-- Retention (D15): deletes one batch of local chat messages older than the package's chat_retention_days (default 90).
-- Returns the media paths of deleted rows so the Edge Function can remove the files from storage.
create or replace function public.local_purge_old_messages(p_limit int default 2000)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; paths text[];
begin
  with victims as (
    select m.id from public.messages m
    join public.conversations cv on cv.id = m.conversation_id
    join public.agents a on a.id = cv.agent_id
    join public.workspaces w on w.id = a.workspace_id and w.market = 'local'
    left join public.plans p on p.id = w.plan_id
    where m.created_at < now() - make_interval(days => coalesce((p.limits->>'chat_retention_days')::int, 90))
    limit p_limit
  ), del as (
    delete from public.messages m using victims v where m.id = v.id returning m.media_path
  )
  select count(*)::int, coalesce(array_agg(del.media_path) filter (where del.media_path is not null), '{}') into n, paths from del;
  return jsonb_build_object('deleted', n, 'media_paths', to_jsonb(paths));
end $$;

-- Owner picks which agent answers the landline (D26). Only agent_id can change.
create or replace function public.set_landline_agent(p_agent uuid)
returns void language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  select workspace_id into ws from public.agents where id = p_agent;
  if ws is null or not public.is_owner_or_admin(ws) then raise exception 'not_found'; end if;
  update public.landline_lines set agent_id = p_agent, updated_at = now() where workspace_id = ws;
  if not found then raise exception 'no_landline'; end if;
end $$;

-- The landline goes to the account's first agent automatically (D26).
create or replace function public.landline_default_agent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.landline_lines set agent_id = new.id, updated_at = now() where workspace_id = new.workspace_id and agent_id is null;
  return new;
end $$;
drop trigger if exists trg_agents_landline_default on public.agents;
create trigger trg_agents_landline_default after insert on public.agents for each row execute function public.landline_default_agent();

revoke execute on function public.local_start_cycle, public.local_add_allowance, public.local_claim_contact, public.local_limit_notice_once,
  public.local_record_call, public.local_roll_cycles, public.local_purge_old_messages, public.local_active_cycle from public, anon, authenticated;
revoke execute on function public.local_state, public.set_landline_agent from public, anon;
grant execute on function public.local_state, public.set_landline_agent to authenticated;

-- Some GoTrue versions write app_metadata after the auth.users insert, so handle_new_user can't always see market=local.
-- admin-api calls this right after creating the user: converts that brand-new workspace (minutes old, no agents) to local
-- and removes the Free sign-up credits it was just given. Refuses anything older or already in use.
create or replace function public.local_convert_new_workspace(ws uuid, p_business_name text)
returns void language plpgsql security definer set search_path = public as $$
declare w public.workspaces;
begin
  select * into w from public.workspaces where id = ws for update;
  if w.id is null then raise exception 'unknown workspace'; end if;
  if w.market = 'local' then return; end if;
  if w.created_at < now() - interval '10 minutes' or exists (select 1 from public.agents where workspace_id = ws) then
    raise exception 'not_a_new_workspace';
  end if;
  delete from public.credit_ledger where workspace_id = ws;
  delete from public.credit_lots where workspace_id = ws;
  update public.workspaces set market = 'local', name = coalesce(nullif(trim(p_business_name), ''), name), country = 'LK',
    timezone = 'Asia/Colombo', currency = 'LKR', locale = 'si-LK', plan_id = null, plan_period_start = null, plan_period_end = null
  where id = ws;
end $$;
revoke execute on function public.local_convert_new_workspace from public, anon, authenticated;

-- ───────────────────────────── 4. Existing functions: local branches only ─────────────────────────────
create or replace function public.consume_credits(
  ws uuid, p_agent uuid, p_agent_kind text, p_meter text,
  p_input_tokens bigint default 0, p_output_tokens bigint default 0,
  p_seconds numeric default 0, p_units numeric default 0,
  p_model text default null, p_ref_type text default null, p_ref_id text default null,
  p_campaign uuid default null, p_free boolean default false, p_estimated boolean default false
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r_in public.credit_rules; r_out public.credit_rules; r_min public.credit_rules; r_unit public.credit_rules;
  cost numeric := 0;
  secs numeric;
  ev_id uuid;
  lot record;
  left_to_pay numeric;
  take numeric;
  debt_id uuid;
  bal numeric;
begin
  -- Local (quota) workspaces never pay in credits: record the usage event at 0 credits, never debit or create debt.
  if exists (select 1 from public.workspaces w where w.id = ws and w.market = 'local') then p_free := true; end if;
  r_in := public.current_rate(p_meter, 'per_1m_input_tokens');
  r_out := public.current_rate(p_meter, 'per_1m_output_tokens');
  r_min := public.current_rate(p_meter, 'per_minute');
  r_unit := public.current_rate(p_meter, 'per_unit');

  if r_in.id is not null then cost := cost + (p_input_tokens::numeric / 1000000) * r_in.credits; end if;
  if r_out.id is not null then cost := cost + (p_output_tokens::numeric / 1000000) * r_out.credits; end if;
  if r_min.id is not null and p_seconds > 0 then
    secs := case r_min.rounding
      when 'ceil_second' then ceil(p_seconds)
      when 'ceil_minute' then ceil(p_seconds / 60) * 60
      else p_seconds end;
    cost := cost + (secs / 60) * r_min.credits;
  end if;
  if r_unit.id is not null then cost := cost + p_units * r_unit.credits; end if;
  if p_free then cost := 0; end if;
  cost := round(cost, 4);

  insert into public.usage_events (workspace_id, agent_id, agent_kind, meter, input_tokens, output_tokens, seconds, units,
                                   model, credits, rule_snapshot, estimated, ref_type, ref_id, campaign_id)
  values (ws, p_agent, p_agent_kind, p_meter, p_input_tokens, p_output_tokens, p_seconds, p_units, p_model, cost,
          jsonb_build_object('in', r_in.credits, 'out', r_out.credits, 'min', r_min.credits, 'min_rounding', r_min.rounding,
                             'unit', r_unit.credits, 'free', p_free),
          p_estimated, p_ref_type, p_ref_id, p_campaign)
  returning id into ev_id;

  if cost > 0 then
    perform pg_advisory_xact_lock(hashtext('credits:' || ws::text));
    left_to_pay := cost;
    for lot in
      select id, remaining from public.credit_lots
      where workspace_id = ws and remaining > 0 and kind <> 'debt' and (expires_at is null or expires_at > now())
      order by expires_at asc nulls last, created_at asc
      for update
    loop
      exit when left_to_pay <= 0;
      take := least(lot.remaining, left_to_pay);
      update public.credit_lots set remaining = remaining - take where id = lot.id;
      left_to_pay := left_to_pay - take;
    end loop;
    if left_to_pay > 0 then
      select id into debt_id from public.credit_lots where workspace_id = ws and kind = 'debt' order by created_at desc limit 1 for update;
      if debt_id is null then
        insert into public.credit_lots (workspace_id, kind, granted, remaining, source_ref) values (ws, 'debt', 0, -left_to_pay, 'usage');
      else
        update public.credit_lots set remaining = remaining - left_to_pay where id = debt_id;
      end if;
    end if;
    bal := public.wallet_total(ws);
    insert into public.credit_ledger (workspace_id, delta, reason, usage_event_id, agent_kind, balance_after)
    values (ws, -cost, 'usage', ev_id, p_agent_kind, bal);
  else
    bal := public.wallet_total(ws);
  end if;

  return jsonb_build_object('usage_event_id', ev_id, 'credits', cost, 'balance_after', bal);
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  full_name text := nullif(trim(coalesce(meta->>'full_name', meta->>'name', '')), '');
  tz text := meta->>'timezone';
  ws uuid;
  free_id uuid;
begin
  if tz is null or not exists (select 1 from pg_timezone_names where name = tz) then tz := 'UTC'; end if;

  insert into public.profiles (id, full_name, avatar_url)
  values (new.id, full_name, coalesce(meta->>'avatar_url', meta->>'picture'));

  -- Local accounts are created only by the superadmin (admin-api, service role) with app_metadata.market = 'local'.
  -- Clients can't set app_metadata, so every self sign-up (email or Google) takes the unchanged global path below.
  if coalesce(new.raw_app_meta_data->>'market', 'global') = 'local' then
    insert into public.workspaces (name, owner_id, country, timezone, currency, locale, notify_email, market)
    values (coalesce(nullif(trim(meta->>'business_name'), ''), coalesce(split_part(full_name, ' ', 1) || '''s business', 'My business')),
            new.id, 'LK', 'Asia/Colombo', 'LKR', 'si-LK', new.email, 'local')
    returning id into ws;
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
    -- No credit period: admin-api starts the first local cycle (local_start_cycle) in the same request.
    return new;
  end if;

  insert into public.workspaces (name, owner_id, country, timezone, currency, locale, notify_email)
  values (
    coalesce(split_part(full_name, ' ', 1) || '''s business', 'My business'),
    new.id,
    nullif(upper(meta->>'country'), ''),
    tz,
    coalesce(nullif(upper(meta->>'currency'), ''), 'USD'),
    coalesce(nullif(meta->>'locale', ''), 'en-US'),
    new.email
  ) returning id into ws;

  insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');

  select id into free_id from public.plans where key = 'free';
  if free_id is not null then
    perform public.start_plan_period(ws, free_id, now(), now() + interval '1 month', 'signup');
  end if;
  return new;
end $$;

create or replace function public.apply_locale_defaults(p_locale jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare ws public.workspaces; tz text := p_locale->>'timezone';
begin
  select w.* into ws from public.workspaces w where w.owner_id = auth.uid() order by created_at limit 1;
  if ws.id is null or ws.created_at < now() - interval '1 hour' then return; end if;
  -- Local accounts are set up by the superadmin (Sri Lanka, LKR, Sinhala); never overwrite them with browser defaults.
  if ws.market = 'local' then return; end if;
  if tz is null or not exists (select 1 from pg_timezone_names where name = tz) then tz := ws.timezone; end if;
  update public.workspaces set
    timezone = case when timezone = 'UTC' then tz else timezone end,
    country = coalesce(country, nullif(upper(p_locale->>'country'), '')),
    currency = case when currency = 'USD' and coalesce(p_locale->>'currency', '') ~ '^[A-Za-z]{3}$' then upper(p_locale->>'currency') else currency end,
    locale = coalesce(nullif(p_locale->>'locale', ''), locale)
  where id = ws.id;
end $$;

-- Credit-only jobs skip local workspaces (they have no credits; without this they'd get "out of credits" notices).
create or replace function public.run_free_plan_cycles()
returns integer language plpgsql security definer set search_path = public as $$
declare w record; free_id uuid; n int := 0; s timestamptz; e timestamptz;
begin
  select id into free_id from public.plans where key = 'free';
  for w in
    select id, plan_period_end from public.workspaces
    where plan_id = free_id and status = 'active' and market = 'global' and (plan_period_end is null or plan_period_end <= now())
  loop
    s := coalesce(w.plan_period_end, now());
    e := s + interval '1 month';
    while e <= now() loop s := e; e := s + interval '1 month'; end loop;
    perform public.start_plan_period(w.id, free_id, s, e, 'free_cycle');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.credit_reminders()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n_exp int := 0; n_low int := 0; pct numeric;
begin
  for r in
    select l.workspace_id, sum(l.remaining) as amount, min(l.expires_at) as expires_at, array_agg(l.id) as ids
    from public.credit_lots l join public.workspaces w on w.id = l.workspace_id and w.status = 'active' and w.market = 'global'
    where l.kind = 'topup' and l.remaining >= 1 and l.expiry_reminded_at is null
      and l.expires_at > now() and l.expires_at <= now() + interval '14 days'
    group by l.workspace_id
  loop
    insert into public.notifications (workspace_id, type, title, body, link)
    values (r.workspace_id, 'billing', floor(r.amount)::text || ' top-up credits expire soon',
            'They expire on ' || to_char(r.expires_at at time zone 'UTC', 'Mon DD, YYYY') || '. Use them before then. Unused top-up credits can''t be refunded.', '/app/usage');
    update public.credit_lots set expiry_reminded_at = now() where id = any(r.ids);
    n_exp := n_exp + 1;
  end loop;

  select coalesce((value #>> '{}')::numeric, 20) into pct from public.platform_settings where key = 'low_credit_threshold_pct';
  pct := coalesce(pct, 20);
  for r in
    select w.id, b.total, p.monthly_credits
    from public.workspaces w
    join public.wallet_balance b on b.workspace_id = w.id
    left join public.plans p on p.id = w.plan_id
    where w.status = 'active' and w.market = 'global'
      and (w.low_balance_notified_at is null or w.low_balance_notified_at < coalesce(w.plan_period_start, now() - interval '30 days'))
      and b.total < greatest(5, coalesce(p.monthly_credits, 15) * pct / 100)
      and exists (select 1 from public.agents a where a.workspace_id = w.id and a.status in ('live','paused'))
  loop
    insert into public.notifications (workspace_id, type, title, body, link)
    values (r.id, 'billing',
            case when r.total <= 0 then 'You''re out of credits' else 'Credits running low' end,
            case when r.total <= 0 then 'Your agents pause when credits run out. Top up or upgrade to keep them answering.'
                 else 'You have ' || round(r.total, 1)::text || ' credits left. Top up or upgrade so your agents keep answering.' end,
            '/app/billing');
    update public.workspaces set low_balance_notified_at = now() where id = r.id;
    n_low := n_low + 1;
  end loop;
  return jsonb_build_object('expiry', n_exp, 'low', n_low);
end $$;

create or replace function public.can_buy_topup(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.workspaces w
    join public.plans p on p.id = w.plan_id
    join public.subscriptions s on s.workspace_id = w.id
    where w.id = ws
      and w.status = 'active'
      and w.market = 'global'
      and p.key <> 'free' and p.price_minor > 0
      and s.plan_id = w.plan_id
      and s.status in ('active', 'trialing')
      and s.stripe_subscription_id is not null
      and not s.cancel_at_period_end
      and (s.current_period_end is null or s.current_period_end > now())
  )
  and (coalesce(auth.role(), 'service_role') = 'service_role' or public.is_member(ws));
$$;
revoke execute on function public.can_buy_topup(uuid) from public, anon;
grant execute on function public.can_buy_topup(uuid) to authenticated, service_role;

-- Superadmin Users list: + market column and filter (local/global). Same columns otherwise.
drop function if exists public.admin_workspaces(text, int, int);
create or replace function public.admin_workspaces(p_q text default null, p_limit int default 50, p_offset int default 0, p_market text default null)
returns table (id uuid, name text, owner_email text, plan_key text, status text, country text, balance numeric, agents bigint, credits_30d numeric, paid_total_minor bigint, created_at timestamptz, last_active timestamptz, total_count bigint, market text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return query
  with base as (
    select w.*, u.email::text as email, p.key as pkey from public.workspaces w
    join auth.users u on u.id = w.owner_id left join public.plans p on p.id = w.plan_id
    where (p_q is null or p_q = '' or w.name ilike '%' || p_q || '%' or u.email ilike '%' || p_q || '%' or w.id::text = p_q)
      and (p_market is null or w.market = p_market)
  )
  select b.id, b.name, b.email, b.pkey, b.status, b.country,
    (select coalesce(sum(l.remaining), 0) from public.credit_lots l where l.workspace_id = b.id and (l.expires_at is null or l.expires_at > now())),
    (select count(*) from public.agents a where a.workspace_id = b.id),
    (select coalesce(sum(e.credits), 0) from public.usage_events e where e.workspace_id = b.id and e.created_at >= now() - interval '30 days'),
    (select coalesce(sum(pm.amount_minor), 0)::bigint from public.payments pm where pm.workspace_id = b.id and pm.status in ('paid','partially_refunded')),
    b.created_at,
    (select max(e.created_at) from public.usage_events e where e.workspace_id = b.id),
    count(*) over (),
    b.market
  from base b order by b.created_at desc limit least(p_limit, 200) offset greatest(p_offset, 0);
end $$;
revoke execute on function public.admin_workspaces from public, anon;
grant execute on function public.admin_workspaces to authenticated;

-- ───────────────────────────── 5. Seeds & settings ─────────────────────────────
-- Four starter local packages, INACTIVE until the superadmin sets the numbers (nothing hard-coded in the app).
insert into public.plans (key, name, tagline, price_minor, currency, monthly_credits, limits, features, badge, cta_label, active, sort, market)
select v.key, v.name, null, 0, 'LKR', 0,
  coalesce(g.limits, '{}'::jsonb) || jsonb_build_object('call_minutes', 0, 'wa_contacts', 0, 'landline', 0, 'landline_max_lines', 1,
    'cycle_days', 30, 'chat_retention_days', 90),
  '[]'::jsonb, null, null, false, v.sort, 'local'
from (values ('local_free','Free','free',1), ('local_starter','Starter','pro',2), ('local_growth','Growth','pro',3), ('local_enterprise','Enterprise','enterprise',4))
  as v(key, name, base, sort)
left join public.plans g on g.key = v.base and g.market = 'global'
where not exists (select 1 from public.plans p where p.key = v.key);

insert into public.platform_settings (key, value) values ('landline', jsonb_build_object(
  'wss_url', 'wss://pbx01.cloudtelecom.lk:8089/ws',
  'sip_domain', 'pbx01.cloudtelecom.lk',
  'dial_format', 'plus',
  'ice_servers', jsonb_build_array(jsonb_build_object('urls', 'stun:stun.l.google.com:19302')),
  'media_ip', '124.43.80.117',
  'max_call_min', 60
)) on conflict (key) do nothing;

update public.platform_settings
set value = jsonb_build_object('local_market', false, 'landline', false) || value
where key = 'feature_flags';

-- ───────────────────────────── 6. Cron ─────────────────────────────
select cron.schedule('bs-local-cycles', '* * * * *', $$select public.invoke_edge('local-cycles')$$);
select cron.schedule('bs-local-retention', '17 3 * * *', $$select public.invoke_edge('local-cycles', '{"action":"retention"}'::jsonb)$$);
