-- Local voice (market = 'local' only), version 4 of the Sinhala rules: the call server now plays a short "ආ" or "හ්ම්" while she
-- thinks, so she no longer writes one herself ("ආ හරි Sir" was heard as "ආ… ආ හරි Sir"). Everything else stays as it was.
-- To go back: update public.prompt_templates set active = false where key = 'elevenlabs.sinhala_speech' and active; then
-- set active = true for version 3, and run the last statement again.
do $$
declare
  old text; new_body text; e text[];
begin
  if exists (select 1 from public.prompt_templates where key = 'elevenlabs.sinhala_speech' and version >= 4) then return; end if;
  select body into strict old from public.prompt_templates where key = 'elevenlabs.sinhala_speech' and active;
  new_body := old;
  foreach e slice 1 in array array[
    ['(හරි, ආ, ඔව්, එහෙනම්)', '(හරි, ඔව්, එහෙනම්)'],
    ['  You: ආ අම්මටද, එහෙනම්', '  You: අම්මටද, එහෙනම්'],
    ['  You: ආ හරි, එහෙනම් මම පස්සේ', '  You: හරි, එහෙනම් මම පස්සේ'],
    [E'\n\n## Numbers\n', E'\n- Never write a sound like ආ, ආහ්, අහ්, ම්ම් or හ්ම්, also where the sales playbook has one: the caller already hears one from you while you think. Begin with the first real word ("ආ හරි" becomes "හරි").\n\n## Numbers\n']
  ] loop
    if (length(new_body) - length(replace(new_body, e[1], ''))) <> length(e[1]) then raise exception 'not found exactly once: %', e[1]; end if;
    new_body := replace(new_body, e[1], e[2]);
  end loop;
  update public.prompt_templates set active = false where key = 'elevenlabs.sinhala_speech' and active;
  insert into public.prompt_templates (key, version, body, active, notes) values ('elevenlabs.sinhala_speech', 4, new_body, true,
    'Version 3 without a written ආ or හ්ම්: the call server plays these sounds while she thinks.');
end $$;

-- Local agents only: the compile sweep sends the new prompt to the engine.
update public.agent_blueprints set pending_compile = true
where agent_id in (select a.id from public.agents a join public.workspaces w on w.id = a.workspace_id where w.market = 'local');
