-- Skills, phases 3a and 3b: a history of every change (undo and restore), and links between calls, leads, bookings and orders.
-- Only adds columns and functions, so the previous functions keep working.

-- ───────────────────────────── History ─────────────────────────────
alter table public.agent_blueprint_versions
  add column changes jsonb not null default '[]'::jsonb,   -- [{target, key, label, text, before, after}]
  add column skill_key text;

-- Sets or removes (null) values in what the agent knows. One statement at a time per agent, so the chat and a form that
-- save at the same moment never lose each other's change. p_fields: [{"path":"policies.delivery.fee","value":300,"meta":{…}}].
-- Returns the values from before: [{"path","before","meta"}].
create or replace function public.set_agent_fields(p_agent uuid, p_fields jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare bp public.agent_blueprints; f jsonb; keys text[]; out jsonb := '[]'::jsonb; i int; v jsonb;
begin
  select * into bp from public.agent_blueprints where agent_id = p_agent for update;
  if bp.agent_id is null then raise exception 'not_found'; end if;
  bp.data := coalesce(bp.data, '{}'::jsonb); bp.field_meta := coalesce(bp.field_meta, '{}'::jsonb);
  for f in select * from jsonb_array_elements(p_fields) loop
    if f ->> 'path' !~ '^[a-z_]+(\.[a-z_]+){0,3}$' then raise exception 'invalid_path'; end if;
    keys := string_to_array(f ->> 'path', '.');
    out := out || jsonb_build_object('path', f ->> 'path', 'before', bp.data #> keys, 'meta', bp.field_meta -> (f ->> 'path'));
    v := f -> 'value';
    if v is null or v in ('null'::jsonb, '""'::jsonb) then
      bp.data := bp.data #- keys;
    else
      for i in 1 .. array_length(keys, 1) - 1 loop
        if jsonb_typeof(bp.data #> keys[1:i]) is distinct from 'object' then bp.data := jsonb_set(bp.data, keys[1:i], '{}'::jsonb, true); end if;
      end loop;
      bp.data := jsonb_set(bp.data, keys, v, true);
    end if;
    if f -> 'meta' is null or f -> 'meta' = 'null'::jsonb then bp.field_meta := bp.field_meta - (f ->> 'path');
    else bp.field_meta := jsonb_set(bp.field_meta, array[f ->> 'path'], f -> 'meta', true); end if;
  end loop;
  update public.agent_blueprints set data = bp.data, field_meta = bp.field_meta, pending_compile = true where agent_id = p_agent;
  return out;
end $$;

-- Adds one entry to the history and keeps the last 200. Returns its id.
create or replace function public.record_agent_changes(p_agent uuid, p_by text, p_summary text, p_changes jsonb, p_skill text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v int; new_id uuid;
begin
  update public.agent_blueprints set version = version + 1, pending_compile = true where agent_id = p_agent returning version into v;
  if v is null then raise exception 'not_found'; end if;
  insert into public.agent_blueprint_versions (agent_id, version, snapshot, change_summary, changed_by, changes, skill_key)
    values (p_agent, v, '{}'::jsonb, left(p_summary, 500), p_by, p_changes, p_skill) returning id into new_id;
  delete from public.agent_blueprint_versions where agent_id = p_agent and version <= v - 200;
  return new_id;
end $$;
revoke execute on function public.set_agent_fields, public.record_agent_changes from public, anon, authenticated;
grant execute on function public.set_agent_fields, public.record_agent_changes to service_role;

-- ───────────────────────────── Links ─────────────────────────────
alter table public.bookings add column engine_call_id text, add column conversation_id uuid references public.conversations(id) on delete set null;
alter table public.orders   add column engine_call_id text, add column conversation_id uuid references public.conversations(id) on delete set null;
alter table public.leads    add column engine_call_id text, add column conversation_id uuid references public.conversations(id) on delete set null,
  add column booking_id uuid references public.bookings(id) on delete set null,
  add column order_id   uuid references public.orders(id)   on delete set null;
create index bookings_call on public.bookings (engine_call_id) where engine_call_id is not null;
create index orders_call   on public.orders   (engine_call_id) where engine_call_id is not null;
create index leads_booking on public.leads (booking_id) where booking_id is not null;
create index leads_order   on public.leads (order_id) where order_id is not null;
create index bookings_contact on public.bookings (contact_id, created_at desc);
create index orders_contact   on public.orders   (contact_id, created_at desc);
create index leads_contact    on public.leads    (contact_id, created_at desc);
