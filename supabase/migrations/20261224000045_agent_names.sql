-- Agent names: every agent of an account has its own name and colour, so they can be told apart in the dashboard.
-- Only the owner sees the name. Until the owner types one, the name follows the business and the main skill
-- ("Anna's Salon · Bookings"); the edge functions keep it up to date (_shared/agent-names.ts).
-- Only adds columns and functions, so the previous functions keep working.

alter table public.agents
  add column name_source text not null default 'auto' check (name_source in ('auto', 'user')),
  add column color smallint not null default 0 check (color between 0 and 7);   -- a place in the dashboard's list of 8 colours

/** p_name, or "p_name 2", "p_name 3"… when another agent of the account already has it. */
create or replace function public.free_agent_name(p_workspace uuid, p_name text, p_agent uuid default null)
returns text language plpgsql stable security definer set search_path to 'public' as $$
declare base text := left(coalesce(nullif(trim(p_name), ''), 'New agent'), 76); n int := 1; candidate text := base;
begin
  while exists (select 1 from public.agents where workspace_id = p_workspace and lower(name) = lower(candidate) and id is distinct from p_agent) loop
    n := n + 1; candidate := base || ' ' || n;
  end loop;
  return candidate;
end $$;

-- ───────────────────────────── Agents that exist already ─────────────────────────────
-- A colour each, in the order they were made.
update public.agents a set color = x.n from (select id, ((row_number() over (partition by workspace_id order by created_at, id) - 1) % 8)::smallint as n from public.agents) x where x.id = a.id;
-- Names nobody chose ("Sales agent") are replaced once; the others belong to the owner. Then no two in an account are the same.
do $$
declare a record; wanted text;
begin
  update public.agents set name_source = 'user' where name !~* '^(sales|order|booking) agent$';
  for a in select g.id, g.workspace_id, g.name, g.name_source, g.type, b.data -> 'business' ->> 'name' as business
           from public.agents g left join public.agent_blueprints b on b.agent_id = g.id order by g.created_at, g.id loop
    wanted := case when a.name_source = 'user' then a.name
      when nullif(trim(a.business), '') is null then 'New agent'
      else left(trim(a.business), 60) || ' · ' || case a.type when 'booking' then 'Bookings' when 'order' then 'Orders' else initcap(a.type) end end;
    update public.agents set name = '~' || a.id where id = a.id;   -- out of the way of its own old name
    update public.agents set name = public.free_agent_name(a.workspace_id, wanted, a.id) where id = a.id;
  end loop;
end $$;
create unique index agents_name_per_workspace on public.agents (workspace_id, lower(name));

-- ───────────────────────────── New and renamed agents ─────────────────────────────
create or replace function public.agent_name_and_color()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    new.name := public.free_agent_name(new.workspace_id, new.name, new.id);
    -- The colour used least so far, the first one of those.
    select c into new.color from generate_series(0, 7) c left join public.agents a on a.workspace_id = new.workspace_id and a.color = c group by c order by count(a.id), c limit 1;
  else
    new.name := trim(new.name);
    if new.name = '' then raise exception 'name_empty'; end if;
    -- Renamed in the dashboard: from now on the name is the owner's.
    if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role' = 'authenticated' then new.name_source := 'user'; end if;
  end if;
  return new;
end $$;
create trigger trg_agent_new before insert on public.agents for each row execute function public.agent_name_and_color();
create trigger trg_agent_renamed before update of name on public.agents for each row when (new.name is distinct from old.name) execute function public.agent_name_and_color();

-- The automatic name, once the business name or the main skill is known or changes. Never replaces a name the owner typed.
create or replace function public.set_auto_agent_name(p_agent uuid, p_name text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare a public.agents;
begin
  select * into a from public.agents where id = p_agent for update;
  if a.id is null then raise exception 'not_found'; end if;
  if a.name_source <> 'auto' then return a.name; end if;
  a.name := public.free_agent_name(a.workspace_id, p_name, a.id);
  update public.agents set name = a.name where id = a.id and name is distinct from a.name;
  return a.name;
end $$;

-- As before; without a name the agent starts as "New agent" and gets its automatic name while it is taught.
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
  insert into public.agents (workspace_id, name, name_source, type)
    values (ws.id, coalesce(nullif(trim(p_name), ''), 'New agent'), case when nullif(trim(p_name), '') is null then 'auto' else 'user' end, p_main) returning id into new_id;
  -- WhatsApp chat speaks the language and style chosen for calls until the owner changes it.
  update public.channel_configs set synced_from_calling = true where agent_id = new_id and channel = 'messaging';
  return new_id;
end $$;

-- ───────────────────────────── Which agents dealt with which customer ─────────────────────────────
-- For Contacts: {"<contact id>": ["<agent id>", …]}. Uses the rights of the person who asks.
create or replace function public.contact_agents(p_workspace uuid)
returns jsonb language sql stable security invoker set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(contact_id, agents), '{}'::jsonb) from (
    select contact_id, jsonb_agg(distinct agent_id) as agents from (
      select contact_id, agent_id from public.calls where workspace_id = p_workspace
      union select contact_id, agent_id from public.leads where workspace_id = p_workspace and not is_test
      union select contact_id, agent_id from public.orders where workspace_id = p_workspace and not is_test
      union select contact_id, agent_id from public.bookings where workspace_id = p_workspace and not is_test
      union select c.contact_id, c.agent_id from public.conversations c join public.agents a on a.id = c.agent_id where a.workspace_id = p_workspace and not c.is_test
    ) x where contact_id is not null group by contact_id
  ) y;
$$;

revoke all on function public.free_agent_name(uuid, text, uuid), public.agent_name_and_color(), public.set_auto_agent_name(uuid, text), public.contact_agents(uuid) from public, anon, authenticated;
grant execute on function public.set_auto_agent_name(uuid, text) to service_role;
grant execute on function public.contact_agents(uuid) to authenticated;
