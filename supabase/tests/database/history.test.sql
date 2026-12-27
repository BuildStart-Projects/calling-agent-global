begin;
select plan(17);
insert into auth.users (id, email, raw_user_meta_data, aud, role) values ('66666666-6666-6666-6666-666666666666', 'hi@test.dev', '{"timezone":"UTC"}', 'authenticated', 'authenticated');
set local request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}';
set local request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
create temp table t as select public.new_agent('sales', 'Shop') as agent;
grant select on t to authenticated;
create function pg_temp.data(p text) returns jsonb language sql as $$ select data #> string_to_array(p, '.') from public.agent_blueprints where agent_id = (select agent from t) $$;
create function pg_temp.fields(f jsonb) returns jsonb language sql as $$ select public.set_agent_fields((select agent from t), f) $$;

select is(pg_temp.fields('[{"path":"policies.delivery.fee","value":300,"meta":{"source":"user","locked":true}}]'), '[{"path":"policies.delivery.fee","before":null,"meta":null}]', 'the values from before are returned');
select is(pg_temp.data('policies.delivery.fee'), '300', 'missing parents are created');
select is(pg_temp.fields('[{"path":"policies.delivery.fee","value":400,"meta":{"source":"ai"}},{"path":"policies.delivery.areas","value":"Town","meta":{"source":"ai"}}]') -> 0 -> 'before', '300', 'several at once');
select is(pg_temp.data('policies.delivery'), '{"fee":400,"areas":"Town"}', 'both are saved');
select is((select field_meta -> 'policies.delivery.fee' ->> 'source' from public.agent_blueprints where agent_id = (select agent from t)), 'ai', 'who set it');
select pg_temp.fields('[{"path":"policies.delivery.fee","value":null,"meta":null}]');
select is(pg_temp.data('policies.delivery'), '{"areas":"Town"}', 'null removes the value');
select ok((select not field_meta ? 'policies.delivery.fee' from public.agent_blueprints where agent_id = (select agent from t)), 'and who set it');
select throws_ok($$ select pg_temp.fields('[{"path":"a.b;drop","value":1}]') $$, 'invalid_path', 'only simple paths');
select throws_ok($$ select public.set_agent_fields(gen_random_uuid(), '[]') $$, 'not_found', 'unknown agent');

do $$ begin for i in 1..205 loop perform public.record_agent_changes((select agent from t), 'user', 'Change ' || i, '[{"target":"field"}]', 'sales'); end loop; end $$;
select is((select count(*)::int from public.agent_blueprint_versions where agent_id = (select agent from t)), 200, 'the last 200 are kept');
select is((select change_summary from public.agent_blueprint_versions where agent_id = (select agent from t) order by version desc limit 1), 'Change 205', 'the newest is there');

select throws_ok($$ insert into public.orchestrator_sessions (agent_id, mode) select agent, 'skill' from t $$, '23514', null, 'a skill chat needs its skill');
select lives_ok($$ insert into public.orchestrator_sessions (agent_id, mode, skill_key) select agent, 'skill', 'sales' from t $$, 'with a skill');
select is((select count(*)::int from public.prompt_templates where active and key in ('orchestrator.base', 'orchestrator.mode.onboarding', 'orchestrator.mode.skill', 'skill.sales.setup', 'skill.booking.setup', 'skill.order.setup', 'generate.skill_suggestion')), 7, 'one active version of every setup text');

set local role authenticated;
select throws_ok($$ select public.set_agent_fields((select agent from t), '[]') $$, '42501', null, 'the server only');
select throws_ok($$ select public.record_agent_changes((select agent from t), 'user', 'x', '[]') $$, '42501', null, 'the server only');
select is((select count(*)::int from public.agent_blueprint_versions), 200, 'the owner can read the history');
reset role;
select * from finish();
rollback;
