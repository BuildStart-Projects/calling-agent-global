-- Skills, phase 5: agents.type goes away. An agent is what its skills say.
-- NOT part of the normal deploy. Run it last, when the new functions and the new dashboard are live and work: move this
-- file to supabase/migrations/ and run the migrations. It can't be undone, so back up the database first.
-- The previous version of the functions and of the dashboard doesn't work any more after this.

create or replace function public.init_agent_children()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare ws public.workspaces;
begin
  select * into ws from public.workspaces where id = new.workspace_id;
  insert into public.agent_blueprints (agent_id, data) values (new.id, jsonb_build_object('business', jsonb_build_object('timezone', ws.timezone, 'currency', ws.currency)));
  insert into public.channel_configs (agent_id, channel, language) values (new.id, 'calling', ws.locale), (new.id, 'messaging', ws.locale);
  return new;
end $$;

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
  insert into public.agents (workspace_id, name, name_source)
    values (ws.id, coalesce(nullif(trim(p_name), ''), 'New agent'), case when nullif(trim(p_name), '') is null then 'auto' else 'user' end) returning id into new_id;
  insert into public.agent_skills (agent_id, workspace_id, skill_key, role, enabled, enabled_at) values (new_id, ws.id, p_main, 'main', true, now());
  update public.channel_configs set synced_from_calling = true where agent_id = new_id and channel = 'messaging';
  return new_id;
end $$;
drop function public.create_agent(text, text);

create or replace function public.set_agent_skills(p_agent uuid, p_skills jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a public.agents;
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
  if not exists (select 1 from public.agent_skills where agent_id = p_agent and role = 'main' and enabled) then raise exception 'no_main_skill'; end if;
  update public.agent_blueprints set pending_compile = true where agent_id = p_agent;
end $$;

-- Admin dashboard: the skills that are on, main skill first.
create function public.agent_skill_keys(p_agent uuid)
returns text[] language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(skill_key order by (role = 'main') desc, skill_key), '{}') from public.agent_skills where agent_id = p_agent and enabled;
$$;
revoke all on function public.agent_skill_keys(uuid) from public, anon, authenticated;

drop function public.admin_agents(text, integer);
create function public.admin_agents(p_q text DEFAULT NULL::text, p_limit integer DEFAULT 100)
 RETURNS TABLE(id uuid, name text, skills text[], status text, wa_status text, wa_phone text, workspace_id uuid, workspace_name text, calls_30d bigint, ai_messages_30d bigint, credits_30d numeric, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_admin();
  return query
  select a.id, a.name, public.agent_skill_keys(a.id), a.status, a.wa_status, a.wa_phone, a.workspace_id, w.name,
    (select count(*) from public.calls c where c.agent_id = a.id and c.created_at >= now() - interval '30 days'),
    (select count(*) from public.messages m join public.conversations cv on cv.id = m.conversation_id where cv.agent_id = a.id and m.sender = 'ai' and m.created_at >= now() - interval '30 days'),
    (select coalesce(sum(e.credits), 0) from public.usage_events e where e.agent_id = a.id and e.created_at >= now() - interval '30 days'),
    a.created_at
  from public.agents a join public.workspaces w on w.id = a.workspace_id
  where p_q is null or p_q = '' or a.name ilike '%' || p_q || '%' or w.name ilike '%' || p_q || '%' or a.wa_phone ilike '%' || p_q || '%'
  order by a.created_at desc limit least(p_limit, 300);
end $function$;
revoke all on function public.admin_agents(text, integer) from public, anon;
grant execute on function public.admin_agents(text, integer) to authenticated;

create or replace function public.admin_workspace_detail(ws uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare out jsonb;
begin
  perform public.require_admin();
  select jsonb_build_object(
    'workspace', to_jsonb(w) - 'stripe_customer_id' || jsonb_build_object('has_stripe', w.stripe_customer_id is not null),
    'plan', (select to_jsonb(p) from public.plans p where p.id = w.plan_id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'email', u.email, 'name', pr.full_name, 'last_sign_in_at', u.last_sign_in_at)), '[]') from public.workspace_members m join auth.users u on u.id = m.user_id left join public.profiles pr on pr.id = m.user_id where m.workspace_id = ws),
    'agents', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'skills', public.agent_skill_keys(a.id), 'status', a.status, 'wa_status', a.wa_status, 'wa_phone', a.wa_phone, 'created_at', a.created_at) order by a.created_at), '[]') from public.agents a where a.workspace_id = ws),
    'lots', (select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at desc), '[]') from (select * from public.credit_lots where workspace_id = ws order by created_at desc limit 30) l),
    'ledger', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (select id, delta, reason, agent_kind, balance_after, note, created_at from public.credit_ledger where workspace_id = ws order by created_at desc limit 50) x),
    'usage_by_kind_30d', (select coalesce(jsonb_object_agg(k, c), '{}') from (select agent_kind k, round(sum(credits), 2) c from public.usage_events where workspace_id = ws and created_at >= now() - interval '30 days' group by 1) z),
    'payments', (select coalesce(jsonb_agg(to_jsonb(pm) order by pm.created_at desc), '[]') from (select id, kind, amount_minor, currency, status, credits_granted, created_at from public.payments where workspace_id = ws order by created_at desc limit 30) pm)
  ) into out from public.workspaces w where w.id = ws;
  return out;
end $function$;

-- The texts per type were replaced by the skill.* texts. They stay saved.
update public.prompt_templates set active = false where active and (key like 'calling.type.%' or key like 'messaging.type.%' or key like 'orchestrator.type.%');

alter table public.agents drop column type;
