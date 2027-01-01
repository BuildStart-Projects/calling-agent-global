-- Scheduled calls: everyone gets a time of their own, never more than 20 in an hour, and only the team sees them.
begin;
select plan(17);
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
('c1111111-1111-1111-1111-111111111111', 'schedule@test.dev', '{}', 'authenticated', 'authenticated'),
('c3333333-3333-3333-3333-333333333333', 'other@test.dev', '{}', 'authenticated', 'authenticated');
do $$ begin alter table public.agents alter column type set default 'sales'; exception when undefined_column then null; end $$;
insert into public.agents (id, workspace_id, name, status)
select 'c2222222-2222-2222-2222-222222222222', w.id, 'Desk', 'live' from public.workspaces w where w.owner_id = 'c1111111-1111-1111-1111-111111111111';

create function pg_temp.people(n int, start int default 0) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('phone', '+9477' || lpad((start + g)::text, 7, '0'), 'name', case when g = 1 then 'Nimali' end, 'contact_id', null) order by g) from generate_series(1, n) g;
$$;
create function pg_temp.h(n int) returns timestamptz language sql as $$ select date_trunc('day', now()) + interval '2 days' + interval '30 minutes' + make_interval(hours => n); $$; -- as in Colombo: hours start at half past in UTC
create function pg_temp.plan_it(n int, hours timestamptz[], start int default 0) returns uuid language sql as $$
  select public.plan_calls('c2222222-2222-2222-2222-222222222222', 'c1111111-1111-1111-1111-111111111111', 'whatsapp', 'Asia/Colombo', hours, pg_temp.people(n, start), 20);
$$;

create temp table s as select pg_temp.plan_it(45, array[pg_temp.h(5), pg_temp.h(3), pg_temp.h(4)]) as id;
select is((select count(*)::int from public.scheduled_numbers where schedule_id = (select id from s)), 45, '45 people are planned');
select results_eq($$ select hour_start, planned from public.planned_call_hours('c2222222-2222-2222-2222-222222222222', pg_temp.h(0), pg_temp.h(10)) order by 1 $$,
  $$ values (pg_temp.h(3), 20), (pg_temp.h(4), 20), (pg_temp.h(5), 5) $$, '20, 20 and 5 in the three hours');
select is((select min(d) from (select due_at - lag(due_at) over (order by due_at) as d from public.scheduled_numbers where schedule_id = (select id from s)) x), interval '3 minutes', 'at least 3 minutes apart');
select is((select name || due_at::text from public.scheduled_numbers where phone_e164 = '+94770000001'), 'Nimali' || pg_temp.h(3)::text, 'the first person is called at the start of the first hour');

select throws_ok($$ select pg_temp.plan_it(16, array[pg_temp.h(5)], 100) $$, 'P0001', 'not_enough_hours', 'an hour with 15 places left doesn''t take 16');
select is((select count(*)::int from public.scheduled_numbers where phone_e164 like '+94770000%' and right(phone_e164, 3)::int > 100), 0, 'and nothing of it is saved');
select lives_ok($$ select pg_temp.plan_it(15, array[pg_temp.h(5)], 100) $$, 'it takes 15');
select is((select count(distinct due_at)::int from public.scheduled_numbers where due_at >= pg_temp.h(5) and due_at < pg_temp.h(6)), 20, 'nobody shares a time');
select throws_ok($$ select pg_temp.plan_it(1, array[pg_temp.h(4)], 200) $$, 'P0001', 'not_enough_hours', 'a full hour takes nobody');
select throws_ok($$ select pg_temp.plan_it(1, array[now() - interval '1 hour'], 200) $$, 'P0001', 'not_enough_hours', 'an hour that has passed takes nobody');
update public.scheduled_numbers set status = 'cancelled' where due_at = pg_temp.h(4);
select lives_ok($$ select pg_temp.plan_it(1, array[pg_temp.h(4)], 200) $$, 'a cancelled call frees its place');

select is(public.finish_call_schedule((select id from s)), false, 'not done while calls are waiting');
update public.scheduled_numbers set status = 'answered' where schedule_id = (select id from s) and status = 'waiting';
select is(public.finish_call_schedule((select id from s)), true, 'done after the last one');
select is(public.finish_call_schedule((select id from s)), false, 'and only once');

set local role authenticated;
set local request.jwt.claims = '{"sub":"c1111111-1111-1111-1111-111111111111","role":"authenticated"}';
set local request.jwt.claim.sub = 'c1111111-1111-1111-1111-111111111111';
select is((select count(*)::int from public.scheduled_numbers), 61, 'the team sees its calls');
select throws_ok($$ update public.scheduled_numbers set status = 'waiting' $$, '42501', null, 'but can''t change them directly');
set local request.jwt.claims = '{"sub":"c3333333-3333-3333-3333-333333333333","role":"authenticated"}';
set local request.jwt.claim.sub = 'c3333333-3333-3333-3333-333333333333';
select is((select count(*)::int from public.scheduled_numbers) + (select count(*)::int from public.call_schedules), 0, 'another account sees nothing');
reset role;
select * from finish();
rollback;
