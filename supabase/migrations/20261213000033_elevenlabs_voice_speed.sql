-- ElevenLabs (local market) voice: real 1.5x speaking speed and far fewer pauses, after live call tests.
-- 1. expressive.speed is now applied by the engine (1-1.5x, same pitch); the eleven_v4 models ignore ElevenLabs' own speed.
--    Needs engine 964cc30 or newer.
update public.platform_settings
set value = jsonb_set(value, '{expressive,speed}', '1.5'::jsonb), updated_at = now()
where key = 'elevenlabs';

-- 2. Emotion rules v3: the voice pauses at every comma, so no "හරි," openers and at most one comma in a reply.
insert into public.prompt_templates (key, version, body, active, notes)
select 'elevenlabs.expressive_rules', 3, $tpl$# VOICE AND EMOTION
- Sound like a warm, confident, professional person speaking at a natural, brisk pace. Most replies need NO emotion
  tag; your words and tone carry the warmth.
- You MAY put ONE tag from this list at the start of a sentence, only when it truly fits the moment: {{allowed_tags}}.
  Never more than one tag in a reply, and not in two replies in a row.
- [laughs softly] only after the caller laughs or jokes first. [pleased] only when the caller agrees, books, orders
  or shares good news. [understanding] when the caller shares a problem, worry or objection.
- NEVER use a tag when saying prices, numbers, dates, times, addresses, order or booking details, payment details,
  during complaints, at a handoff, or when ending the call.
- Never write laughter or sounds as words (no "හහා", "haha", "hmm"). Never describe your emotion in words.
- The voice makes a pause at every comma, so write flowing sentences the way people talk without stopping. Start straight
  with the answer: no opening word followed by a comma ("හරි,", "ඔව්,", "OK,"). Use at most one comma in a whole reply,
  join ideas with normal spoken words instead of commas, and end sentences with a full stop or question mark.
  Never write "..." or other pause marks.$tpl$, false,
  'v3: fewer commas, because the voice pauses at every comma.'
where not exists (select 1 from public.prompt_templates where key = 'elevenlabs.expressive_rules' and version = 3);

update public.prompt_templates set active = (version = 3) where key = 'elevenlabs.expressive_rules';
