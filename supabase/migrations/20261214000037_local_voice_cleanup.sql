-- Local voice clean-up: the emotion rules belonged to the old ElevenLabs Agents setup. Nothing reads them any more
-- (the local voice uses elevenlabs.voice_output_rules and elevenlabs.sinhala_speech).
delete from public.prompt_templates where key = 'elevenlabs.expressive_rules';
