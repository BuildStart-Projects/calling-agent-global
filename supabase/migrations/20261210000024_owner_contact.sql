-- Owner's contact number (Calls page): where "customer wants a person" WhatsApp alerts go, for every agent and every
-- kind of call (inbound, campaign, booking, order, WhatsApp, landline). Additive only.
--
-- workspaces.owner_phone_e164 is the account-wide number. Saving it also sets agents.handoff_phone_e164 on every agent
-- in the workspace (the existing per-agent number the handoff tool already uses), and new agents start with it.
-- An agent's own number (set in agent setup) still takes precedence until the owner saves a new account-wide number.

alter table public.workspaces add column if not exists owner_phone_e164 text;

create or replace function public.set_owner_contact(p_workspace uuid, p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if p_workspace is null or not public.is_owner_or_admin(p_workspace) then raise exception 'not_allowed'; end if;
  if length(digits) < 8 or length(digits) > 15 then raise exception 'invalid_phone'; end if;
  -- Alerts are sent from the agents' WhatsApp numbers; WhatsApp can't deliver a message to the sending number itself.
  if exists (select 1 from public.agents where workspace_id = p_workspace and wa_phone is not null
             and regexp_replace(wa_phone, '\D', '', 'g') = digits) then
    raise exception 'same_as_agent_number';
  end if;
  update public.workspaces set owner_phone_e164 = '+' || digits where id = p_workspace;
  update public.agents set handoff_phone_e164 = '+' || digits, handoff_verified_at = null
   where workspace_id = p_workspace and handoff_phone_e164 is distinct from '+' || digits;
  return '+' || digits;
end $$;
revoke all on function public.set_owner_contact(uuid, text) from public, anon;
grant execute on function public.set_owner_contact(uuid, text) to authenticated;

-- New agents start with the account's number.
create or replace function public.agents_default_handoff_phone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.handoff_phone_e164 is null then
    select owner_phone_e164 into new.handoff_phone_e164 from public.workspaces where id = new.workspace_id;
  end if;
  return new;
end $$;
drop trigger if exists agents_default_handoff_phone on public.agents;
create trigger agents_default_handoff_phone before insert on public.agents
  for each row execute function public.agents_default_handoff_phone();

-- The handoff tool now also takes customer_name and details: recompile every agent so the engine gets the new tool
-- declarations (picked up by the bs-compile-sweep cron within 5 minutes; no prompt text changes).
update public.agent_blueprints set pending_compile = true where pending_compile is distinct from true;
