begin;
select plan(29);

insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('66666666-6666-6666-6666-666666666666', 'sk@test.dev', '{"timezone":"UTC"}', 'authenticated', 'authenticated'),
  ('77777777-7777-7777-7777-777777777777', 'other@test.dev', '{"timezone":"UTC"}', 'authenticated', 'authenticated');
set local request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}';
set local request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
create temp table t as select public.new_agent('sales', 'Shop') as agent;
grant select on t to authenticated;
create function pg_temp.states() returns text language sql as $$ select string_agg(skill_key || ' ' || role || ' ' || case when enabled then 'on' when enabled_at is null then 'setting up' else 'off' end, ', ' order by skill_key) from public.agent_skills where agent_id = (select agent from t) $$;
create function pg_temp.marks(p_name text) returns text language sql as $$ select bookable || ' ' || orderable from public.catalog_items where agent_id = (select agent from t) and name = p_name $$;

-- New agents
select is(pg_temp.states(), 'sales main on', 'a new agent has its main skill');
select throws_ok($$ select public.new_agent('nonsense') $$, 'unknown_skill', 'only skills that have a text can be the main skill');
insert into public.catalog_items (agent_id, kind, name, duration_minutes, ref) values ((select agent from t), 'service', 'Colour', 60, '');
select is(pg_temp.marks('Colour'), 'false false', 'Sales only: items are information');

-- Helpers
select lives_ok($$ select public.set_agent_skills((select agent from t), '[{"skill_key":"booking","role":"helper","enabled":false},{"skill_key":"order","role":"helper","enabled":false}]') $$, 'helpers can be added');
select is(pg_temp.states(), 'booking helper setting up, order helper setting up, sales main on', 'they start as setting up');
insert into public.catalog_items (agent_id, kind, name, duration_minutes, ref) values ((select agent from t), 'service', 'Cut', 30, ''), ((select agent from t), 'product', 'Shampoo', null, '');
select is(pg_temp.marks('Cut'), 'true false', 'an item with a duration can be booked');
select is(pg_temp.marks('Shampoo'), 'false true', 'an item without one can be ordered');
update public.catalog_items set duration_minutes = 20 where name = 'Shampoo' and agent_id = (select agent from t);
select is(pg_temp.marks('Shampoo'), 'true false', 'adding a duration recalculates the marks');
update public.catalog_items set orderable = true where name = 'Shampoo' and agent_id = (select agent from t);
update public.catalog_items set price_minor = 900 where name = 'Shampoo' and agent_id = (select agent from t);
select is(pg_temp.marks('Shampoo'), 'true true', 'marks set by hand stay when something else changes');
insert into public.catalog_items (agent_id, kind, name, bookable, orderable, ref) values ((select agent from t), 'product', 'Info', false, false, '');
select is(pg_temp.marks('Info'), 'false false', 'marks given with a new item are kept');

-- Switching, and the main skill
select public.set_agent_skills((select agent from t), '[{"skill_key":"booking","role":"helper","enabled":true,"settings":{"collect_fields":["name"]}},{"skill_key":"order","role":"helper","enabled":true}]');
select is(pg_temp.states(), 'booking helper on, order helper on, sales main on', 'switched on');
select public.set_agent_skills((select agent from t), '[{"skill_key":"order","role":"helper","enabled":false}]');
select is(pg_temp.states(), 'booking helper on, order helper off, sales main on', 'switched off is not the same as setting up');
select lives_ok($$ select public.set_agent_skills((select agent from t), '[{"skill_key":"sales","role":"helper","enabled":false},{"skill_key":"booking","role":"main","enabled":true}]') $$, 'the main skill can change in one step');
select is(pg_temp.states(), 'booking main on, order helper off, sales helper off', 'the old main skill is off');
select lives_ok($$ select public.set_agent_skills((select agent from t), '[{"skill_key":"order","role":"main","enabled":true},{"skill_key":"booking","role":"helper","enabled":true}]') $$, 'a main skill and a helper can swap, in any order');
select is(pg_temp.states(), 'booking helper on, order main on, sales helper off', 'after the swap');
select throws_ok($$ select public.set_agent_skills((select agent from t), '[{"skill_key":"order","role":"main","enabled":false}]') $$, 'no_main_skill', 'an agent is never without a main skill');
select is(pg_temp.states(), 'booking helper on, order main on, sales helper off', 'a refused change changes nothing');
select throws_ok($$ select public.set_agent_skills((select agent from t), '[{"skill_key":"sales","role":"main","enabled":true}]') $$, '23505', null, 'never two main skills');
select ok((select pending_compile from public.agent_blueprints where agent_id = (select agent from t)), 'the prompt is rebuilt after a change');

-- Test bookings never take a real time
insert into public.booking_settings (agent_id, timezone, slot_interval_minutes, capacity, min_notice_minutes, buffer_minutes) values ((select agent from t), 'UTC', 60, 1, 0, 0);
insert into public.availability_rules (agent_id, weekday, start_time, end_time) select (select agent from t), d, '09:00', '12:00' from generate_series(0, 6) d;
select public.book_slot((select agent from t), (select id from public.catalog_items where name = 'Colour' and agent_id = (select agent from t)), (current_date + 2 + time '10:00') at time zone 'UTC', null, 'Test', '+1', null, null, 'whatsapp');
select is((select count(*)::int from public.get_available_slots((select agent from t), (select id from public.catalog_items where name = 'Colour' and agent_id = (select agent from t)), current_date + 2, current_date + 2)), 2, 'a real booking takes its time');
update public.bookings set is_test = true where agent_id = (select agent from t);
select is((select count(*)::int from public.get_available_slots((select agent from t), (select id from public.catalog_items where name = 'Colour' and agent_id = (select agent from t)), current_date + 2, current_date + 2)), 3, 'a test booking does not');

-- Results and pause reasons
select ok((select pg_get_constraintdef(oid) like '%skill_off%' from pg_constraint where conname = 'campaigns_pause_reason_check'), 'campaigns can pause because a skill is off');
select throws_ok($$ insert into public.calls (agent_id, workspace_id, engine_call_id, direction, outcome) select id, workspace_id, 'x', 'inbound', 'DROP TABLE' from public.agents where id = (select agent from t) $$, '23514', null, 'a result is a simple word');

-- Who can do what
set local role authenticated;
select is((select count(*)::int from public.agent_skills where agent_id = (select agent from t)), 3, 'the owner sees the skills');
select throws_ok($$ update public.agent_skills set enabled = true $$, '42501', null, 'only the server changes them');
select throws_ok($$ select public.set_agent_skills((select agent from t), '[]') $$, '42501', null, 'the function is for the server only');
set local request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","role":"authenticated"}';
set local request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
select is((select count(*)::int from public.agent_skills where agent_id = (select agent from t)), 0, 'another account sees nothing');
reset role;

-- Prompt texts
select is((select count(*)::int from public.prompt_templates where active and key ~ '^skill\.(sales|booking|order)\.(calling|messaging)\.(main|helper)$'), 10, 'all skill texts are there');

select * from finish();
rollback;
