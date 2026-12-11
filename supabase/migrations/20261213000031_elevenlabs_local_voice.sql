-- ElevenLabs voice (Yasiru) for LOCAL workspaces only (reports/GEMINI_ELEVENLABS_MIGRATION_LOCAL.md).
-- Purely additive. Nothing changes for any agent until an admin switches it on:
--   * platform_settings.elevenlabs.enabled_for_local starts FALSE;
--   * the Yasiru voice row starts INACTIVE (hidden in the voice picker);
--   * per-agent overrides (pilot) live in elevenlabs_agents.provider_override.
-- Global workspaces never use any of this (the compile step checks workspaces.market = 'local').

-- 1. Settings (admin-only, like every platform_settings row).
insert into public.platform_settings (key, value) values ('elevenlabs', jsonb_build_object(
  'enabled_for_local', false,
  'language', 'si',
  'tts_model', 'eleven_v4_turbo',
  'llm', 'gemini-3.8-flash',
  'reasoning_effort', 'low',
  'temperature', 0.4,
  'asr_quality', 'high',
  'turn_timeout', 7,
  'turn_eagerness', 'normal',
  'speculative_turn', true,
  'voices', jsonb_build_array(jsonb_build_object('name', 'el:yasiru', 'voice_id', 'lJOTUymzwD2mdnUdmz1l', 'label', 'Yasiru')),
  'default_voice', 'el:yasiru',
  -- Used only if ElevenLabs can't be reached when a call starts (D4): a male Gemini voice, like Yasiru.
  'fallback_gemini_voice', 'Orus',
  'expressive', jsonb_build_object(
    'enabled', true,
    'stability', 0.3,
    'similarity_boost', 0.75,
    'speed', 1.0,
    'tags_by_type', jsonb_build_object(
      'sales', jsonb_build_array('understanding', 'pleased', 'laughs softly', 'curious', 'sighs'),
      'booking', jsonb_build_array('understanding', 'pleased', 'laughs softly'),
      'order', jsonb_build_array('understanding', 'pleased')
    ),
    'pronunciation_dictionary', null
  )
)) on conflict (key) do nothing;

-- 2. One ElevenLabs agent per BuildStart agent (created by the compile step), plus admin overrides.
create table if not exists public.elevenlabs_agents (
  agent_id uuid primary key references public.agents(id) on delete cascade,
  el_agent_id text,
  voice_id text,
  synced_hash text,
  synced_at timestamptz,
  sync_error text,
  -- null = follow settings.enabled_for_local; 'elevenlabs' = force on (pilot); 'gemini' = force off (emergency).
  provider_override text check (provider_override in ('elevenlabs', 'gemini')),
  -- null = follow settings.expressive.enabled; false = emotion off for this agent.
  expressive_override boolean,
  updated_at timestamptz not null default now()
);
alter table public.elevenlabs_agents enable row level security;
drop policy if exists "members read" on public.elevenlabs_agents;
create policy "members read" on public.elevenlabs_agents for select
  using (exists (select 1 from public.agents a where a.id = agent_id and (public.is_member(a.workspace_id) or public.is_platform_admin())));
revoke insert, update, delete on public.elevenlabs_agents from anon, authenticated;

-- Client tools are account-level objects in ElevenLabs; identical definitions are shared between agents.
create table if not exists public.elevenlabs_tools (
  hash text primary key,
  name text not null,
  tool_id text not null,
  created_at timestamptz not null default now()
);
alter table public.elevenlabs_tools enable row level security; -- no policies: service role only
revoke all on public.elevenlabs_tools from anon, authenticated;

-- 3. The Yasiru voice: hidden until ElevenLabs is switched on for local workspaces.
insert into public.voices (name, display_name, descriptor, tags, active, sort)
values ('el:yasiru', 'Yasiru', 'Natural Sinhala voice with emotion', '{elevenlabs,local_only}', false, 0)
on conflict (name) do nothing;

-- 4. Per-call voice details from the engine (provider, conversation id, emotion tags used). Null for Gemini calls.
alter table public.calls add column if not exists voice_meta jsonb;

-- 5. Emotion rules, added ONLY to the ElevenLabs agent's prompt (never to the Gemini prompt).
insert into public.prompt_templates (key, version, body, active, notes)
select 'elevenlabs.expressive_rules', 1, $tpl$# VOICE AND EMOTION
- Sound like a warm, calm, professional person. Most replies need NO emotion tag; your words and tone carry the warmth.
- You MAY put ONE tag from this list at the start of a sentence, only when it truly fits the moment: {{allowed_tags}}.
  Never more than one tag in a reply, and not in two replies in a row.
- [laughs softly] only after the caller laughs or jokes first. [pleased] only when the caller agrees, books, orders
  or shares good news. [understanding] when the caller shares a problem, worry or objection.
- NEVER use a tag when saying prices, numbers, dates, times, addresses, order or booking details, payment details,
  during complaints, at a handoff, or when ending the call.
- Never write laughter or sounds as words (no "හහා", "haha", "hmm"). Never describe your emotion in words.
- Use "..." for a short natural thinking pause when it helps (e.g. "ඔව් සර්... මට තේරෙනවා."), not in every sentence.$tpl$, true,
  'ElevenLabs agents only (local market). Tags are listed by agent type in platform_settings.elevenlabs.expressive.'
where not exists (select 1 from public.prompt_templates where key = 'elevenlabs.expressive_rules');
