-- The ElevenLabs voice for LOCAL workspaces is now Hasini (new ElevenLabs account) instead of Yasiru.
-- Whether ElevenLabs is on (enabled_for_local) is not changed here; the voice is visible only while it is on.

-- 1. Settings: Hasini is the only and default voice; the Gemini voice used if ElevenLabs is down is female too.
update public.platform_settings set value = value || jsonb_build_object(
  'voices', jsonb_build_array(jsonb_build_object('name', 'el:hasini', 'voice_id', 'OOT6r1he50Xkl4nLse5K', 'label', 'Hasini')),
  'default_voice', 'el:hasini',
  'fallback_gemini_voice', 'Zephyr'
), updated_at = now() where key = 'elevenlabs';

-- 2. Voice picker.
insert into public.voices (name, display_name, descriptor, tags, active, sort)
select 'el:hasini', 'Hasini', 'Natural Sinhala voice, warm and friendly', '{elevenlabs,local_only}',
  coalesce((select (value->>'enabled_for_local')::boolean from public.platform_settings where key = 'elevenlabs'), false), 0
on conflict (name) do nothing;
update public.voices set active = false where name = 'el:yasiru';
update public.channel_configs set voice_name = 'el:hasini' where voice_name = 'el:yasiru';

-- 3. Agents, tools and the pronunciation dictionary belong to the old ElevenLabs account: forget their ids so the next
--    compile creates them in the new one. Admin overrides are kept.
update public.elevenlabs_agents set el_agent_id = null, voice_id = null, synced_hash = null, synced_at = null, sync_error = null, updated_at = now();
delete from public.elevenlabs_tools;
