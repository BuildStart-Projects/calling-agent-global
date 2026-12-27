begin;
select plan(20);

insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('88888888-8888-8888-8888-888888888881', 'an1@test.dev', '{"timezone":"UTC"}', 'authenticated', 'authenticated'),
  ('88888888-8888-8888-8888-888888888882', 'an2@test.dev', '{"timezone":"UTC"}', 'authenticated', 'authenticated');
-- These accounts may have several agents.
update public.plans set limits = jsonb_set(coalesce(limits, '{}'::jsonb), '{max_agents}', '20');
create function pg_temp.be(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', p_user, true); $$;
create function pg_temp.name_of(p uuid) returns text language sql security definer as $$ select name || '|' || name_source from public.agents where id = p $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.be('88888888-8888-8888-8888-888888888881') \g /dev/null
create temp table t as select public.new_agent('sales') as a, public.new_agent('booking') as b, public.new_agent('order', 'Kandy branch') as c, public.new_agent('sales', 'kandy BRANCH') as d;
grant select on t to authenticated;

-- New agents
select is(pg_temp.name_of(a), 'New agent|auto', 'without a name an agent starts as "New agent"') from t;
select is(pg_temp.name_of(b), 'New agent 2|auto', 'the next one gets a number') from t;
select is(pg_temp.name_of(c), 'Kandy branch|user', 'a typed name belongs to the owner') from t;
select is(pg_temp.name_of(d), 'kandy BRANCH 2|user', 'capitals don''t make a name different') from t;
select is((select array_agg(color order by created_at, id) from public.agents where id in (select a from t union select b from t union select c from t union select d from t)) @> '{0,1,2,3}'::smallint[], true, 'every agent has its own colour');

-- The automatic name
select is(public.set_auto_agent_name((select a from t), 'Anna''s Salon · Sales'), 'Anna''s Salon · Sales', 'the automatic name follows the business');
select is(public.set_auto_agent_name((select b from t), 'Anna''s Salon · Sales'), 'Anna''s Salon · Sales 2', 'and gets a number when it is taken');
select is(public.set_auto_agent_name((select b from t), 'Anna''s Salon · Sales'), 'Anna''s Salon · Sales 2', 'asking again changes nothing');
select is(public.set_auto_agent_name((select c from t), 'Anna''s Salon · Orders'), 'Kandy branch', 'a name the owner typed is never replaced');

-- Renaming in the dashboard
set local role authenticated;
select lives_ok($$ update public.agents set name = '  Colombo branch ' where id = (select a from t) $$, 'the owner can rename');
select throws_ok($$ update public.agents set name = 'colombo Branch' where id = (select b from t) $$, '23505', null, 'not to a name that is taken');
select throws_ok($$ update public.agents set name = '  ' where id = (select b from t) $$, 'name_empty', 'not to nothing');
select throws_ok($$ update public.agents set color = 5 where id = (select b from t) $$, '42501', null, 'the colour and who named it can''t be set from outside');
select throws_ok($$ select public.set_auto_agent_name((select b from t), 'x') $$, '42501', null, 'only the server sets automatic names');
reset role;
select is(pg_temp.name_of(a), 'Colombo branch|user', 'from then on the name is the owner''s') from t;
select is(public.set_auto_agent_name((select a from t), 'Something else'), 'Colombo branch', 'and stays');

-- Another account
select pg_temp.be('88888888-8888-8888-8888-888888888882') \g /dev/null
create temp table o as select public.new_agent('sales', 'Colombo branch') as a, (select workspace_id from public.agents where id = (select a from t)) as other_ws;
grant select on o to authenticated;
select is(pg_temp.name_of(a), 'Colombo branch|user', 'two accounts can use the same name') from o;

-- Which agents dealt with which customer
insert into public.contacts (id, workspace_id, name, source) select '99999999-0000-0000-0000-000000000001', other_ws, 'Nimal', 'inbound' from o;
insert into public.leads (agent_id, workspace_id, contact_id, intent, source, is_test) select x, other_ws, '99999999-0000-0000-0000-000000000001', 'interested', 'call', test from o, (select a as x, false as test from t union all select b, true from t union all select c, false from t) y;
set local role authenticated;
select is(public.contact_agents((select other_ws from o)), '{}'::jsonb, 'nothing of another account is shown');
select pg_temp.be('88888888-8888-8888-8888-888888888881') \g /dev/null
select is(jsonb_array_length(public.contact_agents((select other_ws from o)) -> '99999999-0000-0000-0000-000000000001'), 2, 'the agents that dealt with a customer, without tests');
select is((public.contact_agents((select other_ws from o)) -> '99999999-0000-0000-0000-000000000001') ? (select b::text from t), false, 'an agent with only a test isn''t one of them');
select * from finish();
rollback;
