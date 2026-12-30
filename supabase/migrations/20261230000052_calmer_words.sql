-- Local voice (market = 'local' only): she stressed the wrong parts of some words ("customers ලා", "එකේම", "ඒ ඉල්ලීම").
-- 1. Stability 0.3 -> 0.4, and "customers ලා/ලාට/ලාගේ" are said as one word (pronunciation list).
-- 2. Two more example lines at the end of the Sinhala rules. The text now in use is kept, also what was edited in the dashboard.
-- To go back: set expressive.stability to 0.3 and remove the three words in Superadmin -> Settings, and make the previous
-- version of elevenlabs.sinhala_speech active in the templates; both send the change to the local agents.
do $$
declare
  st jsonb; words jsonb; w jsonb;
  old text; new_body text; v int;
  last_line constant text := '  ✗ අපි ඔබට විසඳුමක් ලබා දෙනවා  ✓ අපි ඒක හදලා දෙන්නම්';
  new_lines constant text := E'\n  ✗ මේ call එකේම බලන්න  ✓ මේ call එකේ බලන්න\n  ✗ ඒ ඉල්ලීම team එකට යොමු කරන්න පුළුවන්  ✓ ඒක team එකට කියන්න පුළුවන්';
begin
  select value into strict st from public.platform_settings where key = 'elevenlabs' for update;
  words := st #> '{expressive,pronunciation_words}';
  if jsonb_typeof(words) is distinct from 'array' then raise exception 'pronunciation list not found'; end if;
  for w in select * from jsonb_array_elements('[
    {"word": "customers ලා", "say": "කස්ටමර්ස්ලා"},
    {"word": "customers ලාට", "say": "කස්ටමර්ස්ලාට"},
    {"word": "customers ලාගේ", "say": "කස්ටමර්ස්ලාගේ"}]'::jsonb) loop
    if not exists (select 1 from jsonb_array_elements(words) x where lower(x->>'word') = lower(w->>'word')) then words := words || w; end if;
  end loop;
  st := jsonb_set(st, '{expressive,pronunciation_words}', words);
  if (st #>> '{expressive,stability}')::numeric = 0.3 then st := jsonb_set(st, '{expressive,stability}', '0.4'); end if;
  update public.platform_settings set value = st where key = 'elevenlabs';

  select body into strict old from public.prompt_templates where key = 'elevenlabs.sinhala_speech' and active;
  if position(new_lines in old) = 0 then
    if (length(old) - length(replace(old, last_line, ''))) <> length(last_line) then raise exception 'last example line not found exactly once'; end if;
    new_body := replace(old, last_line, last_line || new_lines);
    select max(version) + 1 into v from public.prompt_templates where key = 'elevenlabs.sinhala_speech';
    update public.prompt_templates set active = false where key = 'elevenlabs.sinhala_speech' and active;
    insert into public.prompt_templates (key, version, body, active, notes) values ('elevenlabs.sinhala_speech', v, new_body, true,
      'Two more example lines: "එකේ" instead of "එකේම", and everyday words instead of "ඉල්ලීම යොමු කරන්න".');
  end if;
end $$;

-- Local agents only: the compile sweep sends the new voice settings and prompt to the engine.
update public.agent_blueprints set pending_compile = true
where agent_id in (select a.id from public.agents a join public.workspaces w on w.id = a.workspace_id where w.market = 'local');
