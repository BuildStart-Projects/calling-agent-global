-- Local voice, for one test agent (off for everyone else): a "hello" during her greeting doesn't make her start again, and
-- after a greeting that asks nothing she goes on by herself after about a second. The calling server must know it first.
-- To go back: update public.agent_blueprints set data = data - 'natural_opening', pending_compile = true where data ? 'natural_opening';
update public.agent_blueprints set data = jsonb_set(data, '{natural_opening}', 'true'), pending_compile = true
where agent_id = 'afb7089f-2817-4021-be46-f3a0059a1b0b' and data -> 'natural_opening' is distinct from 'true'::jsonb;
