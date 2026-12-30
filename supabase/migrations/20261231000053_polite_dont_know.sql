-- Local voice, Sinhala agents only: one polite, fixed sentence for a question whose answer she doesn't have, instead of the
-- blunt "ඒක නම් මට හරියටම කියන්න බැහැ". The team calls the customer back: the question is saved with capture_lead as before.
-- The text now in use is kept, also what was edited in the dashboard.
-- To go back: make the previous version of elevenlabs.sinhala_speech active and run the last statement again.
do $$
declare
  old text; new_body text; v int; e text[];
begin
  select body into strict old from public.prompt_templates where key = 'elevenlabs.sinhala_speech' and active;
  if position('## When you don''t know the answer' in old) > 0 then return; end if;
  new_body := old;
  foreach e slice 1 in array array[
    [E'\n\n## Numbers\n', E'\n\n## When you don''t know the answer\n' ||
      E'- When the caller asks something about the business and the answer is not in your information (nor in search_knowledge, if you have it), say this, word for word: "මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි. මම team එකත් එක්ක කතා කරලා ඔයාට call back කරන්නම්." It takes the place of every other line for this, also the ones about WhatsApp and the one in the sales playbook.\n' ||
      E'- To a caller you call Sir, say: "Sir, මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි. මම team එකත් එක්ක කතා කරලා Sir ට call back කරන්නම්." The same with Ma''am.\n' ||
      E'- If it happens again in the same call, say only: "ඒකත් මම team එකෙන් අහලා කියන්නම්."\n' ||
      E'- If you know a part of the answer, say that part first. After the sentence, go on with the call in the same reply.\n' ||
      E'- A person from the team calls them, so note the question with capture_lead, not with schedule_callback.\n' ||
      E'- Not for a question you didn''t hear well, and not for one that has nothing to do with the business.\n' ||
      E'\n## Numbers\n'],
    ['  You: ඒක නම් මට හරියටම කියන්න බැහැ. අපේ team එකෙන් බලලා ඔයාට WhatsApp එකෙන් කියයි.',
     '  You: මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි. මම team එකත් එක්ක කතා කරලා ඔයාට call back කරන්නම්.'],
    ['✓ ඒක නම් මට හරියටම කියන්න බැහැ', '✓ මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි']
  ] loop
    if (length(new_body) - length(replace(new_body, e[1], ''))) <> length(e[1]) then raise exception 'not found exactly once: %', e[1]; end if;
    new_body := replace(new_body, e[1], e[2]);
  end loop;
  select max(version) + 1 into v from public.prompt_templates where key = 'elevenlabs.sinhala_speech';
  update public.prompt_templates set active = false where key = 'elevenlabs.sinhala_speech' and active;
  insert into public.prompt_templates (key, version, body, active, notes) values ('elevenlabs.sinhala_speech', v, new_body, true,
    'A polite, fixed sentence for a question whose answer she doesn''t have.');
end $$;

-- Local agents only: the compile sweep sends the new prompt to the engine.
update public.agent_blueprints set pending_compile = true
where agent_id in (select a.id from public.agents a join public.workspaces w on w.id = a.workspace_id where w.market = 'local');
