# ElevenLabs voice (Yasiru) for local customers: plan

Status: **plan only, nothing built yet.** Written 2026-12-12.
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
| Transcripts | `user_transcript` → caller line; `agent_response` (+ `agent_response_correction`) → agent line. Same `OnTranscript`, so call logs and summaries work unchanged. |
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
| **0. Proof (no product changes)** | Choose the voice (Yasiru or Yasiru 2) and the LLM. Build a test bridge (like the Gemini probe) that feeds recorded Sinhala and English caller audio and our real compiled prompt and tools into a **test** ElevenLabs agent. Measure understanding, tool calls and response time. Make one real test call to your number. | You approve the voice, accuracy and speed. |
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
