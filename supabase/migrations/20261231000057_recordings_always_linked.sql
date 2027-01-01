-- A call's recording always ends up on its call. The calling server reports "recording ready" and "call finished" separately
-- and in any order; a recording that came first used to be dropped. Now it waits here until its call is saved.
create table if not exists public.waiting_recordings (
  engine_call_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  recording_key text not null,
  received_at timestamptz not null default now(),
  primary key (engine_call_id, agent_id)
);
alter table public.waiting_recordings enable row level security; -- no policies: only the backend uses it
revoke all on public.waiting_recordings from anon, authenticated;

-- Both functions take the same lock per call, so a recording and a call that arrive at the same moment can't miss each other.
create or replace function public.link_recording(p_call_id text, p_agent_id uuid, p_key text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('recording:' || p_call_id, 0));
  update public.calls set recording_key = p_key where engine_call_id = p_call_id and agent_id = p_agent_id;
  if found then return true; end if;
  insert into public.waiting_recordings (engine_call_id, agent_id, recording_key) values (p_call_id, p_agent_id, p_key)
  on conflict (engine_call_id, agent_id) do update set recording_key = excluded.recording_key, received_at = now();
  delete from public.waiting_recordings where received_at < now() - interval '30 days'; -- calls that never came
  return false;
end $$;
revoke execute on function public.link_recording(text, uuid, text) from public, anon, authenticated;
grant execute on function public.link_recording(text, uuid, text) to service_role;

create or replace function public.take_waiting_recording()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  perform pg_advisory_xact_lock(hashtextextended('recording:' || new.engine_call_id, 0));
  delete from public.waiting_recordings where engine_call_id = new.engine_call_id and agent_id = new.agent_id returning recording_key into k;
  if k is not null then update public.calls set recording_key = k where id = new.id; end if;
  return null;
end $$;
revoke execute on function public.take_waiting_recording() from public, anon, authenticated;
drop trigger if exists calls_take_waiting_recording on public.calls;
create trigger calls_take_waiting_recording after insert on public.calls for each row execute function public.take_waiting_recording();
