# ElevenLabs voice (Yasiru) for local customers: plan

> **Replaced on 2026-12-13.** Local calls no longer use ElevenLabs Agents. The current design, build record and costs are in [GEMINI_PLUS_ELLEVENLABS.md](GEMINI_PLUS_ELLEVENLABS.md).

Status: **plan complete, not implemented yet** (waiting for your go-ahead). Written 2026-12-12; emotion decisions D7–D9 taken on 2026-12-12.
Scope: calling agents of **local** workspaces (`workspaces.market = 'local'`, created by an admin).
Global workspaces keep Gemini Live exactly as today.

---

## 1. Short answers

| Question | Answer |
|---|---|
| Can ElevenLabs fully replace the Gemini calling agent for local customers, including the thinking? | **Yes.** ElevenLabs Agents does the whole loop: it listens (speech to text, Scribe v3 Live), thinks (an LLM we choose, with reasoning control), takes turns and handles interruptions, and speaks with the cloned Yasiru voice (Eleven v4 Turbo). Gemini Live no longer talks to local customers. |
| Does Sinhala work? | **Yes**, checked against your account. Only `eleven_v4` / `eleven_v4_turbo` support Sinhala; Flash, Turbo v2.5, Multilingual v2 and v3 do not. Your existing ElevenLabs agent "Buildstart Sinhala Sales Agent (demo)" already runs with language `si`, ASR `scribe_v3_live`, TTS `eleven_v4_turbo`, voice "Yasiru 2", LLM `gemini-3.8-flash`. |
| Does the Go server need changes? | **Yes.** Today it only speaks Gemini Live. It needs a second voice-agent type that streams call audio to ElevenLabs over a WebSocket, plays the replies, and runs our tools. The WhatsApp/landline call handling, recording, transcripts, tools and billing stay as they are. |
| Can we do it without breaking global users? | **Yes.** The new path runs only when an agent's config says `voice_provider = "elevenlabs"`, and only local agents get that. Global agents get exactly the same config as today, checked byte for byte like the sales-agent work. Everything new in the engine database is an extra empty column. |
| How do we manage the "thinking"? | The LLM runs inside ElevenLabs. We pick the model and its reasoning level in one admin setting (section 5), with a backup model if it is slow. No code change is needed to switch models. |
| Can the voice show emotion, like a real person? | **Yes. Tested on Yasiru in Sinhala.** Eleven v4 Turbo has "expressive mode" and audio tags such as `[laughs softly]`, `[understanding]`, `[pleased]`. The LLM adds a tag only when the moment calls for it, and the voice performs it; the tag is never read out. We keep it restrained, like a good sales person: at most one small emotion in some turns, never during prices, numbers or complaints. See **section 15**. |

---

## 2. What was verified (2026-12-12)

| Check | Result |
|---|---|
| API key | Valid. Plan **Starter**: 38,361 characters/month (5,821 used), instant cloning on, professional cloning off. |
| Yasiru voices | Two instant clones, both labelled Sinhala, male, young: **"Yasiru"** `lJOTUymzwD2mdnUdmz1l` and **"Yasiru 2"** `iUcufiIWN0xalLpMQzBx` (the one the demo agent uses). |
| Models with Sinhala (`GET /v1/models`) | `eleven_v4` (129 languages) and `eleven_v4_turbo` (129 languages, half the cost). No other TTS model lists `si`. |
| Agents platform | TTS models allowed for agents include `eleven_v4_turbo` (the default). Agent language `si` works (seen on the demo agent). Audio in/out `pcm_16000` is supported. That's the engine's internal format, so no resampling is needed. |
| Latency, Sinhala sentence, Yasiru, v4 Turbo, from the engine server (Germany) | First audio **~160 ms** when warm; the first request after idle took ~1.3 s (voice warm-up). |
| Samples to listen to | `/tmp/claude-1000/s/416721476082/scratchpad/el/yasiru_eleven_v4_turbo_sinhala.wav` and `/tmp/claude-1000/s/416721476082/scratchpad/el/yasiru_eleven_v4_sinhala.wav` |
| Local agents today | 2, both Sinhala (si-LK), both on Gemini: eExpertz (order, voice Zephyr) and BuildStart (sales, voice Leda). 1 landline line exists. |
| Emotion support (`GET /v1/models`, demo agent) | v4 and v4 Turbo: "our most emotive model". `can_use_style: false` and `can_use_speaker_boost: false`, so emotion comes from **audio tags, punctuation and the stability setting**, not a style slider. The demo agent runs `expressive_mode: true` on `eleven_v4_turbo`, which proves expressive mode works with v4 Turbo; some docs pages still say "v3 only". |
| Tag test, Yasiru, Sinhala, v4 Turbo (7 lines, checked by transcribing with Scribe) | Tags are **never read out as words**. `[laughs]` produced a real laugh (Scribe heard `[laughing]`). `[warmly]`, `[excited]` and `[curious]` changed the delivery without adding sounds; the `[sighs]` line came out longer (sigh and pause). Samples: `/tmp/claude-1000/s/416721476082/scratchpad/el/tag_01_neutral.wav` … `/tmp/claude-1000/s/416721476082/scratchpad/el/tag_07_curious.wav` |
| Stability test (same objection-handling line at 0.3 / 0.45 / 0.6) | `/tmp/claude-1000/s/416721476082/scratchpad/el/stability_0.3_objection.wav`, `/tmp/claude-1000/s/416721476082/scratchpad/el/stability_0.45_objection.wav`, `/tmp/claude-1000/s/416721476082/scratchpad/el/stability_0.6_objection.wav` |
| Demo agent's emotion rules | It already uses a restrained approach: "You MAY use one voice tag… only when it really fits: `[laughs softly]`, `[sighs]`, `[understanding]`, `[pleased]`. Never more than one per turn. Never write sound words like හහා." It also has a pronunciation dictionary, "Yasiru Sinhala-English clarity rules" (102 rules: English words → Sinhala-script pronunciation, e.g. "payment link" → පේමන්ට් ලින්ක්), which we can reuse. |

**Not yet verified (Phase 0 tests these with real calls):**
- how well Scribe v3 Live understands spoken Sinhala and Singlish on a phone line (ElevenLabs rates Sinhala in its lowest accuracy tier for batch Scribe v2);
- tool calling with our tools;
- end-to-end response time;
- switching to English mid-call.

---

## 3. How it works today vs. the proposal

### Today (all workspaces)

```
 Caller (WhatsApp call / landline)
        │  audio
        ▼
 ┌────────────────────── Go engine ───────────────────────┐
 │  call handling, recording, timers, transcripts → app   │
 │        │ 16 kHz audio ▲ 16 kHz audio                   │
 │        ▼              │                                │
 │   GeminiLiveAgent  (one WebSocket to Google)           │
 │        │ tool calls ──► engine-tools (Supabase) ──► DB │
 └────────┼───────────────────────────────────────────────┘
          ▼
   Gemini Live (listens + thinks + speaks, one model)
```

### Proposed (local workspaces only)

```
 Caller (WhatsApp call / landline)
        │  audio
        ▼
 ┌────────────────────── Go engine ───────────────────────┐
 │  call handling, recording, timers, transcripts → app   │  ← unchanged
 │        │ 16 kHz audio ▲ 16 kHz audio                   │
 │        ▼              │                                │
 │   ElevenLabsAgent (NEW, same shape as GeminiLiveAgent) │
 │        │ tool calls ──► engine-tools (Supabase) ──► DB │  ← same tool path
 └────────┼───────────────────────────────────────────────┘
          ▼
   ElevenLabs Agent (one per BuildStart agent)
     listens:  Scribe v3 Live (Sinhala)
     thinks:   LLM we choose (e.g. Gemini 3.8 Flash / Claude / GPT), reasoning level set by us
     speaks:   Eleven v4 Turbo, Yasiru voice
```

Global workspaces keep the "Today" path unchanged.

---

## 4. Options considered

| Option | What it is | Verdict |
|---|---|---|
| **A. ElevenLabs Agents over WebSocket** | The engine streams call audio to an ElevenLabs agent and runs our tools when the agent asks. ElevenLabs handles listening, thinking, turn-taking, interruptions and voice. | **Recommended.** Least new code, proven with Sinhala on your account, handles barge-in and turn-taking for us. |
| B. Build our own pipeline in Go | Scribe realtime STT + our own LLM calls + v4 Turbo streaming TTS, glued together in the engine | Full control, but we would have to build turn detection, interruptions, streaming LLM→TTS and the tool loop ourselves. Weeks more work and more to break. Not now. |
| C. Gemini Live in text mode + ElevenLabs voice | Gemini still listens and thinks; ElevenLabs only speaks | Keeps Gemini's strong Sinhala listening. But it isn't certain Gemini 4 Live supports text-only replies, and it adds a second hop. **Kept as fallback** if Phase 0 shows Scribe understands Sinhala callers too poorly. |

---

## 5. How the "thinking" is managed

The brain is the LLM inside the ElevenLabs agent. We control it per agent, from one admin setting:

| Setting (ElevenLabs field) | Proposed start value | Why |
|---|---|---|
| `conversation_config.agent.prompt.llm` | `gemini-3.8-flash` (same as your demo agent) | Fast, good with Sinhala, cheap. If you want no Google model at all, use `claude-haiku-5-5` or a GPT model instead. It's a setting, not code. |
| `reasoning_effort` / `thinking_budget` | `low` (try `minimal`) | More thinking means longer pauses on a phone call; ElevenLabs advises starting low for voice. |
| `temperature` | 0.4 | Steady, factual answers. |
| `backup_llm_config` + `cascade_timeout_seconds` | backup `claude-haiku-5-5`, 4 s | If the main LLM is slow or down, ElevenLabs switches automatically. |
| `turn.speculative_turn` | on | Starts thinking during short pauses, for faster replies. |

- **The prompt is the same one we compile today:** business info, spoken-style rules, sales playbook and so on. So the sales-agent work and the Sinhala spoken-style work carry over unchanged.
- **Call details** (time, caller number, direction, campaign purpose), which the engine adds to the prompt today, become ElevenLabs *dynamic variables* filled in when each call starts.
- **Settings location:** these live in a new `platform_settings` key `elevenlabs`, changeable from Superadmin without a deploy.
- **Cost:** ElevenLabs charges the LLM at the provider's price, with no markup.

---

## 6. Detailed design

### 6.1 Who counts as "local"

- **Local = `workspaces.market = 'local'`** (admin-created accounts). This is the only switch.
- The engine also has a "platform" label `local` / `global`, but it means **which app** is calling it: `global` is this app, and `local` is the separate buildstart-wacaller CRM. Every calling-agent-global workspace, local customers included, uses the engine as `global`. **The wacaller CRM is not touched by this plan.**

### 6.2 Supabase (`calling-agent-global`, supabase3 only)

**Migration (additive only):**
- `platform_settings` key `elevenlabs`: `{ enabled_for_local, tts_model: "eleven_v4_turbo", llm, reasoning_effort, temperature, backup_llm, voices: [{ id, name, label }], default_voice_id, asr_keywords_from_catalog: true }`.
  - It also holds the emotion settings from section 15: `expressive: { enabled, stability, similarity_boost, speed, tags_by_type: { sales: […], booking: […], order: […] }, pronunciation_dictionary: { id, version_id } }`.
- New prompt template `elevenlabs.expressive_rules` (in `prompt_templates`, versioned like the others): the emotion rules from section 15.4. It is used **only** when pushing to ElevenLabs, so it is never part of the prompt sent to Gemini.
- New table `elevenlabs_agents`:
  - `agent_id` (our agent, primary key), `el_agent_id`, `voice_id`, `synced_hash`, `synced_at`, `sync_error`;
  - row-level security: workspace members can read, only the service role can write.
- `channel_configs` (calling) gets nullable `voice_provider` (`null` = Gemini, as today). No other existing column changes.
- New rows in `voices` with tag `local_only`: "Yasiru" (and "Yasiru 2" if wanted). The voice list in the UI is filtered by market, so global users never see them.

**New `_shared/elevenlabs.ts`** (ElevenLabs API client):
- `upsertAgent(...)`: create the agent the first time (`POST /v1/convai/agents/create`), then update it (`PATCH /v1/convai/agents/{id}`). Fields:
  - `conversation_config.agent`: `language: "si"`, `prompt.prompt` = compiled calling prompt, `llm`, reasoning and temperature from settings;
  - tools: one client tool per tool in `CALLING_TOOL_DECLARATIONS(type)`, `expects_response: true`;
  - `first_message` = our greeting;
  - `language_presets` `en` and `ta`, plus the built-in `language_detection` tool, so English and Tamil callers are understood;
  - `conversation_config.tts`: `model_id: eleven_v4_turbo`, `voice_id`, `agent_output_audio_format: pcm_16000`;
    - emotion (section 15): `expressive_mode: true`, `suggested_audio_tags` (the small list for the agent's type), `stability`, `similarity_boost`, `speed`, `pronunciation_dictionary_locators`;
    - the ElevenLabs prompt = our compiled calling prompt **+** the `elevenlabs.expressive_rules` block (only here, never in the Gemini prompt);
  - `conversation_config.asr`: `user_input_audio_format: pcm_16000`, `keywords` = business and product names (helps Sinhala recognition);
  - `conversation_config.conversation.max_duration_seconds` = the plan's max call length. **Important:** ElevenLabs cuts calls at 600 s by default.
  - `turn`: `turn_timeout`, `speculative_turn`, soft-timeout filler off;
  - `platform_settings.overrides`: allow only `agent.first_message` (callback greetings, campaign openings);
  - `platform_settings.auth.enable_auth: true`: private agent, the engine connects with a signed URL;
  - `call_limits`: concurrency per agent.
- `deleteAgent(...)` for when an agent is deleted or moves back to Gemini.
- Push only when something changed: we keep a hash of what we pushed (`synced_hash`).

**Compile (`_shared/compile-agent.ts`):**
- For local workspaces with ElevenLabs enabled, after compiling, call `upsertAgent` and then push the engine config with `voice_provider: "elevenlabs"` and `elevenlabs: { agent_id, voice_id }`.
- **Global workspaces: no new code runs, and the payload sent to the engine stays byte-identical.** We verify this before deploying with the same offline-compile check used for the sales agent.
- An ElevenLabs sync failure is stored in `sync_error` and shown in the UI. It doesn't break the compile, and the engine keeps the last good config.

**Voice preview (`voice-preview`):**
- For a local workspace and an ElevenLabs voice, generate the preview with ElevenLabs TTS (v4 Turbo, `language_code` from the agent) instead of Gemini.
- Same cache, credit gate and daily limit as today.

**Secrets:**
- `ELEVENLABS_API_KEY` goes in the supabase3 functions environment and the engine `.env` only.
- Never in Git, the frontend or logs.

### 6.3 Go engine (`buildstart-calling-agent`)

**1. Engine database (additive, `migrations/002_voice_provider.sql`):**
- `whatsapp_infra.agent_configs`: add `voice_provider TEXT NULL` and `provider_config JSONB NULL`.
- Existing rows, the wacaller CRM and global agents keep `NULL`, which means Gemini, exactly as now.

**2. Agent-config API** (`httpapi_agent_config.go`, `sessionstore.go`):
- Accept optional `voice_provider` and `elevenlabs` in PUT and return them in GET.
- If they're missing, store `NULL`. Old callers behave the same.

**3. A common voice-agent interface** (`internal/agent/voice_agent.go`) with exactly the methods the call code already uses:
- `Start`, `Close`, `FeedCallerAudio`, `TriggerGreeting`, `SendSystemCue`, `IsModelSpeaking`, `SetCallActive`, `SetEnabled`, `IsEnabled`, `HasSpokenWithPeer`, `SetTools`;
- plus the callbacks `FeedAudio`, `OnInterrupt`, `OnTranscript`, `OnToolCall`.

`GeminiLiveAgent` already has all of these. Its code isn't changed, it just "implements" the interface. `activeCall.geminiLive` becomes `activeCall.voiceAgent` (the interface type).

**4. New `internal/agent/elevenlabs_agent.go`:**

| Job | How |
|---|---|
| Connect | `GET /v1/convai/conversation/get-signed-url?agent_id=…`, then open the WebSocket. Send `conversation_initiation_client_data` with `dynamic_variables` (time, timezone, caller number, direction, call purpose) and, when needed, a `first_message` override. |
| Caller audio | 16 kHz float32 from the call → int16 LE → base64 → `{"user_audio_chunk": …}` |
| Agent audio | `audio` events (base64 PCM 16 kHz) → float32 → the same voice-mastering DSP → `FeedAudio` |
| Greeting while ringing | Same idea as Gemini: connect while the call rings, buffer the first message's audio, play it the moment the call is answered (`TriggerGreeting`). Outbound calls connect on answer instead (see risks: billing while ringing). |
| Barge-in | `interruption` event → `OnInterrupt` (flushes queued audio), same as Gemini's `interrupted`. |
| Transcripts | `user_transcript` → caller line; `agent_response` (+ `agent_response_correction`) → agent line. Same `OnTranscript`, so call logs and summaries work unchanged. **Emotion tags are removed** from agent lines before they are stored (e.g. `[pleased] නියමයි සර්` → `නියමයි සර්`), so owners never see `[...]` in call logs, summaries or the inbox. The engine counts the removed tags per call for the emotion check in section 15.7. |
| Tools | `client_tool_call` → existing `OnToolCall` → `engine-tools` (same function, same database writes) → `client_tool_result`. Our `end_call` keeps its current engine logic: wait until the agent stops speaking, then hang up. |
| 30-second warning | `SendSystemCue` → `contextual_update` (doesn't interrupt the agent). |
| Keep-alive | Reply `pong` to each `ping`. |
| "Is the agent speaking?" | True while audio is arriving; false after `agent_response_complete` or an interruption. |
| Errors | If the connection fails **before** the call is answered: fall back (see decision D4). If it drops mid-call: one quick reconnect, otherwise play the fallback message and end politely. Either way an app event is recorded. |

**5. Choosing the agent per call** (`session.go` WhatsApp calls, `landline_call.go` landline calls):
- If `cfg.VoiceProvider == "elevenlabs"` and the key is set, create `ElevenLabsAgent`.
- Otherwise create `GeminiLiveAgent` **with today's exact code**.
- One small factory function is shared by both call types.

**6. Tests:**
- Unit tests with a fake ElevenLabs WebSocket server: audio both ways, interruption, tool call round trip, end_call, ping/pong, reconnect.
- Existing tests must still pass. A test confirms that a config without `voice_provider` still creates the Gemini agent.

**7. Deploy** (per AGENTS.md):
- Commit, sync to `/opt/buildstart-calling-agent`, `go build`, `systemctl restart buildstart-calling-agent.service`.
- Do it at a quiet time, because a restart drops calls in progress.
- Back up the binary first so we can roll back instantly.

### 6.4 Frontend

- **Voice step** (`pages/app/setup/VoicePage.tsx`, `features/setup/hooks.ts`): for local workspaces, show the Yasiru voice(s) and hide the Gemini voices. Global users see exactly what they see today.
  - Language for local stays Sinhala (si-LK) with English/Tamil understood.
  - The voice style options (friendly, professional, …) map to ElevenLabs settings (stability, speed).
- **Agent page:** a small "Voice: Yasiru (ElevenLabs)" label for local agents, and an error banner if the ElevenLabs sync failed.
- **Superadmin:** an ElevenLabs settings card (on/off for local, LLM, reasoning, voices) and a per-agent "switch back to Gemini" action for emergencies.

---

## 7. Call flows after the change (local agents)

1. **Inbound call:**
   1. WhatsApp rings, and the engine auto-answers as today.
   2. The engine opens the ElevenLabs conversation while ringing and buffers the greeting.
   3. When the call connects, the greeting plays.
   4. The caller talks; ElevenLabs listens, thinks and replies in Yasiru's voice.
   5. Tools write bookings, orders and leads via engine-tools.
   6. `end_call` hangs up; the transcript goes to the app and the call summary runs as today.
2. **Missed-call auto-callback / scheduled callback:** same as inbound, but with the callback greeting as the `first_message` override.
3. **Campaign / confirmation calls:** the campaign opening line goes in as the `first_message`, and the call purpose as a dynamic variable. `record_campaign_outcome` and `record_confirmation` work unchanged, because they're our tools.
4. **Landline (011 / 076) calls:** same agent and the same 16 kHz audio. The landline module already converts 8 kHz ↔ 16 kHz.

---

## 8. Feature parity checklist

| Today (Gemini Live) | With ElevenLabs |
|---|---|
| Greeting ready while ringing | Same (buffered first message) |
| Barge-in | `interruption` event |
| Caller / agent transcripts | `user_transcript` / `agent_response` |
| Tools (booking, order, sales, callbacks, confirmations, handoff, do-not-contact) | Client tools, same engine-tools path |
| `end_call` waits for speech to finish | Same engine logic |
| 30-second "wrap up" reminder | `contextual_update` |
| Max call length | Engine timer (unchanged) **plus** ElevenLabs `max_duration_seconds` set to match |
| Call recording | Unchanged (engine records the audio it plays and hears) |
| Spoken-style rules, sales playbook, owner knowledge | Same compiled prompt |
| Caller switches to English | Language presets + `language_detection` tool (test in Phase 0) |
| Local package minutes / blocking when minutes run out | Unchanged (the engine and app count call seconds as today) |
| Emotion in the voice (Gemini Live voices can't take emotion tags) | **New:** restrained emotion tags + expressive mode (section 15) |

---

## 9. Risks and how we handle them

| Risk | Mitigation |
|---|---|
| **Sinhala listening quality.** Scribe's Sinhala is rated in its lowest accuracy tier; Gemini Live may understand callers better. | Phase 0 tests with real Sinhala/Singlish calls before any customer uses it. Add business and product names as ASR keywords. If quality isn't good enough, use option C (Gemini listens, ElevenLabs speaks). |
| **Response time.** Three steps (listen, think, speak) instead of one model. | v4 Turbo first audio ~160 ms warm; Scribe ~150 ms; low reasoning; speculative turns; one connection per call opened during ringing. Measured in Phase 0; target under ~1.2 s per reply. |
| **Cold-voice delay** (~1.3 s on the first request after idle). | The greeting is generated while ringing, so the caller doesn't hear it. |
| **Plan limits.** Starter has 75 agent minutes/month, 6 concurrent calls and 38k characters. | **Must upgrade before go-live**: Pro gives 1,238 min and 20 concurrent; Scale gives 3,738 min and 30 concurrent. See section 10. |
| **Billing while ringing** (the conversation starts on connect). | Inbound calls are auto-answered within seconds, so cost is negligible. Outbound calls connect only on answer. |
| **Calls cut at 10 minutes** (ElevenLabs default). | Set `max_duration_seconds` from the plan's max call length on every sync. |
| **Prompt size.** Our compiled prompt is ~14–22k characters, and every turn sends it to the LLM. | Flash-class LLMs are cheap per token, and the cost goes into the cost model. The prompt can be trimmed later if needed. |
| **ElevenLabs outage or sync error.** | Decision D4 (fallback). The engine keeps the last good config; sync errors show in the app and Superadmin. |
| **Tool-calling mistakes by a different LLM.** | Phase 0 runs the same scripted calls we used for the sales agent (booking, order, sales, callback, handoff) and compares. |
| **Breaking global users.** | Byte-identical engine payload check for global agents; Gemini code path untouched; new engine columns nullable; Go tests for the default path; per-agent switch back to Gemini. |
| **Too much emotion** (sounds fake or over-salesy) | Small tag whitelist per agent type, at most one tag per turn, forbidden moments (section 15.4), slightly-expressive stability rather than very low. Measured per call (15.7) with an admin switch to turn emotion off instantly. |
| **A tag read as a sound effect** (ElevenLabs warns v4 sometimes does this) | Only gentle voice tags; no sound-effect-like tags such as `[applause]` or `[gulps]`. Every tag is checked in Phase 0 with Yasiru. |
| **Gemini reading tags aloud** (if a tag ever reached the Gemini prompt) | Emotion rules live in a separate template that only the ElevenLabs sync uses. The global byte-identical check also proves no tag text entered the Gemini prompt. |
| **Tags in call logs** | Stripped in the engine before transcripts are stored (6.3). |

---

## 10. Cost (from ElevenLabs pricing, 2026-12-12)

- **Agents:** $0.08 per minute (included minutes, then $0.08/min beyond quota per the FAQ), plus the LLM at the provider's price. Calls beyond the concurrency limit ("burst", allowed up to 3×) cost $0.16/min.
- **Plans:**

| Plan | Price / month | Agent minutes | Concurrent calls |
|---|---|---|---|
| Starter | $6 | 75 | 6 |
| Creator | $22 | 275 | 10 |
| Pro | $99 | 1,238 | 20 |
| Scale | $299 | 3,738 | 30 |
| Business | $990 | 12,375 | 40 |

- **Voice previews** use TTS characters: v4 Turbo $0.04 per 1,000 characters.
- **For our pricing:** each local call minute will cost roughly $0.08 + the LLM (a few cents or less on a Flash model). Local packages are sold in minutes, so this goes straight into the package margin calculation.

---

## 11. Keeping global users safe

1. The only switch is `voice_provider`, set by the compile step only for `market = 'local'` with ElevenLabs enabled.
2. The engine payload for global agents doesn't change: the offline compile check proves it byte for byte before deploy, and the live database is checked again after.
3. The engine's Gemini code is not edited. It only gains an interface, and the call code picks Gemini whenever `voice_provider` is empty.
4. Engine database changes are new nullable columns. The wacaller CRM (engine platform `local`) reads and writes exactly as before.
5. Go tests cover the default (Gemini) path. The full existing test suite must pass before deploy.
6. Rollout order:
   1. the engine change ships first, with no agent using it;
   2. then one local test agent;
   3. then all local agents.

   Each step can be reverted on its own.

---

## 12. Phases

| Phase | Work | Done when |
|---|---|---|
| **0. Proof (no product changes)** | Choose the voice (Yasiru or Yasiru 2) and the LLM. Build a test bridge (like the Gemini probe) that feeds recorded Sinhala and English caller audio and our real compiled prompt and tools into a **test** ElevenLabs agent. Measure understanding, tool calls and response time. Make one real test call to your number. **Emotion tuning (section 15.8):** listen to tagged samples, pick stability, and run scripted sales calls with emotion on and off. | You approve the voice, accuracy, speed **and how much emotion it shows**. |
| 1. Supabase | Migration, `_shared/elevenlabs.ts`, compile hook (local only), voice preview, settings. Global byte-identical check. | ElevenLabs agent auto-created for a test local agent; global payload identical. |
| 2. Engine | Engine database column migration, config API, interface, `ElevenLabsAgent`, factory in WhatsApp and landline calls, tests, deploy. | All tests pass; global calls unchanged; test local agent talks through ElevenLabs. |
| 3. Frontend | Voice step for local, agent label and sync error, Superadmin card. | Typecheck, lint, tests, build. |
| 4. Pilot | Switch the BuildStart (sales) agent to ElevenLabs; real calls; watch logs, latency and cost for a few days. | Stable. |
| 5. All local | Switch eExpertz and future local agents (default for new local agents). | Done. |

---

## 13. Rollback

- **One agent:** set it back to Gemini (Superadmin action). The next compile pushes the Gemini config, and the engine uses Gemini from the next call.
- **All local:** turn off `elevenlabs.enabled_for_local`; recompile local agents.
- **Engine:** restore the previous binary from the backup and restart. The new database columns can stay, since they're ignored.

---

## 14. Decisions needed from you

| # | Decision | My suggestion |
|---|---|---|
| D1 | Which voice: **"Yasiru"** or **"Yasiru 2"** (the demo agent uses Yasiru 2)? Show both to local customers or just one? | Listen to both; offer one at launch. |
| D2 | LLM for the thinking: `gemini-3.8-flash` (as in the demo), or a non-Google model such as `claude-haiku-5-5` / a GPT model? | Start with `gemini-3.8-flash`, reasoning `low`, with a Claude backup; compare in Phase 0. |
| D3 | ElevenLabs plan upgrade before go-live (Starter is far too small: 75 min, 6 concurrent calls). | Pro ($99) for the pilot; Scale when local volume grows. |
| D4 | If ElevenLabs is down when a call comes in: fall back to Gemini (the caller still gets an answer, in a different voice), or play the fallback message and call them back? | Fall back to Gemini, since a missed customer is worse than a different voice. You said no Gemini for local, so your call. |
| D5 | Can I make Phase 0 test calls on the ElevenLabs account? They use a few agent minutes and create one **test** agent, which is deleted after. | Yes, needed to measure Sinhala accuracy. |
| D6 | Keep your existing "Buildstart Sinhala Sales Agent (demo)" untouched? | Yes, we create our own agents and never edit that one. |
| D7 | Emotion level: which tags to allow (15.3) and which stability to use, after listening to the `stability_*.wav` samples? **Decided:** stability **0.3** (you picked `stability_0.3_objection.wav`); the tag lists in 15.3; speed 1.0. |
| D8 | Can owners of local agents switch emotion off for their agent, or is it an admin-only setting? **Decided:** admin-only, and **on by default** for every local ElevenLabs agent. |
| D9 | May we copy the demo agent's pronunciation dictionary ("Yasiru Sinhala-English clarity rules", 102 rules) for our agents? It's only read and copied; the demo agent stays unchanged. **Decided:** yes, copy it if Phase 0 shows it sounds better than no dictionary (A/B test in 15.8). |

---

## 15. Natural emotions in the voice (expressive mode)

Goal: callers should feel they're talking to a real, warm, professional person, like a good sales officer at a bank or telco. **Restrained, not theatrical:** most turns carry no emotion tag at all; the warmth comes from the voice and the wording. A tag is used only where a human would naturally react.

### 15.1 How emotion works in ElevenLabs (v4 Turbo)

| Tool | What it does | Our use |
|---|---|---|
| **Expressive mode** (`conversation_config.tts.expressive_mode: true`) | The agent's TTS follows emotional context and tags, with v4 Turbo's expressive turn-taking. New agents default to off (changelog 2026-12-07), so we must set it. | On, for local ElevenLabs agents only. |
| **Audio tags** in the LLM's reply, e.g. `[laughs softly] ඇත්තටම සර්…` | The voice performs the tag on roughly the next 4–5 words. The tag itself is not spoken (tested). | A small whitelist per agent type (15.3), at most one per turn. |
| **`suggested_audio_tags`** (`[{ tag, description }]`) | Tells the agent which tags it may use, with a short description of when. | Set from the whitelist on every sync. |
| **Stability** (`tts.stability`, 0–1) | Lower is more expressive and varied; higher is steadier and flatter. Very low can sound unstable. **0.3** (decided, D7): noticeably livelier than the default 0.5. Because low stability can occasionally vary more between replies, Phase 0 checks it over full calls. Admins can raise it without a deploy if a reply ever sounds off. |
| **Similarity** (`tts.similarity_boost`) | How closely it sticks to Yasiru's recorded voice. Very high can reduce naturalness. | 0.75 (as in the demo agent). |
| **Speed** (`tts.speed`, 0.7–1.2) | Speaking rate. | 1.0; maybe 0.95 if Sinhala sounds rushed on phone lines. |
| **Punctuation** | `...` gives a thinking pause and weight; `—` a short pause; `?` rising tone. Capital letters add emphasis in English. SSML `<break>` is **not** supported on v4. | The spoken-style rules allow `...` for natural pauses, e.g. "ඔව් සර්... මට තේරෙනවා." |
| **Pronunciation dictionary** (`tts.pronunciation_dictionary_locators`) | Fixes how English words in Sinhala sentences are said. | Reuse the demo agent's 102-rule dictionary (D9). Add business and product names later. |
| Style slider, speaker boost | **Not available on v4** (`can_use_style: false`). | Not used. |

### 15.2 Where emotion belongs in a sales call (and where it doesn't)

| Moment in the call | Human sales officer would… | Allowed |
|---|---|---|
| Opening / greeting | Sound warm and friendly | Warmth from the wording and voice only; **no tag** (the greeting is pre-made while ringing and must be clean) |
| Caller explains their business | Listen, show interest | Optional `[curious]` on a discovery question, rarely |
| Caller describes a problem (missed calls, lost orders, busy staff) | Show understanding | `[understanding]`; `[sighs]` only softly, about **their** problem |
| Caller makes a joke or laughs | Laugh lightly with them | `[laughs softly]`, **only if the caller laughed or joked first** |
| Caller agrees to a demo, books or orders | Sound genuinely pleased | `[pleased]` (not `[excited]`, which sounds like hype) |
| Price objection ("ගණන් වැඩියි") | Stay calm and reassuring | `[understanding]` at most, plus a `...` pause; **no laughing, no excitement** |
| Prices, numbers, dates, times, addresses, order or booking read-backs, payment details | Be clear and exact | **No tags.** Clarity first. |
| Complaint or angry caller | Stay calm and respectful | `[understanding]` at most; **never** laugh, sigh or sound pleased |
| Handoff to a human / ending the call | Polite and warm | No tags |
| Caller is upset or reports bad news (illness, loss) | Be gentle | `[understanding]` only |

**Never used:** `[excited]` in normal turns, `[whispers]`, `[crying]`, `[sarcastic]`, `[mischievously]`, sound effects (`[applause]`, `[gulps]`, …), and written laughs like "හහා" / "haha".

### 15.3 Tag whitelist per agent type

| Agent type | Allowed tags | Why |
|---|---|---|
| **Sales** | `[understanding]`, `[pleased]`, `[laughs softly]`, `[curious]`, `[sighs]` (softly, empathy only) | A sales call needs the most warmth and rapport. |
| **Booking** | `[understanding]`, `[pleased]`, `[laughs softly]` | Mostly practical; a little warmth. |
| **Order** | `[understanding]`, `[pleased]` | Accuracy matters most (items, quantities, addresses); minimal emotion. |

All of this lives in `platform_settings.elevenlabs.expressive.tags_by_type`, so it can be changed without a deploy.

### 15.4 The emotion rules given to the agent (template `elevenlabs.expressive_rules`)

Added only to the ElevenLabs agent's prompt (never to Gemini). Draft, to be tuned in Phase 0:

```
# VOICE AND EMOTION
- Sound like a warm, calm, professional person. Most replies need NO emotion tag; your words and tone carry the warmth.
- You MAY put ONE tag from this list at the start of a sentence, only when it truly fits the moment: {{allowed_tags}}.
  Never more than one tag in a reply, and not in two replies in a row.
- [laughs softly] only after the caller laughs or jokes first. [pleased] only when the caller agrees, books, orders
  or shares good news. [understanding] when the caller shares a problem, worry or objection.
- NEVER use a tag when saying prices, numbers, dates, times, addresses, order or booking details, payment details,
  during complaints, at a handoff, or when ending the call.
- Never write laughter or sounds as words (no "හහා", "haha", "hmm"). Never describe your emotion in words.
- Use "..." for a short natural thinking pause when it helps (e.g. "ඔව් සර්... මට තේරෙනවා."), not in every sentence.
```

### 15.5 Keeping global users and Gemini unaffected

- The emotion rules and tags exist only in the ElevenLabs sync (`_shared/elevenlabs.ts`) and the separate template. The compiled prompt sent to the engine for Gemini is unchanged, and the global byte-identical check proves it.
- Gemini voices would read a tag out loud, so if a local agent falls back to Gemini (decision D4), the engine uses the normal compiled prompt **without** the emotion rules.

### 15.6 Owner-facing (frontend)

- The local voice step shows Yasiru with a short note: "Natural, human-like voice with emotion". The preview sample includes one gentle tag (e.g. `[pleased]`) so owners can hear it.
- No new controls for owners (D8, decided). Emotion is **on by default** for every local ElevenLabs agent. Superadmin gets "Emotion: on/off" globally and per agent, the tag lists per type, and the stability/speed values.

### 15.7 Checking it stays restrained

- The engine strips tags from agent transcripts (6.3) and reports how many tags each call used.
- Superadmin call view shows "emotion tags used: N in M agent turns" per call. Target: **tags in at most ~1 of every 4 agent turns**; calls above that are flagged for review, and the rules or stability are tuned.
- The emergency switch, Emotion off, sets `expressive_mode: false` and empty tags on the next sync, without changing anything else.

### 15.8 Phase 0 emotion tuning (part of Phase 0)

1. ~~You listen to the samples and pick the stability.~~ **Done: 0.3.**
2. Generate each allowed tag in 3 Sinhala sales sentences with Yasiru. Drop any tag that sounds odd or turns into a sound effect.
3. Run the same scripted sales conversations (friendly caller, price objection, complaint, joking caller, ready-to-buy caller) with emotion **on** and **off**. Count tags per turn, check none appear at prices or numbers, and you judge which sounds more human.
4. Pronunciation dictionary A/B (D9): the same 5 sentences with English words, with and without the copied dictionary. Keep it if it sounds better.
5. Lock the rules, tags and stability into `platform_settings` and the template.

### 15.9 Default emotion settings (decided)

```json
"expressive": {
  "enabled": true,
  "stability": 0.3,
  "similarity_boost": 0.75,
  "speed": 1.0,
  "tags_by_type": {
    "sales":   ["understanding", "pleased", "laughs softly", "curious", "sighs"],
    "booking": ["understanding", "pleased", "laughs softly"],
    "order":   ["understanding", "pleased"]
  },
  "pronunciation_dictionary": null
}
```

`pronunciation_dictionary` is filled with our own copy's id and version after the Phase 0 A/B test (D9). Per-agent override (Superadmin only): `elevenlabs_agents.expressive_override` (`null` = use defaults, `false` = emotion off for that agent).

---

## 16. Implementation checklist (for when you say go)

**Before building, still open:** D1 (voice: Yasiru or Yasiru 2), D2 (LLM), D3 (ElevenLabs plan upgrade), D4 (fallback when ElevenLabs is down), D5 (Phase 0 test agent and calls), D6 (leave the demo agent untouched).

### Phase 0: proof (no product changes)
- [ ] Copy the demo agent's pronunciation dictionary into a new dictionary we own (read-only on the demo agent).
- [ ] Create one **test** ElevenLabs agent using our real compiled BuildStart prompt + emotion rules + client tools.
- [ ] Bridge script (scratch only): recorded Sinhala/English caller audio → agent; log transcripts, tool calls, latency and tags per turn.
- [ ] Emotion tuning (15.8), dictionary A/B, one real call to +94769652770.
- [ ] Delete the test agent; write the results into this report.

### Phase 1: Supabase (`calling-agent-global`, supabase3 only)
- [ ] Migration `2026121x0000xx_elevenlabs_local.sql`: `platform_settings.elevenlabs` (with `expressive` from 15.9); table `elevenlabs_agents` (+ `expressive_override`) with row-level security; `channel_configs.voice_provider` (nullable); `voices` rows tagged `local_only`; template `elevenlabs.expressive_rules`.
- [ ] `supabase/functions/_shared/elevenlabs.ts`: API client (create/update/delete agent, signed-URL helper not needed here, TTS for previews), payload builder (prompt + emotion rules, tools, tts and expressive fields, asr keywords, max duration, overrides, auth), change hash.
- [ ] `supabase/functions/_shared/compile-agent.ts`: local + enabled → ElevenLabs sync, then engine payload with `voice_provider` + `elevenlabs`; global path untouched.
- [ ] `supabase/functions/_shared/engine.ts`: optional `voice_provider` / `elevenlabs` fields on `AgentConfigPayload` (omitted for global, so the JSON is byte-identical).
- [ ] `supabase/functions/voice-preview/index.ts`: ElevenLabs TTS for local workspaces + ElevenLabs voices.
- [ ] Agent delete (`account` function): also delete the ElevenLabs agent.
- [ ] Secret `ELEVENLABS_API_KEY` in the supabase3 functions environment only.
- [ ] Tests: payload builder unit tests; global byte-identical compile check; no `[` tag text in any Gemini prompt.

### Phase 2: Go engine (`buildstart-calling-agent`)
- [ ] `migrations/002_voice_provider.sql`: `agent_configs.voice_provider`, `provider_config` (nullable).
- [ ] `cmd/server/sessionstore.go`, `cmd/server/httpapi_agent_config.go`, `cmd/server/agent_config.go`: read/write the new fields.
- [ ] `internal/agent/voice_agent.go`: interface; `GeminiLiveAgent` satisfies it unchanged.
- [ ] `internal/agent/elevenlabs_agent.go`: WebSocket client (signed URL, audio both ways, interruption, transcripts with tag stripping and tag count, client tools, contextual updates, ping/pong, reconnect).
- [ ] `cmd/server/callregistry.go`, `cmd/server/session.go`, `cmd/server/landline_call.go`, `cmd/server/httpapi.go`: use the interface + factory.
- [ ] Tests with a fake ElevenLabs server; full existing test suite green.
- [ ] `ELEVENLABS_API_KEY` in `/opt/buildstart-calling-agent/.env`; back up the binary; deploy at a quiet time.

### Phase 3: Frontend
- [ ] `frontend/src/pages/app/setup/VoicePage.tsx`, `frontend/src/features/setup/hooks.ts`: Yasiru for local workspaces only.
- [ ] Agent page label + ElevenLabs sync error banner.
- [ ] Superadmin: ElevenLabs settings card (LLM, voices, emotion on/off, stability, tag lists), per-agent emotion override and "switch back to Gemini", emotion-tags-per-call in the call view.

### Phases 4–5: pilot on BuildStart (sales), then eExpertz and all new local agents.


---

## 17. Implementation status (built and deployed 2026-12-12)

Everything is deployed but **switched off**: no agent uses ElevenLabs until it is turned on in Superadmin (all local agents) or per agent (pilot).

**Decisions as applied**
- Voice: Yasiru (`lJOTUymzwD2mdnUdmz1l`), `eleven_v4_turbo`, Sinhala.
- Emotion: on by default, admin-only, stability 0.3, similarity 0.75, speed 1.0; tags per agent type as in section 15.
- D2 (LLM): `gemini-3.8-flash`, reasoning `low`. (`minimal` is rejected by the API for this model.)
- D4 (outage): fall back to Gemini. On connect failure the call starts on Gemini with the normal greeting; on a mid-call drop Gemini apologises in the greeting's language and continues with the transcript so far.
- D5: Phase 0 test agent was created, tested and deleted.
- D6: the ElevenLabs demo agent was only read, never changed.

**Change from the plan: no engine database columns.** The engine database is not supabase3, so it was left untouched. The provider travels in the existing `voice_model` field: `elevenlabs:<el agent id>:<fallback Gemini voice>`. Every other value takes the unchanged Gemini path.

**What was built**

| Area | Change |
|---|---|
| Migration `20261213000031_elevenlabs_local_voice` (applied) | `platform_settings.elevenlabs` (`enabled_for_local` false); tables `elevenlabs_agents` (per-agent ElevenLabs agent, provider/emotion overrides, sync error) and `elevenlabs_tools` (shared client tools); voice `el:yasiru` (inactive until enabled); `calls.voice_meta`; prompt template `elevenlabs.expressive_rules`. |
| `_shared/elevenlabs.ts` | Provider decision (local market only), ElevenLabs agent create/update/delete, tools, TTS preview. Never throws: on an error the agent keeps its last good ElevenLabs agent, or stays on Gemini, and the error is saved. |
| `_shared/compile-agent.ts` | Local agents go through the ElevenLabs step before the engine push. Global agents: unchanged payload. |
| `admin-api` | `elevenlabs` setting (validated; turning it on shows Yasiru to local accounts and re-syncs local agents); new `set_agent_voice` action (per-agent Auto/ElevenLabs/Gemini + emotion). |
| `voice-preview` | Yasiru preview through ElevenLabs (local accounts only). |
| `engine-webhook` | Stores `call.completed` voice stats in `calls.voice_meta`. |
| `account` | Deletes the ElevenLabs agent when an agent is removed. |
| Engine `a38e09a` (deployed) | `VoiceAgent` interface; `ElevenLabsAgent` (WebSocket bridge, 16 kHz, tools, interruptions, greeting while ringing, emotion tags stripped from transcripts and counted, Gemini fallback); WhatsApp and landline both supported. |
| Frontend (needs push) | Voice page: local accounts see Yasiru when enabled. Superadmin → Settings: ElevenLabs card. Superadmin → Agents: per-agent voice + emotion for local agents. |

**Verified**
- Deno tests 43/43, Go tests all packages, frontend typecheck/lint/tests/build.
- Phase 0: real engine code ↔ ElevenLabs agent built from BuildStart's compiled prompt. Greeting played, Sinhala understood, `capture_lead` and `end_call` tool calls worked, emotion tags used sparingly (1 to 4 per call), reply ≈ 2 to 2.5 s after the caller stops (LLM first token ≈ 1.2 s).
- After deploy, all 8 engine agent configs were recompiled by the new code; 7 were byte-identical and 1 (paused, disconnected eExpertz order agent, used for the pilot test) was refreshed from a stale copy.
- Pilot path: switching that agent to ElevenLabs created its ElevenLabs agent and set `voice_model` to `elevenlabs:…`; switching back restored the Gemini voice.

**Before turning it on**
- BuildStart's greeting and notes say "Mama Sanduni" (female), but Yasiru is a male voice. Update the persona name first.
- The ElevenLabs Starter plan (≈75 min, 6 concurrent calls) is too small for all local agents (D3).
- Make one real WhatsApp test call in the daytime with a piloted agent.

**Rollback**
- Instant: Superadmin → Settings → ElevenLabs off (or per-agent "Gemini"). Agents return to Gemini on the next compile (≤ 5 min).
- Engine: `/opt/buildstart-calling-agent/buildstart-calling-server.before-elevenlabs`.
- Functions: `/opt/supabase-project3/backups/functions-before-elevenlabs.tgz`.
