-- Local voice (market = 'local' only) without ElevenLabs Agents (reports/GEMINI_PLUS_ELLEVENLABS.md): the Go engine now runs
-- the conversation with Gemini Transcribe (listens), GPT-6 Luna through OpenRouter (thinks) and Hasini on ElevenLabs (speaks).
-- Global agents are not affected: they never read these settings, this template or these tables.

-- 1. Settings. Removed: settings that only an ElevenLabs Agent understood, and emotion tags (the engine speaks plain text).
update public.platform_settings set value =
  ((value - 'service_tier' - 'asr_quality' - 'turn_eagerness' - 'speculative_turn' - 'temperature') #- '{expressive,enabled}' #- '{expressive,tags_by_type}')
  || jsonb_build_object(
    'llm', 'openai/gpt-6-luna',
    'llm_backup', 'openai/gpt-6.1-terra',
    'reasoning_effort', 'none',
    'stt_model', 'gemini-transcribe-live-1',
    'stt_backup', 'gemini-transcribe-1',
    'stt_langs', jsonb_build_array('si-LK', 'ta-IN'),
    'stt_backup_after_ms', 250,
    'end_silence_ms', 600,   -- the caller has finished after this much silence
    'speculative_ms', 300,   -- thinking already starts here
    'min_speech_ms', 200,
    'barge_in_ms', 300,      -- same as global calls
    'barge_in_level', 15,    -- % of the agent's own level
    'turn_timeout', 7
  ), updated_at = now()
where key = 'elevenlabs';

-- 2. Rules for an answer that is spoken as it is written. Last part of every local calling prompt.
insert into public.prompt_templates (key, version, body, active, notes)
select 'elevenlabs.voice_output_rules', 1, $tpl$# VOICE OUTPUT
Your text is spoken aloud by a voice engine, word for word. Output only the words you say: no markdown, lists, emoji, brackets, tags, stage directions or notes.
Keep replies short: one or two short sentences, one question at a time. Give details only when the caller asks for them.
Write every number, price, date, time and phone number as spoken words.
Speak {{language_name}}{{#sinhala}} in Sinhala script (everyday English business words are fine){{/sinhala}}. Switch to another language only when the caller clearly speaks it in a full sentence, then stay in that language until they change.
The caller's words come from live speech recognition and can contain mistakes. If a turn makes no sense, ask them to say it again; never guess.
A line of yours that ends with "…" was cut off because the caller started talking: they heard only that much. Answer what they said; don't start your line again.

# TOOLS ON A LIVE CALL
The caller hears silence while you use a tool. Packages, prices, features and policies are in your instructions: answer from them directly, without a tool. Use search_knowledge only when the answer is not in your instructions.
When a tool has a "say" field, it is spoken to the caller the moment you use the tool. Always fill it in with natural words in the caller's language, and don't say the same thing again afterwards.
If you have capture_lead, use it once, when the caller agrees to a next step or the call is ending, and again only if something important changes. Never use it just to take notes.
When the caller says goodbye, thanks you to finish, or everything is settled: use end_call in that same reply (together with capture_lead if the lead isn't saved yet), with your goodbye in "say".$tpl$, true,
  'Local voice (Hasini). Last part of the calling prompt: how to write text that is spoken as it is, and how to use tools on a call.'
where not exists (select 1 from public.prompt_templates where key = 'elevenlabs.voice_output_rules');

-- 3. There are no ElevenLabs Agents or client tools any more. The tables stay for the per-agent voice choice, errors and
--    the pronunciation dictionary.
update public.elevenlabs_agents set el_agent_id = null, voice_id = null, synced_hash = null, synced_at = null, sync_error = null, updated_at = now();
delete from public.elevenlabs_tools where name <> 'pronunciation_dictionary';

-- 4. Local agents only: the compile sweep sends the new configuration to the engine.
update public.agent_blueprints set pending_compile = true
where agent_id in (select a.id from public.agents a join public.workspaces w on w.id = a.workspace_id where w.market = 'local');
