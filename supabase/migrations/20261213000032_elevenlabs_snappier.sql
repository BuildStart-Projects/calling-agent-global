-- ElevenLabs (local market) voice: quicker turn-taking and brisker speech, after live call tests.
-- 1. Turn detection "eager" (was "normal") and speaking speed 1.1 (was 1.0). Other settings unchanged.
update public.platform_settings
set value = jsonb_set(value || '{"turn_eagerness":"eager"}'::jsonb, '{expressive,speed}', '1.1'::jsonb),
    updated_at = now()
where key = 'elevenlabs';

-- 2. Emotion rules v2: no "..." pauses (the voice reads them as real pauses), keep replies brisk.
insert into public.prompt_templates (key, version, body, active, notes)
select 'elevenlabs.expressive_rules', 2, $tpl$# VOICE AND EMOTION
- Sound like a warm, confident, professional person speaking at a natural, brisk pace. Most replies need NO emotion
  tag; your words and tone carry the warmth.
- You MAY put ONE tag from this list at the start of a sentence, only when it truly fits the moment: {{allowed_tags}}.
  Never more than one tag in a reply, and not in two replies in a row.
- [laughs softly] only after the caller laughs or jokes first. [pleased] only when the caller agrees, books, orders
  or shares good news. [understanding] when the caller shares a problem, worry or objection.
- NEVER use a tag when saying prices, numbers, dates, times, addresses, order or booking details, payment details,
  during complaints, at a handoff, or when ending the call.
- Never write laughter or sounds as words (no "හහා", "haha", "hmm"). Never describe your emotion in words.
- Never write "..." or other pause marks; they make you sound slow. Use normal commas and full stops.$tpl$, false,
  'v2: no "..." pauses, brisk pace (v1 made the voice slow).'
where not exists (select 1 from public.prompt_templates where key = 'elevenlabs.expressive_rules' and version = 2);

update public.prompt_templates set active = (version = 2) where key = 'elevenlabs.expressive_rules';
