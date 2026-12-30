-- Local voice, Sinhala agents only: the sentence for an unknown answer is now one recording of Hasini, chosen by ear and played
-- by the call server when a reply begins with exactly these words (buildstart-calling-agent, internal/agent/recorded_line.go).
-- So it is the same sentence for every caller, with Sir, also the second time. The text now in use is otherwise kept.
-- To go back: make the previous version of elevenlabs.sinhala_speech active and run the last statement again.
do $$
declare
  old text; new_body text; v int; e text[];
  line constant text := 'Sir, මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි. මම team එකත් එක්ක කතා කරලා Sir ට call back කරන්නම්.';
begin
  select body into strict old from public.prompt_templates where key = 'elevenlabs.sinhala_speech' and active;
  if position('begin your reply with exactly this sentence' in old) > 0 then return; end if;
  new_body := old;
  foreach e slice 1 in array array[
    ['say this, word for word: "මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි. මම team එකත් එක්ක කතා කරලා ඔයාට call back කරන්නම්." It takes the place',
     'begin your reply with exactly this sentence, letter for letter, with nothing before it: "' || line || '" It takes the place'],
    [E'- To a caller you call Sir, say: "' || line || E'" The same with Ma''am.\n',
     E'- It is the same sentence for every caller, also for one you don''t call Sir, and every time it happens in a call.\n'],
    [E'- If it happens again in the same call, say only: "ඒකත් මම team එකෙන් අහලා කියන්නම්."\n', ''],
    ['- If you know a part of the answer, say that part first. After the sentence, go on with the call in the same reply.',
     '- If you know a part of the answer, say that part right after the sentence. Then go on with the call in the same reply.'],
    ['  You: මට ඒක මේ වෙලාවේ හරියටම කියන්න අමාරුයි. මම team එකත් එක්ක කතා කරලා ඔයාට call back කරන්නම්.', '  You: ' || line]
  ] loop
    if (length(new_body) - length(replace(new_body, e[1], ''))) <> length(e[1]) then raise exception 'not found exactly once: %', e[1]; end if;
    new_body := replace(new_body, e[1], e[2]);
  end loop;
  select max(version) + 1 into v from public.prompt_templates where key = 'elevenlabs.sinhala_speech';
  update public.prompt_templates set active = false where key = 'elevenlabs.sinhala_speech' and active;
  insert into public.prompt_templates (key, version, body, active, notes) values ('elevenlabs.sinhala_speech', v, new_body, true,
    'The sentence for an unknown answer is a recording: always the same words, at the start of the reply.');
end $$;

-- Local agents only: the compile sweep sends the new prompt to the engine.
update public.agent_blueprints set pending_compile = true
where agent_id in (select a.id from public.agents a join public.workspaces w on w.id = a.workspace_id where w.market = 'local');
