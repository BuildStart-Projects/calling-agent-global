# Local calls: Gemini Transcribe (listen) + GPT-6 Luna (think) + ElevenLabs TTS (Hasini): migration plan

Status: **Phases 0–5 done (2026-12-13).** What was built, the test calls, the measured cost and the open points are in section 15.

> **Main change after the tests:** the first version of this plan used `gemini-4-hydrogen` to listen and think. It was too slow (about 1 s slower per reply) and cost more than estimated. Listening and thinking are now two separate models.

> **Scope: LOCAL USERS ONLY** (`workspaces.market = 'local'`).
>
> **Global users stay exactly as they are**:
> - Gemini Live (`gemini-3.1-flash-live-preview`) with its built-in Google speech detection.
> - Same code (`internal/agent/gemini_live.go` is not edited).
> - Same prompts, same payload from the compile.
>
> The separate wacaller CRM that shares the engine is not touched either.

---

## 1. Summary

**Today**, local calls run on an **ElevenLabs Agent**. ElevenLabs does all three jobs:

| Job | Today |
|---|---|
| Listening | Scribe v3 |
| Thinking | gpt-5.4-mini ("fast" tier) |
| Speaking | Hasini voice on eleven_v4_turbo |

A conversation minute costs about **$0.095**:
- $0.080 agent fee (439 credits/min)
- $0.015 for GPT

**New design.** The ElevenLabs Agent is removed. Its jobs are split:

| Job | Who does it |
|---|---|
| Turn-taking (when the caller has finished, stopping when the caller talks, silence handling) | **Our own speech detector in the Go engine**, with the same 300 ms interruption rule that works on global calls (section 5.3). |
| Listening | **`gemini-transcribe-live-1`**, called directly at Google with our Gemini key. Backup: `gemini-transcribe-1` with the same key (section 5.4). |
| Thinking | **GPT-6 Luna** (`openai/gpt-6-luna`), reasoning off, through **OpenRouter**. It streams back exactly what Hasini should say, plus any tool calls. |
| Speaking | **ElevenLabs TTS only**: the same **Hasini** voice (`OOT6r1he50Xkl4nLse5K`) on the same **`eleven_v4_turbo`** model, streamed. ElevenLabs is used for nothing else. |

**Expected cost: about $0.033 per conversation minute, roughly 65% cheaper** (section 3).

**Decided**
- Listening: `gemini-transcribe-live-1` (Google). **Never ElevenLabs for listening.**
- Thinking: `openai/gpt-6-luna` through OpenRouter, reasoning off.
- TTS: `eleven_v4_turbo`, Hasini only.
- Applies to **all local agents** at once (no side-by-side pilot). The ElevenLabs Agent path is **replaced, not kept**.
- Rollback = older git commits plus the server backups (section 12).
- No real users are on local calls yet.

---

## 2. Facts this plan is based on (all measured or read on 2026-12-12/13)

### 2.1 ElevenLabs TTS cost (measured with our key)

12 real Hasini replies from Sales-agent calls were sent to the TTS API on its own (no agent):

| Measurement | Result |
|---|---|
| v4 turbo cost | **0.22 credits per character** (every reply 0.215–0.224) |
| v4 turbo per second of speech | **2.94 credits** |
| Plain `eleven_v4` | double: 0.44 credits per character |
| Sinhala vs English | **same price** (100 English characters = 22 credits) |
| Other TTS models | flash v2.5, turbo v2.5, v3, multilingual v2: **no Sinhala**. Only v4 and v4 turbo support it. |
| Credit price | ≈ $0.0001818 ($22 Creator plan / 121,000 credits) |

### 2.2 Our call profile (Sales agent, Hasini, calls ≥ 30 s, ~60 minutes in total)

| Measurement | Value |
|---|---|
| Hasini speech | **614 characters** per conversation minute (≈ 44 s of audio) |
| Caller speech | ≈ 20 s per minute |
| Hasini replies | 5.4 per minute |
| Caller turns | 3.4 per minute |
| Compiled prompt | **35,906 characters** + 8 tools ≈ 8–9k tokens, sent with every request |
| LLM input | ≈ 48k tokens per minute, ~97% of it cache hits (measured on GPT) |
| LLM output | 257 tokens per minute (+ thinking) |
| Today's reply delay | **1.56 s** typical, 3.20 s for the slowest 10% (measured on the recordings, 136 turns). ElevenLabs' own figure is 1.34 s / 2.44 s. The earlier "2–2.5 s" was wrong. |

### 2.3 The models (official prices, checked 2026-12-13)

| Item | `gemini-transcribe-live-1` (listen) | `gemini-transcribe-1` (backup) | `openai/gpt-6-luna` (think) |
|---|---|---|---|
| Price | $0.0038/min audio in + $0.0026/min text out | $0.0019/min in + $0.0013/min out | per 1M tokens: $0.10 in, $0.01 cached, $0.50 out |
| How it's called | Live WebSocket, 16 kHz PCM | one request per audio clip | streaming chat request with tools |
| Free-tier limit | 50,000 tokens/min, no daily limit set | 30 requests/min, **300 requests/day** | paid key |
| Tier 1 limit (billing on) | 200,000 tokens/min | 150 requests/min, 1,500/day | — |
| Other | 10 minutes per connection | — | text only, it can't hear audio |

- `gemini-transcribe-live-1` is **not on OpenRouter**; it has to be called at Google directly.
- **Sinhala and Tamil are not on Google's published language list**, but both worked in the tests with the language codes `si-LK` and `ta-IN`.
- **Our Gemini key is on the free tier.** On the free tier Google may use the audio to improve its products. **Turn billing on before real customers call.**

### 2.4 Phase 0 results

**Models compared for thinking** (the same 53 real caller turns, real Sales prompt and tools, through OpenRouter):

| Model | First phrase, typical / slowest 10% | Model cost per minute | Result |
|---|---|---|---|
| Gemini 3.5 Flash-Lite | 0.62 / 0.77 s | $0.004 | fast; made mistakes with tools in earlier tests |
| **GPT-6 Luna** | **0.74 / 1.12 s** | **$0.001** | **chosen**: natural Sinhala, no wrong facts seen |
| GPT-5.4 mini (today's model) | 0.81 / 1.17 s | $0.010 | baseline |
| Claude Haiku 5.5 | 0.86 / 1.03 s | $0.002 | wrong call-minute calculations |
| Gemini 3.6 Flash | 0.99 / 1.32 s | $0.008 | wrong minutes offer once |
| GPT-6.1 Terra | 1.06 / 1.50 s | $0.007 | most careful; **second choice** |
| Gemini 3.8 Flash | 1.62 / 2.12 s | $0.008 | too slow |
| Gemini 4 Hydrogen | 1.78 / 3.11 s | $0.047 | best Sinhala, but too slow; paid priority didn't help |

**Full chain on 9 recorded calls** (caller audio replayed at real speed: Gemini hears → Luna answers → Hasini speaks; 139 detected turns):

| Measurement | Result |
|---|---|
| Caller stops → Hasini's first sound, no tool used | **1.44 s** typical, 1.86 s slowest 10% |
| Same, when a tool was used | 2.7 s typical, 3.3 s slowest 10% (fixes in 5.5) |
| Transcript ready after the end-of-speech signal | 0.1–0.4 s |
| Luna's first words after the transcript | 0.6–0.8 s |
| Hasini's first sound after Luna's first words | 0.15 s |
| Luna's cost | $0.0003 per reply, 98% of the prompt cached |
| Noise and coughs ignored (both Google models heard no speech) | 15 turns |

**What went wrong, and the fix that worked**

| Problem | Fix |
|---|---|
| With one Gemini connection for the whole call, Google dropped 4 of 9 connections ("high demand"), and one call got no transcript at all, every time | **A fresh connection for every caller turn**, opened in advance. That call went from 0 of 10 turns to 7 of 10, and to 10 of 10 with the Sinhala code set as well. |
| With automatic language detection, short answers were written in Spanish, Hebrew or Arabic | Set the language codes (5.4) |
| Google is busy for some turns (about 1 in 11 backup requests) | Backup `gemini-transcribe-1`, retried up to 4 times: 45 of 45 clips recovered |
| With only `si-LK` set, a Tamil-speaking caller was written down as meaningless Sinhala | Set `si-LK` and `ta-IN` together (5.4) |
| Luna saved the same lead again on most turns | Keep earlier tool calls in the history: tool turns fell from 66 to 39 (5.5) |

**Not tested yet:** live two-way calls, interruptions with this chain, landline audio, and a whole call in Tamil.

---

## 3. Cost per conversation minute

| Part | Today (ElevenLabs Agent) | New |
|---|---|---|
| Hasini voice (v4 turbo) | $0.080 (billed per connected minute) | **$0.025** (614 chars × 0.22 credits) |
| Speech cut off when the caller interrupts (~10%) | — | $0.003 |
| Listening | included | **~$0.003** (only the caller's turns are sent, about half of each minute) |
| Thinking | $0.015 (GPT-5.4 mini) | **~$0.002** (GPT-6 Luna, including early answers that are thrown away) |
| **Total** | **$0.095 (≈ Rs. 28.5)** | **≈ $0.033 (≈ Rs. 10)** |

**Risks to the estimate**
- **Longer replies.** The voice is now about 75% of the cost, so reply length matters most.
- **Cache misses on Luna** barely matter: even with no caching at all, thinking would cost under $0.01 per minute.

**How the new design changes cost**
- Cost now follows **what Hasini says**. Silence, the caller talking and waiting for tools cost almost nothing.
- **Shorter replies cut cost directly.** At about 450 characters per minute, the total drops to about $0.026/min.
- A fixed greeting is generated once and replayed from cache, so it's free after the first call.

---

## 4. How a call works after the change

```
WhatsApp / landline caller audio (16 kHz)
        │
        ▼
 Go engine: TurnDetector ─────────────────────┐
   │ caller speaks: audio streams to Gemini    │ caller starts talking while Hasini speaks
   ▼                                           ▼
 gemini-transcribe-live-1                     BARGE-IN: stop playback now, cancel the Luna
   (new connection per turn, opened early)    request, drop the TTS connection, keep only the
   │ 300 ms of silence → "end" signal         part of the reply that was actually heard
   │ text back in 0.1–0.4 s (busy/late → gemini-transcribe-1)
   ▼
 GPT-6 Luna through OpenRouter (streaming)
   in:  system prompt (cached) + history (text and tool calls) + what the caller said
   out: reply text (streamed) + tool calls
   │                     │
   │ text as it arrives  │ tool call → engine-tools (same as today) → result → Luna continues
   ▼
 ElevenLabs Dialogue WebSocket (Hasini, eleven_v4_turbo, pcm_16000, pronunciation dictionary)
   │ audio chunks (played only once the caller has been silent for 600 ms)
   ▼
 Same output path as today: voice mastering → speed 1.1× (time-stretch) → caller
```

**What stays exactly the same**
- Call setup, ringing, answer and hang-up, and missed-call detection plus auto-callback.
- The tools (same `engine-tools` function, same database writes), and `end_call`.
- The max-duration timer and the 30-second warning.
- Recordings, transcripts in the inbox and call log, post-call analysis (Gemini), and the `call.*` webhooks.
- The voice preview, the pronunciation word list, speed 1.1×, Sinhala number words in prices and greetings (`sinhala-speech.ts`), and the Gemini Live fallback voice (Zephyr).
- Global accounts and the wacaller CRM.

---

## 5. Go engine (`buildstart-calling-agent`)

### 5.1 Where it plugs in

- The engine already selects a voice per call through the `VoiceAgent` interface (`internal/agent/voice_agent.go`). Calls go through `session.go` (WhatsApp) and `landline_call.go` (landline).
- The new agent implements that same interface, so call handling, tools, recordings and webhooks are unchanged.
- **New `voice_model` value** for local agents. The engine database is **not** supabase3, so we don't add columns; the settings travel in the existing `voice_model` text field, as before:
  ```
  eltts:{"voice_id":"OOT6r1he50Xkl4nLse5K","tts_model":"eleven_v4_turbo","lang":"si",
         "llm":"openai/gpt-6-luna","thinking":"none",
         "stt_model":"gemini-transcribe-live-1","stt_backup":"gemini-transcribe-1","stt_langs":["si-LK","ta-IN"],
         "speed":1.1,"stability":0.3,"similarity":0.75,"dict":"<id>:<version>",
         "fallback":"Zephyr","end_silence_ms":600,"speculative_ms":300,"barge_in_ms":300,"turn_timeout_s":7}
  ```
  - Only calling-agent-global local compiles ever produce `eltts:`, so global agents and the CRM can't reach this path.
  - The old `elevenlabs:<agent id>:…` format is removed. A config still holding it (only for the few minutes before the recompile) gets the Gemini fallback voice.

### 5.2 New files (replacing `internal/agent/elevenlabs_agent.go`)

| File | What it does |
|---|---|
| `internal/agent/cascade_agent.go` | `CascadeAgent`: implements `VoiceAgent` and runs the turn loop. It reuses the audio-out code of today's `ElevenLabsAgent`: voice mastering, playback clock (`IsModelSpeaking`), time-stretch (`timestretch.go`), flush timer, emotion-tag stripping, the greeting buffer while ringing, the Gemini Live fallback, and `VoiceStats`. |
| `internal/agent/turn_detector.go` | Our own speech detector (5.3): end-of-turn and barge-in decisions, 300 ms interruption rule as on global calls. |
| `internal/agent/transcribe_live.go` | Client for `gemini-transcribe-live-1`: one connection per caller turn with the next one already open, manual start/end signals from our detector, language codes, custom vocabulary. Includes the `gemini-transcribe-1` backup with retry. |
| `internal/agent/openrouter_stream.go` | Streaming client for `openai/gpt-6-luna` (`/api/v1/chat/completions`): system prompt, text history with tool calls, tools, `reasoning.effort = "none"`, `provider.data_collection = "deny"` (no provider that keeps or trains on our data), `provider.sort = "latency"`, cancel on barge-in, usage and billed cost per request. |
| `internal/agent/eleven_tts.go` | ElevenLabs **Text-to-Dialogue WebSocket** (`/v1/text-to-dialogue/stream-input`, `model_id=eleven_v4_turbo`, `output_format=pcm_16000`, `language_code=si`, `sync_alignment=true`, voice settings, pronunciation dictionary). It is the only ElevenLabs WebSocket that accepts v4 turbo; `stream-input` and `multi-stream-input` return HTTP 400. First sound in about 0.08 s. `keep_alive` is needed every 20 s. It has no cancel message, so on barge-in we drop the connection and open a new one (0.05 s). |
| `internal/agent/cascade_history.go` | Conversation history: caller lines (text from 5.4); Hasini lines as actually heard (cut at barge-in); **tool calls and their results** (without them Luna repeats the same tool); system cues. |
| `internal/agent/speech_text.go` | Cleans the model's text before it is spoken (no tags, markdown, emoji or stray letters of other scripts) and recognises Sinhala, Tamil and English. Sentence splitting wasn't needed: ElevenLabs collects the streamed words itself. |
| `internal/agent/cascade_config.go` | Reads `voice_model = "eltts:{…}"`, with defaults and limits. |
| `internal/agent/wslink.go` | The WebSocket connection shared by listening and speaking (connects in the background, keeps keys out of errors). |

`gemini_live.go` (the fallback, and the global accounts) is **not changed**.

### 5.3 Turn-taking: detecting when the caller talks (local only)

#### How global calls do it today (stays unchanged)

- Global calls stream the caller's audio continuously to **Gemini Live**. **Google's speech detection inside Gemini Live** decides when the caller has finished, and when they talk over the agent.
- On an interruption Google sends an `interrupted` message. The engine then drops the agent's queued audio (`onInterrupt` → `FlushCapturedPCM`) and ignores the rest of that reply.
- Our only setting there is **`bargeInMinSpeechMs = 300`** (`internal/agent/gemini_live.go`, sent to Google as `prefixPaddingMs`): the caller must speak for 300 ms before it counts as an interruption.
- On landline calls, `internal/landline/audio/gate.go` removes hiss and echo before the audio goes to Google.
- **None of this changes.** This plan doesn't edit `gemini_live.go`, the global prompts or the global call path.

#### Why local can't simply use the global detector

The detection is built into the Gemini Live session, and that session always produces its own spoken reply. Using it only to detect speech would mean:
- running a second model per call;
- paying for audio we throw away;
- making local depend on the global voice model.

So local gets its own detector, built to **behave like global**.

#### Decision: our own detector in Go (confirmed in Phase 0)

- Runs inside the engine: no extra cost, no network delay, and it doesn't depend on which model does the thinking.
- It has to be pure Go, because the engine is built with `CGO_ENABLED=0`. First version:
  - **loudness only**, level 300 in 20 ms steps. In the tests, the speech-probability code already in the engine (`mlow/vad.go`) made no difference;
  - optionally, the caller phone's own speech flag in each WhatsApp packet (`toc.VAD`).
- **Measured on 23 recorded calls (52 minutes):** 97.8% of caller turns found, and 91% of interruptions caught 0.28–0.34 s after the caller starts.
- **Reused from global:**
  - the **300 ms** interruption rule;
  - the same audio flush on interruption (`onInterrupt` → `FlushCapturedPCM`);
  - the landline noise and echo gate (`gate.go`), for landline calls.
- Thresholds were tuned on real recordings (Phase 0) and are checked again on test calls (Phase 4).

#### Google's own end-of-speech detection: tested, not used

- `gemini-transcribe-live-1` can also decide by itself when the caller has finished. In the test this was slower (0.23 s against 0.1 s for the text), and it misheard a short answer that our own signal got right.
- So Google's automatic detection is **switched off** (`automaticActivityDetection.disabled = true`), and our detector sends `activityStart` and `activityEnd`.
- It also works as a **noise filter**: when Google finds no words in a sound, Hasini ignores it.

#### The rules (all values configurable from Superadmin)

Today ElevenLabs does this with `turn_eagerness: "eager"`, `speculative_turn: true` and `turn_timeout: 7`.

| Behaviour | New rule |
|---|---|
| Caller finished | Caller speech of at least **200 ms**, then **600 ms of silence**. |
| Faster start ("speculative") | At **300 ms** of silence, the transcript is requested and Luna starts answering. Nothing is played before 600 ms. If the caller goes on talking, that answer is thrown away and the **whole turn's audio is sent again** on a new connection, so the sentence isn't cut in two. Tested: 60 answers thrown away over 139 turns, about 2 cents in total. |
| **Stop when the caller talks (barge-in)** | Caller speech ≥ **300 ms** (same as global) while Hasini is speaking or has audio queued, then: (1) `OnInterrupt` → flush queued audio (same as global and today); (2) cancel the Luna request; (3) drop the TTS connection and open a new one; (4) save only the heard part of the reply in history, estimated from playback position; (5) start listening to the new turn. |
| No false stops | Short sounds ("ok", "hmm", a cough, under 300 ms) don't stop Hasini. During Hasini's speech the caller must reach **15% of her level** (this cut false stops from 0.46 to 0.20 per minute); this is the same idea as the landline echo guard in `gate.go` (WhatsApp phones cancel echo themselves; landlines need the guard). |
| Silence | If the caller says nothing for **7 s** after Hasini finishes, the model gets a "caller is silent" cue and says something short. Repeated silence → polite goodbye, as now. |
| WhatsApp silence packets | While the caller is silent, the phone sends comfort-noise frames or nothing; missing audio counts as silence (timer-based). |

### 5.4 Listening, and the transcript

1. **One connection per caller turn.** The next connection is always open and waiting, so connecting adds no delay. This also avoids the 10-minute connection limit.
2. When our detector hears speech (200 ms), the engine sends `activityStart`, the last 400 ms of audio from before that moment, and then the live audio.
3. At 300 ms of silence it sends `activityEnd`. The final text normally arrives 0.1–0.4 s later.
4. **Backup:** if there is no text after **250 ms**, or Google closes the connection ("high demand"), the same audio also goes to `gemini-transcribe-1`. Whichever answers first is used. If that is busy too, retry straight away, up to 4 tries.
5. If both return nothing, it was noise: no reply.
6. **Languages:** `languageCodes: ["si-LK", "ta-IN"]`. Never leave this empty.
   - With both codes, Sinhala stayed as good as with Sinhala alone, and some Tamil sentences came through.
   - Tamil was clearly better with `ta-IN` alone. So when a caller speaks or asks for Tamil, the rest of the call switches to `ta-IN` first. **This switch still has to be tested.**
7. **Custom vocabulary:** today's ElevenLabs `asr keywords` (business, product and package names) go into `customVocabulary`.
8. The text is also the caller line in the call log and inbox (`OnTranscript`) and in the history. No separate transcript call is needed.

### 5.5 Thinking and tools

- **Prompt order, for caching:**
  1. system instruction = the compiled business prompt (identical for every call of the agent);
  2. then the `[LIVE CALL CONTEXT]` block (time, caller number, campaign notes) as the first conversation message;
  3. then the history.

  Today the live context comes *before* the business prompt (`buildCallPrompt`), which would stop the cached prompt being reused across calls. With the new order, 98% of the prompt was cached in the tests.
- **Tools:**
  - Same declarations as today (`tools_json`, wrapped in the OpenAI tool format for OpenRouter), executed through the existing `onToolCall` → `engine-tools`.
  - **Earlier tool calls and their results stay in the history.** Without them Luna saved the same lead 48 times over the 9 calls; with them, 17.
  - The prompt tells Luna to speak first and then use the tool. She often doesn't, so the engine covers it: if a tool call arrives **without any words**, Hasini plays a short, already generated line ("හරි, පොඩ්ඩක් ඉන්න"). It isn't played for `end_call`. *(Not tested yet.)*
  - If Luna has already spoken and the tool only records something (such as `capture_lead`), the engine doesn't wait for a second answer.
  - If `end_call` arrives without words, the engine plays a short goodbye first. This happened on a few turns in the tests.
  - Tested and rejected: hiding `capture_lead` from Luna and saving leads in the background. She then asked for a human handoff 17 times instead.
  - Tool timeout is 10 s, as today.
- **`end_call`:** unchanged. Hasini finishes the goodbye (up to 8 s), then the engine hangs up.
- **30-second warning (`SendSystemCue`):** added to history as a system note. It doesn't interrupt Hasini.
- **Errors:**
  - A Luna error is retried once (same request). Second-choice model: `openai/gpt-6.1-terra`.
  - A second failure, or the TTS connection failing, switches to the **Gemini Live fallback** with the transcript so far. This uses the existing `midCallApology` and `midCallContext` code, so the caller is never left in silence.

### 5.6 Greeting

| Case | How the greeting is played |
|---|---|
| Inbound | TTS for the greeting is generated **while the phone rings** and played the moment the call is answered (same as today). |
| Fixed greeting (same text every call) | Cached in engine memory, keyed by text + voice + settings, so repeat calls cost nothing. |
| Callbacks, campaigns, confirmations | Personalised greetings are generated when the call is answered, streamed (first audio ≈ 300 ms). |

### 5.7 Measurement (logged on every turn, summed in `call.completed`)

**Logged per turn:**
- caller stopped → transcript ready (ms), and which model wrote it (live / backup);
- Luna first words (ms);
- first TTS audio (ms);
- **total reply delay**;
- tokens (new / cached / output) and OpenRouter's billed cost;
- TTS characters;
- whether the turn was interrupted.

**Sent in `call.completed` as `voice`**, stored in `calls.voice_meta` (the webhook already does this):
- provider `gemini-stt+luna+elevenlabs-tts`;
- totals of the above;
- estimated cost in $ (TTS characters × 0.22 credits + Gemini audio minutes + Luna's billed cost);
- average and 90th-percentile reply delay;
- interruptions;
- cache hit %;
- how often the transcription backup was used.

### 5.8 Tests (engine)

Fake Gemini Live, fake OpenRouter and fake ElevenLabs WebSocket servers (same pattern as `elevenlabs_agent_test.go`), covering:
- a normal turn;
- speculative turn thrown away, and the whole turn heard again;
- transcription busy, late or empty → backup → retry → noise ignored;
- tool call without words → holding line; `end_call` without words → goodbye;
- barge-in (stream cancelled, history cut, audio flushed);
- tool round trip;
- `end_call`;
- greeting while ringing, and greeting cache;
- 7-second silence;
- Luna error → retry → fallback;
- TTS drop → fallback;
- emotion tags stripped;
- speed 1.1×;
- an `eltts:` config parsed correctly; a global config still produces `GeminiLiveAgent`.

Also: `go vet`, `gofmt`, `go test -race ./...`.

---

## 6. Supabase (`calling-agent-global`, supabase3 only)

### 6.1 `_shared/elevenlabs.ts` and compile

- `applyElevenLabs` **no longer creates or updates ElevenLabs Agents**. Removed: `agentBody`, `ensureTools`, `clientToolConfigs`, signed-URL use.
- For a local agent it now:
  1. adapts the prompt as today: Sinhala number words (`annotateAround`), the `elevenlabs.sinhala_speech` template, and `speakDigits` on greetings;
  2. adds the new **voice output rules** template (6.2);
  3. puts the result in `cfg.business_prompt`;
  4. ensures the pronunciation dictionary (`ensureDictionary`, kept);
  5. writes `cfg.voice_model = "eltts:{…}"` from `platform_settings.elevenlabs`.
- `useElevenLabs`, `provider_override` (per-agent Gemini switch in Superadmin) and `speaksSinhala` / `speakableCall` / `speakableResult` stay as they are.
- `compile-agent.ts`: unchanged apart from the call above. **Global agents get the same payload as today.** We check this with an offline compile diff before deploying.
- `deleteElevenLabsAgent`: removed. Its callers in `account` are cleaned up, since there are no agents left to delete.

### 6.2 Prompt changes (new template `elevenlabs.voice_output_rules`, local only)

The model's text goes straight to TTS, so the prompt must say:
- Reply with **only the words Hasini says**: no markdown, lists, emoji, brackets, stage directions or tags.
- **Short replies**: one or two sentences, one question at a time. This is the biggest cost lever now (section 3).
- Write numbers, prices, times and phone numbers as spoken Sinhala words (the existing number-word annotations stay).
- Answer packages, prices and features **from the instructions**; use `search_knowledge` only when the answer isn't there.
- When using a tool, say the reply (or one short line) first, in the same message.
- Use `capture_lead` once, when the caller agrees to a next step or the call is ending; again only if something important changes.
- Never use `end_call` without saying goodbye.
- Speak Sinhala unless the caller clearly speaks Tamil or English in a full sentence.
- The caller's words come from speech recognition and can contain mistakes. If a turn makes no sense, ask them to repeat; never guess.

**Fix first: the live Sales prompt contains two prices for Calls Starter.** The product list says Rs 6,999 (offer) and Rs 7,999 (normal); "RECORD 01" in the custom instructions says Rs 7,999 and Rs 8,999. Several models, including today's live agent, quoted the second one. The correct price has to be confirmed.

### 6.3 Migration `2026121400xx_gemini_elevenlabs_tts.sql` (supabase3)

1. Set the new **`platform_settings.elevenlabs`** fields:

   | Field | Value |
   |---|---|
   | `llm` | `"openai/gpt-6-luna"` |
   | `reasoning_effort` | `"none"` |
   | `stt_model` | `"gemini-transcribe-live-1"` |
   | `stt_backup` | `"gemini-transcribe-1"` |
   | `stt_langs` | `["si-LK","ta-IN"]` |
   | `stt_backup_after_ms` | 250 |
   | `end_silence_ms` | 600 |
   | `speculative_ms` | 300 |
   | `barge_in_ms` | 300 (same as global calls) |
   | `barge_in_level` | 15 (% of Hasini's level) |
   | `min_speech_ms` | 200 |
   | `turn_timeout` | 7 |

   - **Removed** (Agent-only): `service_tier`, `asr_quality`, `turn_eagerness`, `speculative_turn`.
   - **Kept**: `tts_model` (`eleven_v4_turbo`), `voices` (Hasini), `default_voice`, `fallback_gemini_voice` (Zephyr), `temperature`, `expressive` (speed 1.1, stability, similarity, pronunciation words; emotion stays off).
2. Insert the `elevenlabs.voice_output_rules` prompt template.
3. **`elevenlabs_agents`**:
   - clear `el_agent_id`, `voice_id`, `synced_hash`;
   - keep the table for `provider_override`, `expressive_override` and `sync_error`.
4. **`elevenlabs_tools`**: delete the 8 client-tool rows; keep the pronunciation-dictionary row.
5. Set `pending_compile = true` for local agents, so the compile sweep pushes the new config to the engine.

### 6.4 Other functions

| Function | Change |
|---|---|
| `admin-api` | Validate the new settings fields; `set_agent_voice` provider values stay `elevenlabs` / `gemini`. |
| `engine-webhook` | No logic change: `voice_meta` already stores `d.voice`. Its log line also gets the cost and latency fields. |
| `voice-preview` | No change (it already uses ElevenLabs TTS). |

### 6.5 Clean-up on the ElevenLabs account (after the new path works)

Delete the two ElevenLabs Agents:
- Inquiry `agent_0101m9mye7tdewwvfaqp77zfgj5z`
- Sales `agent_9701m9myeanhemvtwxvs806b0ptb`

Also delete their 8 client tools. Keep the Hasini voice and the pronunciation dictionary.

---

## 7. Frontend (`calling-agent-global/frontend`)

**Superadmin → Settings → "ElevenLabs voice (local accounts only)"** is renamed **"Local voice: Hasini (ElevenLabs) + GPT-6 Luna"**:

| Field | Change |
|---|---|
| "LLM (thinking)" | becomes **Thinking model** (default `openai/gpt-6-luna`) |
| "Reasoning effort" | stays, default `none` |
| "LLM tier (fast)" | removed |
| New fields | **Listening model** and **backup**; **Languages**; **End-of-turn silence (ms)**; **Fast start after (ms)**; **Interruption needs (ms)** (default 300, same as global); **Silence prompt after (s)** |

Kept as they are: voice, TTS model, speed, fallback voice, temperature, pronunciation words.

**Superadmin → Agents:** the per-agent voice switch label changes from "ElevenLabs" to "Hasini (ElevenLabs)" (Gemini override kept).

Comments and help text that mention ElevenLabs Agents are updated. Typecheck, lint, tests and build must pass.

---

## 8. Latency plan

**Target: no slower than today (1.56 s typical). Measured in Phase 0: 1.44 s when no tool is used.**

| Step | Measured |
|---|---|
| Silence before the request leaves (fast start) | 0.30 s |
| Transcript ready | 0.1–0.4 s |
| Luna's first words | 0.6–0.8 s |
| Hasini's first sound (connection already open) | 0.15 s |
| **Total** | **1.44 s typical, 1.86 s slowest 10%** |

Turns with a tool took 2.7 s. The changes in 5.5 (tool history, holding line) are meant to bring the first sound close to the normal figure; Phase 4 has to confirm it.

**How we keep it low**
- Stream everything.
- Have the next Gemini and ElevenLabs connections open before they're needed.
- Start the request early (speculative turn).
- Send Luna's words to TTS as they arrive.
- Cache-friendly prompt order.
- Ask OpenRouter for the fastest provider (`sort: latency`).
- Ask the backup transcriber after 250 ms instead of waiting for an error.
- Short replies.

**If Luna turns out too weak in real calls**, switch to `openai/gpt-6.1-terra` (about 0.3 s slower, ~$0.006 more per minute). It's a settings change, not code.

---

## 9. Phases

### Phase 0: prove it — **DONE (2026-12-13)**

Run from the Hetzner server with the real Sales prompt, its tools and recorded Sinhala calls. Nothing live was changed. Results are in section 2.4.

| Test | Result |
|---|---|
| Hydrogen, 3.8 Flash, 3.5 Flash-Lite and five other models | GPT-6 Luna chosen |
| ElevenLabs WebSocket with v4 turbo | Dialogue WebSocket works (first sound 0.08 s, 8 at once fine); the others don't |
| Voice cost | 0.22 credits per character confirmed |
| Our speech detector | 97.8% of turns, 91% of interruptions |
| `gemini-transcribe-live-1` on real phone audio | good Sinhala; needs one connection per turn, language codes and the backup |
| Full chain on 9 calls | 1.44 s typical without tools |

**Before Phase 1:**
1. Confirm the Calls Starter price (6.2).
2. Put an OpenRouter key in the engine's server env file. Use a **new** key, not the one used for testing.

**Before real customers:** turn on billing for the Gemini key.

### Phase 1: engine

Build 5.2–5.8, then deploy per the engine workflow:
1. commit → push;
2. build;
3. back up the binary as `buildstart-calling-server.before-eltts`;
4. restart when no call is active.

Global calls are re-checked after the restart (a test call or the logs).

### Phase 2: Supabase

1. Change `_shared/elevenlabs.ts`, the compile, `admin-api` and the webhook log.
2. Apply the migration (supabase3 only).
3. Deploy the functions (backup `functions-before-eltts.tgz`).
4. Run the compile sweep.
5. Check: every local agent's engine config has `eltts:`; global configs are byte-identical.

### Phase 3: frontend

Section 7 changes. **You commit and push** (Vercel deploys).

### Phase 4: real test calls to +94769652770

Both directions, plus callback and landline. For each call, check:
- greeting;
- Sinhala understanding;
- reply delay;
- interrupting Hasini mid-sentence;
- long caller pauses;
- 7-second silence;
- a caller who speaks Tamil;
- tool calls (lead, callback, handoff, order/booking), with no long silence and the lead saved only once;
- `end_call`;
- max-duration warning;
- transcript, call log, post-call summary;
- `voice_meta` cost and latency numbers.

Fix, tune thresholds, repeat.

### Phase 5: clean up

- Delete the ElevenLabs Agents and tools (6.5).
- Remove dead code and comments.
- Update `reports/GEMINI_ELEVENLABS_MIGRATION_LOCAL.md` with a pointer to this plan.
- Measure real cost per minute after a week of calls.

---

## 10. Risks

| Risk | What we do |
|---|---|
| **Google is busy ("high demand")** on the transcription model, as seen in the tests | One connection per turn, backup model with retries, then the Gemini Live fallback. Watch how often the backup is used. Billing may help; that isn't confirmed. |
| Free-tier backup limit: 300 requests a day | Turn on billing (1,500 a day on Tier 1) before real customers. |
| Sinhala and Tamil aren't on Google's official list, so quality could change without notice | Backup model; watch transcripts; the prompt asks the caller to repeat when unclear. |
| Tamil callers are misheard | `si-LK` + `ta-IN` together, switch to `ta-IN` for Tamil speakers; tested in Phase 4. |
| Luna makes mistakes in long conversations (Phase 0 only tested single replies) | Phase 4 test calls; `gpt-6.1-terra` is a settings change. |
| Silence while Luna uses a tool | Tool history, holding line, no second round for record-only tools (5.5). |
| Turn-taking feels different (ElevenLabs uses a trained turn model; ours is rule-based) | All thresholds tunable from Superadmin; tuned on recordings and test calls. |
| False barge-in from noise or echo | 300 ms minimum (same as global), level check while Hasini speaks, landline echo guard reused; sounds without words are ignored. |
| Prompt not cached → higher cost | Very small effect with Luna; cache hit % logged per call. |
| ElevenLabs TTS concurrency limit on the Creator plan | The Dialogue WebSocket allows 35 sessions at once on our plan; upgrade if more calls run at once. |
| OpenRouter, Google or ElevenLabs outage mid-call | Retry once, then the existing Gemini Live fallback continues the call. |

---

## 11. Safety rules (unchanged from the earlier work)

- **supabase3 only.** Never touch the two other Supabase instances, other schemas, or anything else on the server.
- **This is for local users only. Global accounts and the wacaller CRM stay unchanged:**
  - `eltts:` is produced only for `market = 'local'`;
  - global calls keep Gemini Live and Google's built-in speech detection;
  - `gemini_live.go` and the global compile output are not edited (checked with an offline compile diff and a global test call after each deploy).
- **Keys:** `ELEVENLABS_API_KEY`, `OPENROUTER_API_KEY` and the Gemini key stay in the server env files only; never in Git, logs, reports or the frontend.
- **Engine restarts** only when no call is active.
- **Git:** I commit and push the engine repo as part of the deploy. **You commit and push `calling-agent-global`.**

---

## 12. Rollback

| Part | How |
|---|---|
| Engine | Restore `/opt/buildstart-calling-agent/buildstart-calling-server.before-eltts` and restart (or redeploy commit `1620179`). |
| Functions | Restore `/opt/supabase-project3/backups/functions-before-eltts.tgz`. |
| Settings | Restore `platform_settings.elevenlabs` (copy saved before the migration). |
| ElevenLabs Agents | Set `pending_compile` so the old compile code recreates them. |
| Frontend | Revert the commit. |
| Emergency, per agent | Superadmin → Agents → "Gemini" (Gemini Live voice). |

---

## 13. Decisions

**Already made**

| Decision | Choice |
|---|---|
| Listening | `gemini-transcribe-live-1`, called directly at Google; never ElevenLabs |
| Thinking | `openai/gpt-6-luna` through OpenRouter, reasoning off (replaces `gemini-4-hydrogen`) |
| Voice | Hasini (`OOT6r1he50Xkl4nLse5K`), `eleven_v4_turbo`, speed 1.1×, pronunciation words kept, emotion off |
| Scope | **Local users only**, all local agents; ElevenLabs Agent path replaced, not kept. **Global unchanged.** |
| Speech detection | Our own detector in the Go engine, with the 300 ms interruption rule from global calls |
| Rollback | Git history plus server backups |

**Defaults chosen in this plan** (change any before we start)
- Transcription backup `gemini-transcribe-1` after 250 ms; languages `si-LK` + `ta-IN`.
- Turn-taking values: end 600 ms, fast start 300 ms, barge-in 300 ms, minimum speech 200 ms, silence prompt 7 s.
- On a Luna, Google or ElevenLabs failure mid-call, continue on Gemini Live (Zephyr) rather than end the call.
- Delete the ElevenLabs Agents and tools after Phase 4 passes.

---

## 14. To investigate after the first build (not part of this build)

These came out of the LiveKit and Pipecat research (2026-12-13). We look at them again once our own version is working.

**Conclusion of that research:** we keep our own Go engine and don't adopt the LiveKit Agents framework.
- It is Python/Node only.
- Its WhatsApp connector needs the official Business Cloud API, on LiveKit Cloud only.
- Its turn and interruption models don't support Sinhala, and are cloud-only or licensed for use inside LiveKit Agents only.
- Its ElevenLabs plugin doesn't list `eleven_v4_turbo` or pronunciation dictionaries.

**Ideas and open-source pieces to look at later**

| Item | What it is | Why it might help |
|---|---|---|
| `govad` | Silero VAD v5 in pure Go (no cgo), MIT licence | A stronger speech detector than loudness alone |
| Resume after a false interruption (LiveKit idea) | If Hasini stops for a noise and the caller says nothing within ~2 s, she continues where she stopped | Audio is already generated, so it costs no extra credits |
| Exact cut-off from character timing (LiveKit idea) | ElevenLabs streaming returns per-character timing | History keeps exactly the words Hasini said, instead of an estimate |
| Pipecat Smart Turn v3.2 | Audio-based end-of-turn model, BSD licence, 8 MB | Smarter "caller finished" decision. Sinhala isn't in its 23 languages, so it would need testing first. |

---

## 15. What was done (build record)

### Phase 1: engine — built and deployed (2026-12-13)

- Engine commit `3fde001` on `development`, running since 2026-12-13 10:37 UTC. Previous binary: `buildstart-calling-server.before-eltts`.
- New files as in 5.2; `elevenlabs_agent.go` is removed. `gemini_live.go` is unchanged.
- WhatsApp and landline calls use the new agent only for `eltts:` configs. If `ELEVENLABS_API_KEY` or `OPENROUTER_API_KEY` is missing, the call uses the Gemini fallback voice.
- Tests with fake Google, OpenRouter and ElevenLabs servers; the agent package passes with the race detector.

**Changes to the plan, found in rehearsals with the real services** (recorded caller voices, run on the server, no phone calls):

| Problem | Solution |
|---|---|
| Luna almost never spoke in the same message as a tool call, so callers heard "හරි, පොඩ්ඩක් ඉන්න" and waited | Every tool now has a first field `say` with the words for the caller. The engine speaks it as soon as it arrives, and removes it before the tool runs. The holding line is only a backup. |
| Some answers started 2.3 s late | After 1.3 s without a first word, the same question is sent again and the faster answer is used. |
| A noise during her reply could stop her | The reply is paused first. If the sound had no words, she continues where she stopped. |
| Luna sometimes said goodbye without hanging up | New rule text (6.2); every rehearsed goodbye since then ended the call. |
| A wrong-script letter once appeared in a Sinhala word | Letters from scripts other than Sinhala, Tamil and Latin are removed. |

**Rehearsal with the live Sales config** (3 calls at once): usual reply delay 1.4–1.9 s; one reply took 3.0 s because the backup had to do the listening. Interruption, Tamil, lead, callback, handoff and hang-up all worked. Cost $0.026–0.035 per call of 40–70 s; most of it is the voice.

### Phase 2: Supabase — deployed (2026-12-13, supabase3 only)

- Functions: `_shared/elevenlabs.ts` rewritten (no ElevenLabs Agents any more), `account`, `admin-api` (checks the new settings), `engine-webhook` (logs cost and reply times), comments in `compile-agent.ts` and `voice-preview`.
- Migration `20261214000036_local_voice_luna.sql`: new settings, template `elevenlabs.voice_output_rules`, old agent and tool ids cleared (dictionary kept), local agents recompiled.
- Also removed because they no longer do anything: temperature, and the emotion switch with its tags. The old `elevenlabs.expressive_rules` template stays until Phase 5.
- Backups in `/opt/supabase-project3/backups/`: `functions-before-eltts.tgz`, `elevenlabs-before-eltts.json` (settings, agent ids, tool ids).
- **Checked:** Sales and Inquiry have an `eltts:` config in the engine and no errors. The local Order agent has no WhatsApp or landline connected, so it gets its config when it is connected. **The engine configs of all global agents are identical before and after** (fingerprints compared).
- Not deployed: `_shared/spoken-style.ts`. The repo has a newer Sinhala example than the server. It is shared with global agents, so it was left as it is.

### Phase 3: frontend — done (2026-12-13, commit `f9bff44`, pushed by you)

- Superadmin → Settings: card "Local voice: Hasini (ElevenLabs) + GPT-6 Luna" with the fields of section 7, plus backup thinking model and interruption loudness. Tier, temperature and emotion are gone.
- Superadmin → Agents: the choice is "Hasini (ElevenLabs)" or Gemini; the emotion checkbox is gone.
- Typecheck, lint (no errors), tests and build pass.

### Phase 4: test calls — accepted by you (2026-12-13)

- `OPENROUTER_API_KEY` added to the engine's env file and the engine restarted (2026-12-13 11:13 UTC). Backup of the env file: `.env.bak-before-openrouter`.
- Calls Starter price corrected in the uploaded Sales playbook: offer Rs 6,999, normal Rs 7,999. Backup: `/opt/supabase-project3/backups/sales-playbook-before-price-fix.json`.

| Call | Result |
|---|---|
| 1. Outgoing WhatsApp, 11:23 UTC, 137 s, 10 caller turns | Worked to the end on the new chain, no fallback. Reply delay: typical 1.72 s, slowest 10% 2.07 s. Lead saved once. One unclear number, and she asked again. Cost $0.059 (voice 0.052, listening 0.004, thinking 0.003), about $0.026 a minute. Not tried in this call: interruption, long silence, Tamil, callback. |
| 2. Callback, 13:43 UTC, 55 s, 4 caller turns | Reply delay 1.53 s / 1.68 s. **Ended too early:** an answer was misheard and she said goodbye (fixed, see below). Cost $0.014. |
| 3. Callback, 13:57 UTC, 79 s, 4 caller turns | Reply delay 1.58 s / 1.91 s. One interruption, handled. Lead saved correctly. Cost $0.026. |

You tested a call and accepted the result.

**Fixed after call 1** (engine commit `7c5bb22`): she said goodbye but did not use `end_call`. The engine now ends the call when she has said goodbye and the caller stays silent for 4 seconds.

**Fixed after call 2** (engine commit `a31e7d3`, running since 14:14 UTC): she asked "messages only, or calls too?", heard "දැන්ම එනවා" (probably "දෙකම එනවා") and hung up on an interested caller.
- Repeated with the live prompt, Luna did this in about 7% of tries (24 of 340, over three unclear answers). Stronger prompt wording made it worse, so the prompt was not changed.
- Now the engine checks it: if she just asked a question and only a few words without any sign of a goodbye were heard, `end_call` is not accepted and Luna is asked once more with a hint. With the hint, Luna asked again in 180 of 180 tries.
- It doesn't apply after "anything else?", or once a callback, order or handoff was arranged.
- Not yet heard on a real call. Previous binary: `buildstart-calling-server.before-misheard-guard`.

**Not tested on a real call:** landline, Tamil, long silence, asking for a callback or a person, and the maximum-duration warning. Tamil, callback, handoff and hang-up worked in the rehearsals; the others are covered by engine tests only.

### Phase 5: clean-up — done (2026-12-13)

- Both ElevenLabs Agents and the 8 client tools are deleted. Full copy: `/opt/supabase-project3/backups/elevenlabs-agents-and-tools-export.json`. Hasini and the pronunciation dictionary are still there.
- Migration `20261214000037_local_voice_cleanup.sql` (applied): the unused template `elevenlabs.expressive_rules` is gone. Migrations 35–37 are now also in the migration list of supabase3.
- The temporary test folder on the server is deleted.
- Kept on purpose: the engine still understands the old `elevenlabs:` voice setting, only to use the Gemini fallback voice.
- Left: measure the cost again after a week of calls.

### Cost, measured on the 3 real calls (4 min 31 s in total)

| Part | 3 calls | Per minute | Share |
|---|---|---|---|
| Hasini's voice (2,178 characters) | $0.0871 | $0.0193 | 84% |
| Listening (Gemini) | $0.0070 | $0.0016 | 7% |
| Thinking (GPT-6 Luna) | $0.0044 | $0.0010 | 4% |
| Summary after the call | $0.0053 | $0.0012 | 5% |
| **Total** | **$0.1038** | **$0.0230 (≈ Rs 6.9)** | |
| Greetings to 3 incoming calls that never connected | $0.0194 | $0.0043 | |
| **Total with those** | **$0.1233** | **$0.0273 (≈ Rs 8.2)** | |

- Before (ElevenLabs Agents): $0.095 a minute (≈ Rs 28.5). Now **about 75% less**. The plan expected $0.033.
- Single calls: $0.015 to $0.026 a minute. Cost follows how much she says: 482 characters a minute here, 614 in the earlier calls.
- Checked against the accounts: OpenRouter's counter matches exactly ($0.0061 including the missed calls). ElevenLabs' usage report shows 592 credits for these hours, our estimate is 577.
- Not included: landline call charges, WhatsApp messages, server, and fees on buying OpenRouter credit. Listening and the summary use list prices; the Gemini key is still on the free tier. Rs 300 per dollar.
- $22 of ElevenLabs credit (121,000) is enough for about 1,100 call minutes a month at this rate.
- Three calls are a small sample. **Plan with $0.03 a minute (Rs 9).**

### Open points

1. ~~Calls Starter price~~: corrected, see Phase 4.
2. **Gemini billing** has to be on before real customers.
3. **Older problem, also on global calls, not changed:** an outgoing WhatsApp call that nobody answers has no ring time limit in the engine. On 2026-12-13 three tries of one callback stayed open for up to 55 minutes, until the engine restart closed them. That callback is now marked as failed after 4 tries.
4. Short answers such as "හරි හරි" during her reply count as an interruption. Left as it is.
5. **Incoming WhatsApp calls don't connect** (older problem, not caused by this work; shared code, so not changed). Since 2026-12-11 none of the 61 incoming WhatsApp calls to the Sales agent was answered; customers only get the automatic call back. WhatsApp doesn't confirm our "answer" message. The last one that worked was on 2026-11-30.
6. The greeting says "Good morning Sir" at any time of day and to every caller. It is the text entered in the agent's setup.

## 16. Sounding natural again (14 December 2026)

Callers said Hasini sounded robotic, with weaker Sinhala, and stopped in the middle of sentences. The voice itself was the same as before; what she said and how she reacted to small sounds had changed. Models, voice and voice settings were **not** changed.

| Problem | Fix | Where |
|---|---|---|
| Any "ඔව්" or stray word ended her sentence | She pauses about 0.8 s and goes on from the start of the phrase. A short "yes" to her closing yes-or-no question still counts as the answer | engine `93928e6`, `caller_words.go` |
| Slow speakers were cut into several turns | Up to 0.4 s more time after an unfinished sentence | engine, `turn_detector.go` |
| A price that was cut off was lost | The model is told what the caller didn't hear, for that one answer | engine, `cascade_history.go` |
| "Sir" had disappeared | If the opening line says Sir or Ma'am, the engine reminds the model for the whole call; it switches when the caller asks | engine, `addressNote` |
| Survey-like replies, odd Sinhala | `elevenlabs.voice_output_rules` version 2 | migration `20261214000038` |
| ";" and "—", "messagesවලට" | Replaced or separated before the voice gets the text | engine, `speech_text.go` |

Blind test on 56 real call moments (AI judge): grammar 9.18 → 9.62, natural 7.64 → 8.25, errors per reply 1.09 → 0.73.

New in `voice_meta`: `listening` (how often she went on after a small "yes"). Note: recordings also contain the rest of a line the caller never heard after an interruption, so cut-offs can't be judged from them.

**Going back:** engine binary `buildstart-calling-server.before-speaking-style`; prompt: make version 1 of the template active again and mark the local agents for recompiling (see the migration).

### Follow-up, same day: shorter pauses, "නේද", and no wrong hang-ups

| Problem | Fix | Where |
|---|---|---|
| She sounded tired: an audible breath of 0.3 s in pauses of about 0.6 s | Pauses are shortened to about 0.35 s and the breath is softened. Words are untouched, no added delay | engine `582c933`, `pauses.go` |
| She repeated what the caller said as a flat statement | She ends it with "නේද" / "නේද Sir" and goes straight on | `elevenlabs.voice_output_rules` version 3, migration `20261214000039` |
| Replies that also saved notes started about 0.5 s later | The spoken field of the tools is now called `aloud`. The model fills in fields alphabetically, so with "say" the notes came first. Don't use `_say`: the model then ended calls by mistake three times as often | engine, `openrouter_stream.go` |
| She could end the call after a misheard answer of more than 5 words (older problem, about 2% of replies) | The guard now covers answers of any length, and she never hangs up while asking something. In the tests it stops 28 of 33 wrong hang-ups and no real goodbye | engine, `looksMisheard` |

Blind test on 400 replies: grammar, naturalness and fit are the same as before within the margin of error.
To change the pauses: `tameKeep` and `tameMost` in `pauses.go`. **Going back:** engine binary `buildstart-calling-server.before-shorter-pauses` and template version 2 together.

### Second follow-up, same day: no more breaks in the middle of sentences

The breaks were not the voice. Any sound of 0.3 s over her voice stopped her for 1.3 to 1.9 s; in the three latest calls all 5 stops were noise.

| Before | Now (engine `ea75266`, `cascade_agent.go`, `voiced.go`) |
|---|---|
| She stopped at any sound | She goes on at 55% volume while the sound is checked |
| | She stops when words are recognised, after 0.5 s of human voice (pitch), or after 1.2 s of any other sound |
| "ඔව්" paused her | She usually talks on. A long "ඔව්" can still pause her; a "yes" to her closing question is still the answer |
| She went on from any 80 ms gap | She goes on from the last real pause (comma or full stop), at most 4 s back |

On sounds from recorded calls (voice and length rules only): noise stops her in 1 of 22 cases (at 0.3 s of sound: 22 of 22); real sentences stop her in 59 of 62 cases, after 0.62 s (median). The rest are stopped by the recognised words.

New in `voice_meta`: `kept_talking`. To tune: `cascadeVoiceStops`, `cascadeSoundStops`, `DuckLevel`. **Going back:** engine binary `buildstart-calling-server.before-soft-interrupt`.
