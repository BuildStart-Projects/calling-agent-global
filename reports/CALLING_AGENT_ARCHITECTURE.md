# BuildStart Calling Agent — How the AI Layer Works Today

> Snapshot of the live system on **11 Dec 2026**, written as the starting point for a brainstorm.
> Scope: the **AI layer only** — how the agent's "brain" is built, how it listens, thinks, speaks and acts
> during a call, and what happens after. The WhatsApp / landline transport is shown only where audio
> enters and leaves the AI.

---

## 1. The idea in one paragraph

We use **one speech-to-speech model** for the whole conversation: **Gemini 4 Live** (`models/gemini-4-live`).
There is **no separate** speech-to-text, LLM and text-to-speech chain. The caller's raw audio streams into
Gemini; Gemini decides when the caller has finished, thinks (at the lowest thinking level), and streams
back spoken audio in the chosen voice. Everything the agent *knows* is placed into a **system prompt that
is compiled ahead of time** in Supabase. Everything the agent *does* (bookings, orders, leads, handoffs)
happens through **tools** that the Go engine forwards to a Supabase edge function. After the call, a
**separate text model** (Gemini 3 Flash) reads the transcript and writes the summary and outcome.

```text
  BEFORE ANY CALL  (Supabase)
  ┌──────────────────────────────┐     ┌───────────────────────┐     ┌────────────────────────┐
  │ Owner setup                  │     │ Prompt compiler       │     │ Compiled prompt        │
  │ business info, catalog, FAQs │ ──> │ templates + knowledge │ ──> │ + greeting lines       │
  │ language, voice, persona     │     │ + spoken style        │     │ + tool list + limits   │
  └──────────────────────────────┘     └───────────────────────┘     └───────────┬────────────┘
                                                                                 │ pushed to the engine; given to
  DURING THE CALL  (Go engine)                                                   │ Gemini as its system prompt
                                                                                 ▼ at the start of every call
  ┌──────────┐   audio   ┌───────────────────────────┐  audio in/out  ┌────────────────────────┐
  │  Caller  │ <───────> │ GeminiLiveAgent           │ <────────────> │ Gemini 4 Live          │
  └──────────┘           │ (one per call)            │   WebSocket    │ hear · think · speak   │
                         └─────────────┬─────────────┘                └────────────────────────┘
                                       │
                                       ├── tool calls ──> engine-tools (edge fn) <──> Supabase DB
                                       │
                                       │ call.ended (transcript + tool log)
  AFTER THE CALL  (Supabase)           ▼
                         ┌───────────────────────────┐        ┌────────────────────────┐
                         │ engine-webhook            │ ─────> │ Gemini 3 Flash         │
                         │ save call, charge minutes │        │ summary + outcome      │
                         └─────────────┬─────────────┘        └───────────┬────────────┘
                                       │                                  │
                                       └────────> Supabase DB <───────────┘
```

| Layer | What it is | Where it lives |
|---|---|---|
| Brain (prompt) | Compiled system prompt, greeting lines, tool list | `supabase/functions/_shared/compiler.ts`, `prompt_templates` table, `spoken-style.ts` |
| Voice brain (real-time) | Gemini 4 Live session per call | Engine: `internal/agent/gemini_live.go` |
| Call glue | Builds per-call prompt, wires audio/tools/timers | Engine: `cmd/server/session.go` (WhatsApp), `cmd/server/landline_call.go` (landline) |
| Hands (tools) | Business actions with server-side rules | `engine-tools` → `_shared/runtime-tools.ts`, `_shared/commerce-tools.ts` |
| Memory after call | Transcript, outcome, summary, billing | `engine-webhook` → `summarize.call` template |

---

## 2. Phase 0 — Building the brain (before any call)

Nothing is "thought up" at call time except the conversation itself. The prompt is assembled from
versioned templates plus the owner's data, then pushed to the engine.

```text
  INPUTS
  calling.base v4 ............ rules, style, scope, how to use tools ────────┐
  calling.type.* ............. objective + step-by-step flow (booking /      │
                               order / inquiry) ─────────────────────────────┤
  Owner knowledge ............ info, hours, catalog, FAQs, policies, payment ┤
  Spoken-style block ......... per language, 36 languages ───────────────────┤
  Channel config ............. language, persona, custom instructions ───────┤
  Greeting + fixed lines ..... written once by Gemini 3 Flash                │
                               (generate.greeting v2, only when missing) ────┤
                                                                             ▼
                                                         compileCalling  (Mustache render)
                                                                             │
                                                                             ▼
                                                    channel_configs.compiled_prompt  (Supabase)
                                                                             │
                                                                             ▼
                                                                   engineConfig payload
                                                                             │
                                                                             │ PUT /api/agent-configs/{agent}
                                                                             ▼
                                                   Engine DB  (whatsapp_infra.agent_configs)
```

**When does a compile happen?**
- Owner saves setup / publishes → `agent-compile` (single agent).
- A `calling.*` or `messaging.*` template is activated → every agent is marked `pending_compile`.
- Cron `bs-compile-sweep` runs **every 5 minutes** and compiles up to 25 pending agents.
- Credits run out / come back (`credit-pause`) → recompile so the engine stops/starts answering.
- WhatsApp connect (`wa-connect`) → compile + push.

**What the engine receives (`engineConfig`)**

| Field | Meaning |
|---|---|
| `business_prompt` | The compiled calling prompt (typically **6,000–16,000 characters**) |
| `greeting_message` | First sentence on inbound calls (spoken word for word) |
| `callback_greeting` | First sentence on auto-callbacks |
| `fallback_message` | WhatsApp text after a missed call |
| `voice_model` | One of the 30 Gemini prebuilt voices (default **Aoede**) |
| `voice_enabled`, `auto_callback` | Off when paused, not live, or out of minutes |
| `max_call_seconds` | Plan limit (default 900 s); local packages capped to remaining minutes |
| `timezone` | Used for the live date/time block |
| `tools` | Tool declarations for this agent type (see §5) |

**Anatomy of the compiled prompt (top → bottom)**

```text
[LIVE CALL CONTEXT]        ← added by the engine at call time (date/time, direction, phone, campaign context)
You are the voice assistant for <business>…   + type objective (booking / order / inquiry)
TRUTHFULNESS               ← only use business info + tool results; never invent
SCOPE                      ← off-topic reply (said in natural words)
HOW YOU SOUND              ← persona, language, short turns, one question at a time
SPEAK LIKE A REAL PERSON   ← spoken-language rules + 5 "written ✗ / spoken ✓" examples for the agent's language
BUSINESS INFORMATION       ← info, hours, catalog, FAQs, policies (budget ~24,000 chars; trims descriptions,
                              then keeps only the top 20 FAQs)
YOUR GOAL ON INBOUND CALLS ← step-by-step flow for the agent type
TOOLS                      ← when to use tools; filler only before slow tools
TALKING TO A PERSON        ← handoff rules
CONFIRMING AND ENDING      ← read back, wait for yes, end_call
BOUNDARIES                 ← AI disclosure, emergencies, do-not-contact, prompt protection
EXTRA INSTRUCTIONS FROM THE OWNER
OUTBOUND CALLS             ← follow [CALL PURPOSE] when present
```

---

## 3. Phase 1 — Call start: the greeting is ready before the phone is picked up

The engine opens the Gemini session **while the phone is still ringing** and asks Gemini to say the
greeting immediately. The audio is buffered and played the instant the call connects, so the caller
hears the agent at "T = 0" instead of waiting for the model.

```text
  TIME     CALLER               GO ENGINE                                       GEMINI 4 LIVE
  ───────  ───────────────────  ──────────────────────────────────────────────  ─────────────────────
  0.00 s   phone rings  ──────> call offer received
                                load agent config (prompt, greeting, voice,
                                tools, limits)
                                per-call prompt = [LIVE CALL CONTEXT]
                                                  + compiled prompt
                                pick the greeting:
                                  inbound        -> greeting_message
                                  auto-callback  -> callback_greeting
                                  campaign /     -> its opening line
                                  confirmation
                                open WebSocket + send setup frame ────────────> session starts
  0.45 s                        <──────────────────────────────────────────────  setupComplete
                                "Say strictly ONLY the following message:
                                 '<greeting>'" ────────────────────────────────> speaks the greeting
                                <──────────────────────────────────────────────  greeting audio (24 kHz)
                                resample + master -> keep in a buffer
                                (nothing is played yet)
  ~1.3 s   call connects <───── auto-answer
           hears greeting <──── play the buffered greeting (+150 ms)
           ...                  live audio streaming starts (section 4)
```

**Measured on a real call today (07:45 UTC):** offer 28.081 s → Gemini session ready 28.532 s →
call connected and greeting playing at 29.345 s (greeting length 1.26 s).

**The setup frame sent to Gemini (per call)**

| Setting | Value today | Effect |
|---|---|---|
| `model` | `models/gemini-4-live` (env `GEMINI_LIVE_MODEL`, global for the engine) | The voice brain |
| `responseModalities` | `AUDIO` | Gemini speaks; no text replies |
| `thinkingConfig` | `thinkingLevel: MINIMAL` | Fastest, cheapest reasoning |
| `speechConfig.voiceName` | Agent's voice (default Aoede) | Voice timbre |
| `systemInstruction` | The per-call prompt | Everything the agent knows |
| `inputAudioTranscription` / `outputAudioTranscription` | on | Text of both sides for transcripts |
| `realtimeInputConfig.automaticActivityDetection` | `prefixPaddingMs: 300` | Gemini's own voice-activity detection; caller must speak ~300 ms before it counts as barge-in |
| `tools.functionDeclarations` | Agent's tools, each `behavior: BLOCKING` | Model waits for tool results before continuing |
| `sessionResumption` | handle (on reconnect) | Survives Gemini's periodic `goAway` |
| Language code | **not sent** | Language comes only from the prompt |

---

## 4. Phase 2 — The conversation loop (listen → decide → speak)

```text
  CALLER  ──>  GEMINI
  WhatsApp audio (decoded, 16 kHz PCM) ──────────────────┐
  Landline G.711 (8 kHz) ──> upsample 8 -> 16 kHz ───────┤
                                                         ▼
                                              FeedCallerAudio queue
                                                         │   (+ 40 ms silence frames when the line is quiet)
                                                         ▼
                                  realtimeInput.audio  (PCM 16 kHz, base64)
                                                         │
                                                         ▼
                                              ┌─────────────────────┐
                                              │   GEMINI 4 LIVE     │
                                              │ VAD -> think ->     │
                                              │ speak               │
                                              └──────────┬──────────┘
  GEMINI  ──>  CALLER                                    │
                                                         ▼
                                     audio chunks  (PCM 24 kHz, streamed)
                                                         │
                                                         ▼
                                              resample 24 -> 16 kHz
                                                         │
                                                         ▼
                              voice mastering: +2.5 dB @ 200 Hz, -3 dB @ 6.5 kHz,
                                               soft compressor
                                                         │
                                ┌────────────────────────┴────────────────────────┐
                                ▼                                                 ▼
                         WhatsApp encoder                   downsample 16 -> 8 kHz -> landline G.711

  Side channel: input + output transcription ──> transcript fragments (live dashboard + call record)
```

Step by step, every turn:

1. **Caller speaks.** Audio frames go straight to Gemini as they arrive (no buffering, no local STT).
   When the line is quiet the engine keeps sending 40 ms silence frames so Gemini's clock keeps moving.
2. **Gemini detects end of speech** with its own server-side voice-activity detection. We do not run
   our own turn detector; only the barge-in padding (300 ms) is configured.
3. **Gemini thinks** (MINIMAL level) using the system prompt + the conversation so far.
4. **Gemini speaks**: 24 kHz audio chunks stream back while it is still generating.
   The engine resamples to 16 kHz, applies the mastering chain and sends it to the call.
5. **Transcripts** of both sides arrive as small text fragments and are stored/streamed.
6. **Barge-in:** if the caller talks over the agent, Gemini sends `interrupted`. The engine
   immediately flushes the audio queued for the caller, discards the rest of that turn and resets the
   resampler/DSP, so the agent stops mid-sentence and listens.

```text
                      call connected
                            │
                            ▼
                     ┌─────────────┐
                     │  GREETING   │
                     └──────┬──────┘
                            │ greeting finished
                            ▼
                     ┌─────────────┐
           ┌───────> │  LISTENING  │
           │         └──────┬──────┘
           │                │ Gemini VAD: caller stopped talking
           │                ▼
           │         ┌─────────────┐   model calls a tool   ┌───────────────┐
           │         │  THINKING   │ ─────────────────────> │  TOOL CALL    │
           │         │             │ <───────────────────── │  (silent)     │
           │         └──────┬──────┘    result returned     └───────────────┘
           │                │ first audio chunk
           │                ▼
           │         ┌─────────────┐
           └──────── │  SPEAKING   │   back to LISTENING on turnComplete, or when the caller
     turn done /     └──────┬──────┘   barges in (queued audio is flushed immediately)
     barge-in               │
                            │ end_call after goodbye, or max duration reached
                            ▼
                     ┌─────────────┐
                     │    ENDED    │   (30 s before max duration the engine sends a
                     └─────────────┘    "wrap up and say goodbye" system cue)
```

---

## 5. Phase 3 — Tools: how the agent *does* things

The model can only act through tools. Business rules (availability, prices, totals, scoping to this
agent) are enforced **server-side**, never by the model.

```text
  GEMINI 4 LIVE              GO ENGINE                           engine-tools (edge fn)       SUPABASE DB
  ─────────────────────────  ──────────────────────────────────  ───────────────────────────  ──────────────
  toolCall {name, args} ───> receive the call
  (BLOCKING: waits silently;     │
   may say "one second"          ├─ end_call: wait until Gemini stops
   first, only before slow       │  speaking (max 2.5 s), then hang up
   tools)                        │
                                 └─ any other tool:
                                    POST tool.invoke (HMAC-signed,
                                    8 s timeout) ──────────────────> verify signature
                                                                     find / create contact ──────> contacts
                                                                     runRuntimeTool ─────────────> bookings, orders,
                                                                     (business rules)              leads, handoffs ...
                                    result <──────────────────────── {result} or {error}
  continues the turn <────── toolResponse {id, result}
                             record the invocation (name, args,
                             result, duration) for the call log
```

**Tools available on calls**

| Tool | Agents | What it does |
|---|---|---|
| `search_knowledge` | all | Keyword search (SQL `ILIKE`) over this agent's catalog and FAQs, max 5 + 5 results |
| `capture_lead` | all | Saves a lead / request for the team |
| `handoff_to_human` | all | Notifies the owner/team to call the customer |
| `mark_do_not_contact` | all | Opt-out |
| `schedule_callback` | all | Books a callback time |
| `record_campaign_outcome` | all (used on campaign calls) | Records campaign result once |
| `record_confirmation` | all (used on confirmation calls) | Confirms / cancels / reschedules |
| `end_call` | all | Handled **inside the engine** (no network hop) |
| `check_availability`, `create_booking`, `find_my_bookings`, `cancel_booking`, `reschedule_booking` | booking | Real slots from booking rules |
| `quote_order`, `create_order` | order | Totals always computed server-side |

---

## 6. Phase 4 — Guardrails while the call runs

| Guardrail | How it works |
|---|---|
| Max duration | Timer from `max_call_seconds`; at **T − 30 s** the engine injects a system cue ("wrap up and say goodbye"), at T it hangs up |
| Out of minutes (local packages) | Engine config turns calling off; call length capped to remaining minutes |
| Gemini session rotation | Gemini sends `goAway` periodically; engine reconnects with the **session-resumption handle**, so context is kept. Pending tool results wait up to 3 s for the new session |
| Tool timeout | 8 s per tool; on timeout the model gets `{error: "timeout"}` and apologises (prompt rule) |
| Tool cancellation | If Gemini cancels a tool call (e.g. caller interrupted), the in-flight request is cancelled |
| Truthfulness / scope | Prompt rules + server-side tools (model never computes prices or invents slots) |

---

## 7. Phase 5 — After the call

```text
  GO ENGINE                          engine-webhook (edge fn)                      GEMINI 3 FLASH
  ─────────────────────────────────  ────────────────────────────────────────────  ──────────────────────
  call.ended ──────────────────────> upsert the calls row: transcript, tool log,
  {direction, duration,              first outcome from tools
   transcripts[], tools[],           (callback / handoff / lead / answered)
   client_ref}                       charge call minutes
                                     notify the owner
                                     background: summarize.call ─────────────────> reads transcript
                                                                                   (max 20k chars)
                                     <──────────────────────────────────────────── summary, flags,
                                                                                   outcome, handoff?,
                                                                                   lead?
                                     update the call; create a handoff / lead
                                     if the model missed the tool
  recording.ready ─────────────────> attach the recording to the call
```

Other call events: `call.missed` (rang, not answered → may trigger the instant AI callback) and
`call.ended` with `unanswered` for outbound calls nobody picked up.

---

## 8. Models and what they cost

| Job | Model | When | Cost basis |
|---|---|---|---|
| The live conversation | **Gemini 4 Live** (`models/gemini-4-live`) | Every second of every call | $0.005 / min audio in + $0.018 / min audio out |
| Thinking during the call | same model, `thinkingLevel: MINIMAL` | Every turn | Minimal (fastest level) |
| Greeting + fixed lines | Gemini 3 Flash (`MODELS.writer`) | Once per agent (or language change) | Text tokens, charged to orchestrator credits |
| Call summary + outcome | Gemini 3 Flash (`MODELS.summarizer`) | Once per answered call | Text tokens (`call_analysis_tokens`) |
| Confirmation opening line, preview translation | Gemini 2.5 Flash-Lite (`MODELS.light`) | Per confirmation call / preview | Tiny |
| Voice previews in setup | Gemini 4 Live (`platform_settings.models.live_preview`) | When the owner taps play (cached) | Audio minutes |

---

## 9. Where the code lives

| Concern | File |
|---|---|
| Gemini Live client (setup, audio in/out, barge-in, tools, resumption) | `buildstart-calling-agent/internal/agent/gemini_live.go` |
| Per-call wiring (WhatsApp): prompt, greeting choice, tool handler, timers | `buildstart-calling-agent/cmd/server/session.go` |
| Per-call wiring (landline) | `buildstart-calling-agent/cmd/server/landline_call.go` |
| Tool forwarding (HMAC, 8 s) | `buildstart-calling-agent/cmd/server/webhook_dispatch.go` |
| Audio resampling / mastering | `buildstart-calling-agent/internal/voip/media/pcm.go`, `dsp.go`; landline `internal/landline/audio/audio.go` |
| Prompt compiler + engine payload | `calling-agent-global/supabase/functions/_shared/compiler.ts`, `compile-agent.ts` |
| Spoken-language style (36 languages) | `calling-agent-global/supabase/functions/_shared/spoken-style.ts` |
| Prompt templates (versioned) | DB `public.prompt_templates` (`calling.base`, `calling.type.*`, `calling.outbound`, `generate.greeting`, `summarize.call`) |
| Tools | `_shared/runtime-tools.ts`, `_shared/commerce-tools.ts`, `engine-tools/index.ts` |
| Post-call processing | `engine-webhook/index.ts` |

---

## 10. Facts worth knowing for the brainstorm

These are observations about the current design, not proposals.

1. **One model does hearing, thinking and speaking.** We can't swap in a better Sinhala speech
   recogniser or a different TTS voice independently; quality per language is whatever Gemini Live gives.
   Voice choice is limited to the 30 prebuilt Gemini voices.
2. **All knowledge is in the prompt.** Up to ~24,000 characters of business info go in on every call.
   `search_knowledge` is a plain keyword match, not semantic search, so large catalogs/FAQ sets rely on
   the prompt budget (descriptions are trimmed first, then FAQs beyond 20 are dropped).
3. **Turn-taking is entirely Gemini's.** We configure only the barge-in padding (300 ms). End-of-speech
   timing, backchannels and interruptions are decided by Gemini's server-side VAD.
4. **We don't measure true response latency.** The logged "voice response latency" (median 19 ms today)
   is measured from the last audio frame received, and WhatsApp sends frames continuously, so it is not
   "caller stopped talking → agent started talking". That number is currently unknown.
5. **No memory across calls.** Each call starts fresh: the prompt has the caller's phone number but no
   previous calls, orders or bookings (the agent can only find bookings via `find_my_bookings`).
6. **Tools block speech.** On Gemini 4 Live tools are BLOCKING, so the caller hears silence while a
   tool runs (typically 1–2 s, up to the 8 s timeout).
7. **Openings are scripted.** The greeting / callback / campaign / confirmation opening is said word for
   word, pre-synthesised during ringing.
8. **Audio path detail.** The 24→16 kHz resampler on the WhatsApp path has no anti-alias filter
   (measured: tones above 8 kHz fold back at ~60 % level into 5–7 kHz), followed by an EQ + compressor.
   The landline path uses a proper filtered resampler.
9. **One engine, one model setting.** `GEMINI_LIVE_MODEL` is an engine-wide environment variable; every
   agent (and the local platform) uses the same live model. The language is set only through the prompt
   (no `languageCode` in setup).
10. **Thinking is at the minimum.** Good for speed and cost; complex multi-step reasoning on a call
    relies on the prompt's step-by-step flow and server-side tools.

---



# Sales (Order) calling agent - Proposed architecture

> Proposal for the brainstorm. Nothing here is built yet.

## S1. Short answer

**Yes, it's possible, and most of it does not need a new engine.** The problem is not the voice model;
Gemini 4 Live can hold a consultative sales conversation. The agent behaves like an order-taker
because **we told it to be one** and because **we never give it the knowledge a salesperson needs**.

| What's needed | Prompt only? | Why |
|---|---|---|
| Behave like a salesperson (discover → diagnose → pitch → handle objections → close) | ✅ Yes | Pure behaviour; today's prompt says the opposite |
| Know *who* the customers are, their problems, which benefit answers which problem, common objections and answers, proof, the offer, the next step | ❌ No | Owners never write this. Setup collects facts (products, prices, FAQs), not a sales playbook. Needs a **setup / data change** |
| Remember a returning caller ("you asked about the course last week…") | ❌ No | Each call starts fresh today. Needs **caller context before the call** |
| Keep a tight grip on a long sales conversation (what we learned, which stage, which pitch was used) | ⚠️ Mostly | One model at minimal thinking can follow a stage plan well; a separate "sales coach" model is an option *later*, only if tests show it loses the thread |
| Follow up after the call ("people call just to get an idea") | ❌ No | Needs a **post-call follow-up** step (we already have the WhatsApp messaging agent to send it) |

**Recommendation:** do it in three steps. Step 1 (prompt + sales playbook) gives the biggest jump and
costs almost nothing per call. Step 2 adds memory and follow-up. Step 3 (a live "sales coach") only if
measurements show we need it.

## S2. Why the agent only replies today

These are in the current system, not guesses:

1. **The job description is "take orders".** `calling.type.order` says: *"Your main job is to take
   accurate orders… 1. Ask what they would like… 3. Delivery or pickup…"*. It assumes the caller has
   already decided to buy. There is no step for finding out *why* they called or what problem they have.
2. **The style rules forbid selling.** `calling.base` says *"never pushy, theatrical or salesy"*, and
   the spoken-style block says *"Answer only what was asked… offer more only if they want it"*. These
   are right for a receptionist and wrong for a salesperson.
3. **There is no sales knowledge to pitch with.** The prompt has products, prices and FAQs. It has no
   customer types, no pains, no "if they say X, the benefit that matters is Y", no objections and answers,
   no success stories. The model can only repeat facts, so it sounds like a brochure.
4. **No memory, no follow-up.** A caller who "just wanted an idea" hangs up and nothing happens next,
   apart from the summary in the dashboard.
5. **The agent types don't include sales.** At creation we offer Booking Agent ("Books appointments"),
   Inquiry Agent ("Answers questions and turns interest into leads") and Order Agent ("Takes complete,
   correctly priced orders"). None of them is a salesperson.

## S3. What a good sales call looks like (the target)

```text
   ┌──────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐   ┌──────────────┐   ┌──────────┐
   │ 1. OPEN  │──>│ 2. DISCOVER│──>│ 3. DIAGNOSE│──>│ 4. PITCH   │──>│ 5. OBJECTIONS│──>│ 6. CLOSE │
   │ warm,    │   │ why did    │   │ match them │   │ 1-2 points │   │ acknowledge, │   │ one clear│
   │ answer   │   │ you call?  │   │ to a       │   │ tied to    │   │ clarify,     │   │ next step│
   │ their    │   │ what's     │   │ customer   │   │ THEIR      │   │ answer,      │   │ (pay /   │
   │ first    │   │ your       │   │ type +     │   │ words      │   │ check        │   │ order /  │
   │ question │   │ situation? │   │ main pain  │   │            │   │              │   │ visit)   │
   └──────────┘   └────────────┘   └────────────┘   └────────────┘   └──────────────┘   └────┬─────┘
                        ▲                                                   │                │
                        └──────── not clear yet: ask one more question ─────┘                ▼
                                                                                   ┌──────────────────┐
                                                                                   │ 7. FOLLOW-UP     │
                                                                                   │ not ready? agree │
                                                                                   │ what we send on  │
                                                                                   │ WhatsApp + when  │
                                                                                   │ we call again    │
                                                                                   └──────────────────┘
```

Rules that make it feel human and not pushy:
- **Answer first, then ask.** Every reply = a short answer + one discovery question
  ("…it's 4,900 now. Are you thinking of this as a side income, or for an existing business?").
- **Pitch only what matches their situation**, using their own words, one benefit per turn.
- **Honest:** only offers, prices, deadlines and results that are in the business info. No fake urgency.
- **Respect a no:** at most two attempts on the same objection, then offer the follow-up and finish politely.

### Example: the same question, three different callers (eExpertz course)

| Caller says | Agent discovers | Customer type | What the agent pitches |
|---|---|---|---|
| "How much is the course?" | Works a 9-5, wants extra income | Side-income seeker | Learn at your own pace (video lessons), lifetime access, start small from home |
| "How much is the course?" | Already runs a small shop | Existing business owner | Buy stock cheaper directly from China, higher margins on what they already sell |
| "How much is the course?" | Lost money to an online scam before | Burned / sceptical | Real people who run Alibaba businesses teach it, support on WhatsApp, how the payment and login work |

Today all three get the same answer: the price.

## S4. Step 1: sales behaviour + sales playbook (no engine change)

```text
   SETUP (once per agent)                                         CALL TIME (unchanged engine)
   ┌───────────────────────────────┐
   │ Owner's business info,        │
   │ products, FAQs, website       │
   └───────────────┬───────────────┘
                   ▼
   ┌───────────────────────────────┐   draft    ┌──────────────────────────┐
   │ Playbook writer (Gemini 3     │ ─────────> │ Owner reviews / edits    │
   │ Flash, orchestrator)          │            │ "Sales playbook" tab     │
   └───────────────────────────────┘            └────────────┬─────────────┘
                                                             ▼
                                              ┌──────────────────────────────┐
                                              │ blueprint.sales_playbook     │
                                              └──────────────┬───────────────┘
                                                             ▼
   ┌───────────────────────────────┐          ┌──────────────────────────────┐      ┌───────────────┐
   │ calling.type.sales (new)      │ ───────> │ compileCalling               │ ───> │ Gemini 4 Live │
   │ + sales version of style rules│          │ adds SALES PLAYBOOK block    │      │ (same as now) │
   └───────────────────────────────┘          └──────────────────────────────┘      └───────────────┘
```

**1. Sales playbook (new data, AI-drafted, owner-approved).** Owners won't write this themselves, so we
generate it from what they already gave us, the same way the orchestrator builds the business profile today:

```text
SALES PLAYBOOK  (example shape)
Customer types:
  - Side-income seeker: has a job, wants extra money, worried about time
      Pains: low salary, no time, doesn't know where to start
      Pitch: self-paced videos, start small from home, lifetime access
  - Shop owner: already sells, wants better stock prices
      Pains: supplier prices too high, low margins
      Pitch: import directly, compare suppliers, bonus courses on marketing
Discovery questions (pick 1-2): "What made you look into this?" / "Do you sell anything now?"
Objections:
  - "Too expensive"  -> compare to what one good import order earns; today's offer price (if listed)
  - "Is it a scam?"  -> who teaches it, WhatsApp support, how access works after payment
  - "No time"        -> videos, watch any time, lifetime access
Proof: (only real ones the owner gives) number of students, results, testimonials
Next step (CTA): pay -> send receipt + name + email on WhatsApp -> login within an hour
Never: promise earnings, invent discounts or deadlines
```

**2. A new agent behaviour `calling.type.sales`** (offered for order and inquiry agents as a
"Sales mode" switch, so booking agents and plain order-takers are unaffected):
- objective: *"understand why they called and help them decide; take the order when they're ready"*;
- the 7-stage flow above, with "answer first, then one question";
- sales variants of two rules: *"persuasive but honest, never pushy"* instead of *"never salesy"*, and
  *"answer, then connect it to what they told you"* instead of *"answer only what was asked"*;
- `capture_lead` gets the customer type, main pain and objection, so the owner sees *why* someone didn't buy.

**Cost / risk:** the prompt grows by about 2,000-4,000 characters; no extra model calls during the call.
The playbook writer runs once per agent. Fully reversible (template versions + a per-agent switch).

## S5. Step 2: memory before the call, follow-up after it (small architecture change)

```text
   RING (~1.2 s)                     DURING THE CALL                      AFTER THE CALL
   ┌─────────────────────────┐       ┌──────────────────────────┐        ┌─────────────────────────────┐
   │ Engine asks platform:   │       │ Gemini 4 Live            │        │ Post-call sales analysis    │
   │ "who is this caller?"   │       │ + note_caller_profile    │        │ (extends summarize.call):   │
   │ (≤ 300 ms, else skip)   │       │   tool (NON-BLOCKING:    │        │ stage reached, customer     │
   │                         │       │   no silence)            │        │ type, pains, objections,    │
   │ -> previous calls,      │──────>│                          │──────> │ lost reason                 │
   │    interest, orders,    │ added │ saves customer type,     │        └──────────────┬──────────────┘
   │    last objection       │ to    │ pains, objections as     │                       ▼
   └─────────────────────────┘ LIVE  │ they come up             │        ┌─────────────────────────────┐
                               CALL  └──────────────────────────┘        │ Follow-up on WhatsApp       │
                               CONTEXT                                   │ (messaging agent): a short  │
                                                                         │ pitch matching THEIR pain,  │
                                                                         │ the link / payment details, │
                                                                         │ and a callback if agreed    │
                                                                         └─────────────────────────────┘
```

- **Caller context before the call.** While the phone rings (the Gemini session is ready in about
  0.45 s, the call connects at about 1.3 s), the engine fetches a short summary of this contact: earlier calls,
  interest, orders, last objection. It goes into `[LIVE CALL CONTEXT]`. If the lookup is slow (more than about 300 ms)
  the call goes ahead without it.
- **`note_caller_profile` tool.** The agent saves what it learns as it learns it. Marked **non-blocking**
  (Gemini 4 Live supports this per tool), so the caller hears no silence.
- **Follow-up.** Since most people call "just to get an idea", the call should end with an agreed next
  step, and the messaging agent sends a WhatsApp message tailored to that person's pain, plus the
  scheduled callback (we already have `schedule_callback`).
- **Sales analytics for the owner:** conversion by customer type, top objections this week, where calls
  drop off. This also tells us which playbook answers to improve.

## S6. Step 3 (optional): a live "sales coach" next to the voice model

Only if measurements after Steps 1-2 show the voice model loses track in longer calls (forgets what the
caller said, pitches the wrong thing, repeats itself).

```text
   Caller audio ──> ┌──────────────────┐ ──> agent audio
                    │  Gemini 4 Live   │
                    │  (talks)         │ <───────────── short hidden note, e.g.
                    └────────┬─────────┘                "Caller = shop owner, pain = supplier prices.
                             │ transcript fragments      Next: ask what they sell; pitch direct import."
                             ▼                                         ▲
                    ┌──────────────────┐   every caller turn            │
                    │  Sales coach     │ ───────────────────────────────┘
                    │  (fast text      │   keeps state: stage, customer type,
                    │  model, e.g.     │   pains, objections, pitches used
                    │  Gemini 3 Flash) │
                    └──────────────────┘
```

- The engine already has the hook for this (`SendSystemCue`, used today for the 30-second wrap-up warning).
- **Open questions to test before building:** can a note be added to the live session *without* making
  the model speak straight away (it must arrive as context, not as a turn), how much delay the coach
  adds, and whether two "brains" contradict each other.
- **Cost:** one small text-model call per caller turn on top of the voice minutes. Cheap compared with
  the audio, but not zero.

## S7. Guardrails (must stay true in sales mode)

- No invented prices, discounts, deadlines, earnings or results. Only what the owner listed (truthfulness
  rules stay first in the prompt).
- At most two attempts on the same objection; "not interested" is respected, and "don't call me" goes to
  do-not-contact as today.
- Honest AI disclosure when asked; no pressure tactics on vulnerable callers.
- The owner approves the playbook before it goes live; every claim in it must come from their information.

## S8. How we would know it works

| Metric | Today | Target after Step 1-2 |
|---|---|---|
| Calls where the agent learns *why* the caller called | not measured | > 80% |
| Calls ending with an agreed next step (order, payment, callback, follow-up) | not measured | > 60% |
| Inquiry → order / payment conversion | not measured | owner-visible, per customer type |
| Top objections and lost reasons | not captured | weekly in the dashboard |

Before going live, the same scripted test calls we used for the spoken-language change (old prompt vs.
new prompt on Gemini 4 Live) would be run for 3-4 caller types per test business.

## S9. Decisions for the brainstorm

1. **Who gets sales mode?** Order + inquiry agents as an opt-in switch (recommended), or every order agent?
2. **Playbook:** AI drafts and the owner approves (recommended), or AI-only?
3. **Follow-up on WhatsApp after every unconverted call**, or only when the caller agrees?
4. **How persuasive?** Suggested default: two attempts per objection, then follow-up and goodbye.
5. **Order of work:** Step 1 now; Step 2 right after the first measurements; Step 3 only if needed.
