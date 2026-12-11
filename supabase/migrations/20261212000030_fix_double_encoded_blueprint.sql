-- Fix: owner edits were saved JSON-encoded twice (the app sent JSON.stringify(value) into a jsonb parameter), so
-- text was stored with its quotes ("BuildStart") and line breaks as literal \n, and that went into agent prompts.
-- 1. update_blueprint_field() unwraps double-encoded values, so older app versions still in open tabs save correctly.
-- 2. One-time clean-up of owner-edited fields (field_meta source = user) that were saved that way.
-- 3. Generated lines that copied a quoted business name ("about \"Name\"") get the quotes removed.
-- Agents whose data changed are recompiled. Nothing else is touched.

-- Unwraps a text that is itself a JSON string literal ("\"abc\"" -> "abc"), up to 5 layers. Anything else is unchanged.
create or replace function public.unwrap_json_text(t text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $function$
declare n int := 0; j jsonb;
begin
  while t is not null and length(t) >= 2 and left(t, 1) = '"' and right(t, 1) = '"' and n < 5 loop
    begin
      j := t::jsonb;
    exception when others then
      exit;
    end;
    exit when jsonb_typeof(j) <> 'string';
    t := j #>> '{}';
    n := n + 1;
  end loop;
  return t;
end $function$;

create or replace function public.update_blueprint_field(p_agent uuid, p_path text, p_value jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  bp public.agent_blueprints;
  keys text[] := string_to_array(p_path, '.');
  new_data jsonb;
begin
  if not public.is_member(public.agent_workspace(p_agent)) then raise exception 'not_found'; end if;
  if p_path !~ '^(business\.(name|industry|description|address|service_area|website|timezone|currency)|hours|policies\.[a-z_]+(\.[a-z_]+)?|collect_fields|goal|tone|notes|emergency_rule|response_time)$' then
    raise exception 'invalid_path';
  end if;
  -- Older app versions sent text JSON-encoded twice: store the plain text.
  if jsonb_typeof(p_value) = 'string' then
    p_value := to_jsonb(public.unwrap_json_text(p_value #>> '{}'));
  end if;
  select * into bp from public.agent_blueprints where agent_id = p_agent for update;
  if p_value is null or p_value = 'null'::jsonb or p_value = '""'::jsonb then
    new_data := bp.data #- keys;
  else
    -- ensure parent objects exist
    if array_length(keys, 1) > 1 and (bp.data #> keys[1:array_length(keys,1)-1]) is null then
      bp.data := jsonb_set(bp.data, keys[1:array_length(keys,1)-1], '{}'::jsonb, true);
    end if;
    new_data := jsonb_set(bp.data, keys, p_value, true);
  end if;
  update public.agent_blueprints set
    data = new_data,
    field_meta = jsonb_set(coalesce(field_meta, '{}'::jsonb), array[p_path], jsonb_build_object('source','user','locked', true, 'updated_at', now()), true),
    version = version + 1,
    pending_compile = true
  where agent_id = p_agent;
  insert into public.agent_blueprint_versions (agent_id, version, snapshot, change_summary, changed_by)
  values (p_agent, bp.version + 1, jsonb_build_object('blueprint', new_data), 'Edited ' || p_path, 'user');
  return new_data;
end $function$;

-- Internal helper (used inside update_blueprint_field, which runs as its owner): not callable by app users.
revoke all on function public.unwrap_json_text(text) from public, anon, authenticated;

-- One-time clean-up of owner-edited text fields.
do $$
declare
  r record;
  m record;
  path text[];
  old_text text;
  new_text text;
  new_data jsonb;
  old_name text;
  new_name text;
  changed boolean;
begin
  for r in select agent_id, data, field_meta, version from public.agent_blueprints loop
    new_data := r.data;
    changed := false;
    for m in select key from jsonb_each(coalesce(r.field_meta, '{}'::jsonb)) e(key, val) where val->>'source' = 'user' loop
      path := string_to_array(m.key, '.');
      if jsonb_typeof(new_data #> path) = 'string' then
        old_text := new_data #>> path;
        new_text := public.unwrap_json_text(old_text);
        if new_text is distinct from old_text then
          new_data := jsonb_set(new_data, path, to_jsonb(new_text), false);
          changed := true;
        end if;
      end if;
    end loop;
    if changed then
      update public.agent_blueprints set data = new_data, version = r.version + 1, pending_compile = true where agent_id = r.agent_id;
      insert into public.agent_blueprint_versions (agent_id, version, snapshot, change_summary, changed_by)
      values (r.agent_id, r.version + 1, jsonb_build_object('blueprint', new_data), 'Removed extra quotes from edited fields', 'system');

      -- Generated lines (greetings, off-topic and handoff lines) that copied the quoted business name.
      old_name := r.data #>> '{business,name}';
      new_name := new_data #>> '{business,name}';
      if old_name is distinct from new_name and new_name is not null and length(new_name) > 0 then
        update public.channel_configs set
          greeting = replace(greeting, '"' || new_name || '"', new_name),
          callback_greeting = replace(callback_greeting, '"' || new_name || '"', new_name),
          missed_call_message = replace(missed_call_message, '"' || new_name || '"', new_name),
          off_topic_reply = replace(off_topic_reply, '"' || new_name || '"', new_name),
          handoff_caller_line = replace(handoff_caller_line, '"' || new_name || '"', new_name),
          welcome_message = replace(welcome_message, '"' || new_name || '"', new_name)
        where agent_id = r.agent_id;
      end if;
    end if;
  end loop;
end $$;
