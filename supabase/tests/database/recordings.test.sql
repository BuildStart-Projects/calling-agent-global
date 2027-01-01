-- A recording is linked to its call whichever of the two arrives first.
begin;
select plan(8);
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
('b1111111-1111-1111-1111-111111111111', 'recordings@test.dev', '{}', 'authenticated', 'authenticated');
do $$ begin alter table public.agents alter column type set default 'sales'; exception when undefined_column then null; end $$;
insert into public.agents (id, workspace_id, name, status)
select 'b2222222-2222-2222-2222-222222222222', w.id, 'Desk', 'paused' from public.workspaces w where w.owner_id = 'b1111111-1111-1111-1111-111111111111';

-- As the webhook saves a call: an upsert that doesn't mention the recording.
create function pg_temp.save_call(cid text, secs int) returns void language sql as $$
  insert into public.calls (agent_id, workspace_id, engine_call_id, direction, duration_seconds)
  select a.id, a.workspace_id, cid, 'outbound', secs from public.agents a where a.id = 'b2222222-2222-2222-2222-222222222222'
  on conflict (engine_call_id) do update set duration_seconds = excluded.duration_seconds;
$$;

select is(public.link_recording('rec-first', 'b2222222-2222-2222-2222-222222222222', 'a/rec-first.wav'), false, 'recording first: it waits');
select pg_temp.save_call('rec-first', 10);
select is((select recording_key from public.calls where engine_call_id = 'rec-first'), 'a/rec-first.wav', 'recording first: linked when the call is saved');
select is((select count(*)::int from public.waiting_recordings where engine_call_id = 'rec-first'), 0, 'nothing left waiting');

select pg_temp.save_call('call-first', 10);
select is(public.link_recording('call-first', 'b2222222-2222-2222-2222-222222222222', 'a/call-first.wav'), true, 'call first: linked at once');
select pg_temp.save_call('call-first', 12);
select is((select recording_key || duration_seconds from public.calls where engine_call_id = 'call-first'), 'a/call-first.wav12', 'saving the call again keeps the recording');

select is(public.link_recording('call-first', 'b2222222-2222-2222-2222-222222222222', 'a/call-first.wav'), true, 'the same message twice does no harm');

set local role authenticated;
select throws_ok($$ select public.link_recording('call-first', 'b2222222-2222-2222-2222-222222222222', 'x') $$, '42501', null, 'members cannot link recordings');
select throws_ok($$ select * from public.waiting_recordings $$, '42501', null, 'members cannot read waiting recordings');
reset role;
select * from finish();
rollback;
