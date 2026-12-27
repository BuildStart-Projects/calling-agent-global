-- Skills, phase 1: which skills an agent has. One main skill (its goal) and helper skills (what else it can do).
-- Every existing agent gets its type as its main skill, so nothing changes for it. agents.type stays for now and is
-- always equal to the main skill.
create table public.agent_skills (
  agent_id      uuid not null references public.agents(id) on delete cascade,
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  skill_key     text not null check (skill_key ~ '^[a-z_]{2,40}$'),
  role          text not null check (role in ('main','helper')),
  enabled       boolean not null default false,
  enabled_at    timestamptz,                             -- when it was first switched on; empty and not enabled = still being set up
  settings      jsonb not null default '{}'::jsonb,      -- checked by the skill itself (supabase/functions/_shared/skills)
  skill_version int not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (agent_id, skill_key)
);
create unique index agent_skills_one_main on public.agent_skills (agent_id) where role = 'main' and enabled;
create index agent_skills_workspace on public.agent_skills (workspace_id);
create trigger trg_agent_skills_updated before update on public.agent_skills for each row execute function public.touch_updated_at();

-- Members can read. Only the server writes (edge function agent-skills), so there is no write policy or grant.
alter table public.agent_skills enable row level security;
create policy "members read" on public.agent_skills for select using (public.is_member(workspace_id) or public.is_platform_admin());
revoke insert, update, delete, truncate on public.agent_skills from anon, authenticated;
grant select on public.agent_skills to authenticated;
grant all on public.agent_skills to service_role;

insert into public.agent_skills (agent_id, workspace_id, skill_key, role, enabled, enabled_at)
select id, workspace_id, type, 'main', true, now() from public.agents
on conflict do nothing;

-- New agents: as before, plus the main skill.
create or replace function public.init_agent_children()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare ws public.workspaces;
begin
  select * into ws from public.workspaces where id = new.workspace_id;
  insert into public.agent_blueprints (agent_id, data) values (new.id, jsonb_build_object('business', jsonb_build_object('timezone', ws.timezone, 'currency', ws.currency)));
  insert into public.channel_configs (agent_id, channel, language) values (new.id, 'calling', ws.locale), (new.id, 'messaging', ws.locale);
  insert into public.agent_skills (agent_id, workspace_id, skill_key, role, enabled, enabled_at) values (new.id, new.workspace_id, new.type, 'main', true, now());
  if new.type = 'booking' then
    insert into public.booking_settings (agent_id, timezone) values (new.id, ws.timezone);
  end if;
  return new;
end $function$;
