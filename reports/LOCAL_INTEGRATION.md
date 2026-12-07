# Local market on the global platform: implementation plan

Status: **plan only, nothing implemented yet.** Date: 6 December 2026.
Scope: run BuildStart's local (Sri Lanka) customers on the existing global platform (buildstart.io + supabase3 +
the shared Go engine) instead of the separate `buildstart-wacaller` system. Only three things differ for local customers:

1. **How accounts are created.** Local accounts are created by the superadmin, with no email verification and no forced password change.
2. **How usage is limited and paid for.** Local accounts get package quotas (call minutes and WhatsApp contacts) per cycle, cycles are renewed manually, and there is no Stripe or credits.
3. **Landline calling.** The same AI calling agent can take and make calls on a Cloud Telecom PBX line, for local accounts whose package includes it.

Everything else (agents, orchestrator, inbox, campaigns, bookings, orders, leads, voice previews, recordings, sign-in)
stays exactly as it is for both markets. **Global users must see no change at all.**

---

## 0. Decisions already made (from the product owner)

| # | Decision |
|---|---|
| D1 | Option B: one codebase, one deployment, one domain (buildstart.io). No new platform. |
| D2 | Self sign-up (email or Google) ⇒ **global**. Accounts created in the superadmin dashboard ⇒ **local** by default. Only the superadmin can change an account's market, and this is enforced on the server. |
| D3 | On landline, the **AI calling agent** talks (no staff, no staff accounts). `LANDLINE_INTEGRATION_GUIDE.md` is used only as the PBX/WebRTC setup reference. |
| D4 | No data migration: there are no real local customers yet, and existing test users don't need to be kept. |
| D5 | Local packages (names, number of packages, limits) are configurable in the superadmin dashboard. Nothing is hard-coded. |
| D6 | Local usage = **WhatsApp contacts** (a contact counts the first time the platform sends them a message in a cycle) + **call minutes** (WhatsApp calls + landline calls in one pool). Landline minutes are counted only when the package includes landline. |
| D7 | A renewal resets the contacts count to 0. Old chats stay visible for 3 months. A person who comes back in a new cycle counts again in that cycle. |
| D8 | The user dashboard shows contacts and call minutes (WhatsApp, landline, total) with the remaining amounts, instead of credits, for local users only. |
| D9 | Voice previews are not counted for local users but stay available as in global. All features stay the same. |
| D10 | Local accounts are created with a password set by the superadmin: no verification email and no forced password change. |
| D11 | On the renewal day the calling agent, the messaging agent and the orchestrator stop until the superadmin renews the cycle. |
| D12 | Payment is collected manually, outside the system. |

**Answers to the open questions (round 2, 7 December 2026)**

| # | Decision |
|---|---|
| D13 | Calls are counted **by the second**, with no rounding (500 minutes = 30,000 seconds across WhatsApp and landline). |
| D14 | When a local account's contact limit is reached, a new contact gets **one fixed message** (e.g. "Thanks for your message. We'll get back to you soon."). The superadmin can **add contacts or minutes manually** to any local account at any time. |
| D15 | Local chat messages are **deleted from our servers after 90 days**. |
| D16 | Agents pause **on the renewal day**. When the superadmin renews, the new cycle starts **that day** and the next renewal day is **30 days later**. |
| D17 | While a cycle has lapsed, the playground, document upload and voice previews stop too, along with the agents and orchestrator. |
| D18 | When a local account has no minutes left (or the cycle has ended), the agent **doesn't answer** landline calls. The call **just rings**. |
| D19 | **One landline per local account**, handling up to "Max calls at the same time" simultaneous calls. The package says whether landline is allowed. If it is, the account-creation form asks for: **Extension, SIP password, Caller ID customers see, Max calls at the same time**. Every other Cloud Telecom setting is the same for all accounts (D21). Each landline customer gets their own Cloud Telecom account and extension. |
| D20 | For local accounts, the **calling and messaging agents default to Sinhala** (`si-LK`). The **orchestrator defaults to English** and switches language when the owner asks. |
| D21 | Cloud Telecom settings shared by every extension: WSS `wss://pbx01.cloudtelecom.lk:8089/ws`, SIP domain `pbx01.cloudtelecom.lk`, SIP URI `sip:<extension>@pbx01.cloudtelecom.lk`, SIP over WSS on TCP 8089, auth realm `asterisk` (picked up from the challenge, not configured), dial format `sip:+94XXXXXXXXX@pbx01.cloudtelecom.lk`, STUN `stun:stun.l.google.com:19302` (no TURN yet), PBX media IP `124.43.80.117` over UDP, outbound calls to Sri Lankan numbers only (limits enforced by the PBX). |

**Answers to the open questions (round 3, 7 December 2026)**

| # | Decision |
|---|---|
| D22 | **Renewal boundary:** a cycle renewed on 7 December pauses at **00:00 Sri Lanka time on 7 January**. The rule: renewal day R; the cycle covers R through the end of R + 30 days; agents pause at 00:00 Asia/Colombo on **R + 31 days**, which is also the next renewal day. (This refines D16.) |
| D23 | The fixed contact-limit message is confirmed: "Thanks for your message. We'll get back to you soon.", sent in the agent's language. |
| D24 | Minutes and contacts added by the superadmin **expire at the end of the cycle**, like the package allowance. They don't carry over. |
| D25 | When the landline is full, callers get the **normal busy tone** (486). "Max calls at the same time" applies to **landline calls only**. **WhatsApp calls have no concurrency limit**: the same number can take any number of WhatsApp calls at once, as today. |
| D27 | **Renewal rule confirmed: always 31 days later** (round 4). Renewal day R ⇒ agents pause at 00:00 Asia/Colombo on R + 31 days, whatever the month: 7 Dec ⇒ 7 Jan, 1 Apr ⇒ 2 May, 1 Feb ⇒ 4 Mar. The "same date next month" alternative is rejected. |
| D28 | **Go server changes must be extremely careful and must not break anything** (round 4). The engine serves live WhatsApp calls and messages for **both** platforms (global and the existing local `buildstart-wacaller`). Section 7.6 sets the rules every engine change must follow. |
| D26 | The landline is linked to the account's **first agent** by default, and **the owner (not only the superadmin) can change** which agent handles it. The owner's dashboard shows **their landline number (the Caller ID)** for packages that include landline. |

---

## 1. How the global platform works today (what this plan builds on)

Findings from the code (paths are relative to `calling-agent-global/`):

**Accounts.** `handle_new_user()` (`supabase/migrations/20261126000002…sql:197`) runs on **every** new `auth.users`
row, including users created by an admin. It creates the profile, the workspace and the owner membership, then starts a Free credit period with
`start_plan_period(… 'free' …)`. The client can only set `raw_user_meta_data`, never `raw_app_meta_data`, so app metadata is a safe place to mark an admin-created user.

**Credits.** All money logic sits behind two helpers in `supabase/functions/_shared/credits.ts`:
- `hasCredits(db, ws, min)`: 12 gate call sites
  - messaging-worker
  - orchestrator-chat
  - playground-chat
  - voice-preview (×2)
  - agent-control (go live)
  - campaign-manage (launch and resume)
  - campaign-dispatcher
- `chargeUsage(…)` → `consume_credits()`: 10 charge sites
  - messaging tokens and summaries
  - orchestrator, compile, campaign scripts and document extraction
  - voice previews and translations
  - playground
  - call minutes (`engine-webhook:209`, meter `call_minutes` / `campaign_call_minutes`, by seconds)
  - call analysis

When the balance is ≤ 0, `syncCreditPause()` sets live agents to `paused / no_credits` and pushes the engine config.

**Pausing an agent at the engine.** `compileAgent(…, {pushEngine:true})` → `engineConfig()` (`_shared/compiler.ts:210`) sets
`voice_enabled` and `auto_callback` to `live && !paused && calling_enabled`, and `max_call_seconds` from `plans.limits`. Messaging is gated on the Supabase side
(`messaging-worker` checks `agents.status`).

**Plans.** The `plans` table has `key` (unique; global code looks up `key='free'`), `monthly_credits`, `limits` jsonb (`max_agents`,
`max_call_seconds`, `max_active_campaigns`, `max_campaign_targets_per_month`, `max_concurrent_campaign_calls`, `voice_preview_daily`,
`recording_retention_days`) and Stripe fields. RLS: "readable when active" for everyone, including anonymous visitors. The public
pricing page reads all active plans.

**Superadmin.** `admin-api` requires a platform admin with MFA (aal2) and writes every change to `admin_audit_log` (before/after).
Actions include adjust_credits, set_workspace_status, set_plan, upsert_plan/pack, settings, templates, agent and campaign status.

**Contacts and messages.** The engine sends inbound messages → `engine-webhook` upserts `contacts` (per workspace, by phone or jid) and
`conversations` (per agent+contact), then queues `inbound_queue` → `messaging-worker` replies. The platform sends WhatsApp messages to
customers from exactly these places:
- `messaging-worker/index.ts:83` (AI replies)
- `inbox-send/index.ts:17` (dashboard replies)
- `campaign-dispatcher/index.ts:74` (pre-call message)
- `_shared/campaign-results.ts:32` (post-campaign message)

The handoff alerts (`runtime-tools.ts:179`, `handoff-test`) go to the **owner**, not a customer.

**Calls.** The engine posts `call.completed` with `duration_seconds` (from connection) to `engine-webhook`, which finds the agent
by `business_id`. The `calls` table has no channel column yet. Outbound/campaign calls can pass `max_call_seconds` per call.

**Engine (Go, `buildstart-calling-agent`).**
- A WhatsApp call wires a `CallManager` (whatsmeow + Pion + MLow) to a
  `GeminiLiveAgent` (16 kHz in, 24 kHz out), a stereo `CallAudioRecorder` (MinIO), platform tools and outbox webhooks.
- There is no SIP code anywhere in the workspace.
- `/api/v1/lines` already exists and means WhatsApp sessions, so landline routes need their own prefix.
- Dependencies already include `pion/webrtc/v4` and `coder/websocket`.

**Network check (read-only, done from the production server).**
- `pbx01.cloudtelecom.lk:8089` is reachable over TCP with a valid TLS certificate (CN=pbx01.cloudtelecom.lk).
- `connect.cloudtelecom.lk:8089` is closed, which matches the guide.
- Hetzner blocks outbound 25/465 (seen earlier with SMTP), so UDP media still has to be proven in the spike (Phase 0).
- The server has 4 vCPUs and 7 GB RAM, with about 5 GB in use: watch capacity once landline calls are running.

---

## 2. Principles

1. **The global path does not change.** Every new behaviour sits behind `market = 'local'`. For a global workspace each touched
   function must behave exactly as before: same thresholds, same queries, same responses. This is proven by the existing test suites plus new
   "global regression" tests (Section 12).
2. **Checks happen on the server.** The UI only reflects state. Market, package, cycle, quotas and landline access are all checked
   in Postgres and Edge Functions, and in the engine for landline.
3. **The database holds the truth.** Cycle state, counters and limits live in Postgres functions with row/advisory locks, so
   concurrent workers can't double count or over-grant.
4. **Changes are additive.** New columns have defaults that keep current rows global, and new tables are separate. Existing check constraints
   are only extended, never narrowed.
5. **Rollout uses flags.** `feature_flags.local_market` and `feature_flags.landline` (in `platform_settings`, editable in
   superadmin) start `false`. While they're off, the new admin actions refuse and nothing local can be created.

---

## 3. Telling global and local accounts apart

### 3.1 Data model
- `workspaces.market text not null default 'global' check (market in ('global','local'))`.
  - Existing and self-sign-up workspaces stay `global` because of the default.
  - Local ⇔ quota billing: there is no separate `billing_mode` flag that could get out of step.
- `plans.market text not null default 'global' check (market in ('global','local'))`. Local packages are rows with
  `market='local'` and keys prefixed with `local_` (e.g. `local_starter`). That way they never collide with the global `free`/`pro`/`enterprise`
  keys that existing code looks up.

### 3.2 How the market is set
| Path | Result | How it's enforced |
|---|---|---|
| Email or Google sign-up | `global` (unchanged Free credit period) | `handle_new_user()` reads `raw_app_meta_data->>'market'`. Clients can't set app metadata, so it's always absent ⇒ global path, same as today. |
| Superadmin "Create local account" | `local` + first cycle, **no credit lots** | `admin-api` creates the auth user with the service role and `app_metadata: { market: 'local', created_by_admin: <admin id> }`. The trigger sees `local`, creates the workspace with `market='local'`, skips `start_plan_period`, and `admin-api` then starts the first cycle in the same request. |
| Superadmin "Switch market" | Either direction | `admin-api set_market` only (Section 9.4). |

### 3.3 Only the superadmin can change it
- `market` is **not** in the `authenticated` column grants on `workspaces` (today only name, country, timezone, currency, locale,
  notify_email are granted), so owners can't update it through the API.
- Defence in depth: a `BEFORE UPDATE OF market` trigger on `workspaces` raises unless
  `coalesce(auth.role(),'service_role') = 'service_role'`. Even a future mistaken grant or RLS change can't let a user flip it.
- `plans.market` has the same protection: only `admin-api` (service role) writes plans.
- Every change writes `admin_audit_log` (`workspace.market`, before/after, reason) and notifies the workspace owner.

### 3.4 Plan visibility (keep local packages off the public site)
- Change the `plans` select policy to:
  `(active and market='global') or (market='local' and exists(member workspace with this plan_id)) or is_platform_admin()`.
  For global rows this is identical to today. Local packages become invisible to anonymous visitors and to other accounts.
- `usePublicPricing` and the build-time pricing fetch in `plugins/site.ts` add `market=eq.global`. This is a no-op today, but it guarantees the
  pricing page never lists a local package even if an admin makes one active.
- `billing` (`change_plan`, `topup`, `portal`) refuses local workspaces with 403 `not_available_for_local`, and refuses
  `plan_id`s whose `market='local'`. `can_buy_topup()` already returns false (no Stripe subscription). Add an explicit
  `w.market='global'` to it as well.

---

## 4. Local packages (configurable)

Local packages are rows in `plans` with `market='local'`. They're edited in a new superadmin tab, **Local packages**. Fields:

| Field | Where | Notes |
|---|---|---|
| name, key, tagline, sort, active | existing columns | `key` must start with `local_` (validated in `admin-api`). |
| price_minor, currency | existing columns | **Display and record only** (e.g. LKR 15,000). No Stripe price is ever created for local plans. `monthly_credits` = 0. |
| `limits.call_minutes` | limits jsonb | WhatsApp + landline minutes per cycle (one pool). |
| `limits.wa_contacts` | limits jsonb | New WhatsApp contacts per cycle. |
| `limits.landline` | limits jsonb (0/1) | Package includes landline calling. If it does, the account-creation form asks for the landline details (D19, Section 9.2). |
| `limits.landline_max_lines` | limits jsonb | **Fixed at 1 (D19):** one landline per account. The field isn't shown in the form; the database enforces it with a unique index on `landline_lines.workspace_id`. Concurrency is set per account as "Max calls at the same time". |
| `limits.cycle_months` → **`limits.cycle_days`** | limits jsonb | **Changed by D16:** cycles are measured in days, default **30**. A renewal starts the new cycle on the renewal day and the next renewal day is 30 days later. It stays editable per package in case a package ever needs a different length. |
| `limits.chat_retention_days` | limits jsonb | Default **90**. Messages older than this are **deleted** (confirmed, D15). |
| `limits.call_rounding` | — | **Settled by D13:** calls are always counted by the second, so this setting is dropped and there's nothing to configure. |
| all existing technical limits | limits jsonb | `max_agents`, `max_call_seconds`, `max_active_campaigns`, `max_campaign_targets_per_month`, `max_concurrent_campaign_calls`, `voice_preview_daily`, `recording_retention_days`. Because they're the same keys, **every existing feature limit works unchanged** for local accounts. |

`admin-api upsert_plan` already accepts `limits: record<int>`. It gets a `market` field plus validation: local keys need the prefix, `call_minutes`
and `wa_contacts` are required for local, and Stripe sync is skipped for local plans.

**Seeds.** The migration inserts four starter rows: `local_free`, `local_starter`, `local_growth`, `local_enterprise`.
- They start **inactive**, with placeholder limits copied from the global plans, so nothing goes live until an admin fills them in and activates them.
- They're ordinary data: the admin can rename, add or deactivate any of them.

**Editing a package mid-cycle.** A cycle stores a **snapshot** of the package limits when it starts. Editing a package changes the
next renewal, not cycles already running. The account drawer also has **"Apply current package limits to this cycle"** and **"Edit
this cycle's limits"** (both audited) for one-off adjustments.

---

## 5. Cycles, renewal and manual payments

### 5.1 Tables (new, additive)
```sql
local_cycles (
  id uuid pk, workspace_id uuid fk, plan_id uuid fk,
  starts_at timestamptz, ends_at timestamptz,
  status text check (status in ('scheduled','active','ended','superseded')),
  limits jsonb not null,                 -- snapshot: call_minutes, wa_contacts, landline, ...
  wa_call_seconds int default 0,         -- counters (updated only by functions below)
  landline_call_seconds int default 0,
  contacts_used int default 0,
  payment_amount_minor bigint, payment_currency text, payment_method text,   -- manual payment record (optional)
  payment_reference text, payment_note text, payment_received_at timestamptz,
  created_by uuid, created_at timestamptz default now()
)
-- partial unique index: one 'active' cycle per workspace

local_cycle_contacts (cycle_id fk, contact_id fk, first_sent_at timestamptz, source text,
                      primary key (cycle_id, contact_id))

local_call_usage (cycle_id fk, call_id text unique, channel text check (channel in ('whatsapp','landline')),
                  seconds int, billed_seconds int, created_at timestamptz)
```
RLS:
- Members can `select` their own workspace's cycles, without payment columns, through a view `my_local_cycle`.
- Writes happen only through `security definer` functions (no client grants).
- Payment columns are visible to platform admins only.

**Manual additions (D14), new table:**
```sql
local_cycle_adjustments (
  id uuid pk, cycle_id fk, workspace_id fk,
  kind text check (kind in ('minutes','contacts')),
  amount int not null check (amount <> 0),   -- minutes are stored as seconds; negative = correction
  note text not null, payment_amount_minor bigint, payment_currency text, payment_method text, payment_reference text,
  created_by uuid not null, created_at timestamptz default now()
)
```
- `local_cycles` gets `extra_call_seconds int default 0` and `extra_contacts int default 0`. These are kept in step with the adjustments by the function below.
- Effective limits = snapshot limits + extras. Every remaining/blocked calculation uses the effective limits.
- Adjustments belong to the current cycle only and **expire with it**; they don't carry over to the next one (**confirmed, D24**). The Add dialog says "Expires on <next renewal day>".

### 5.2 Functions (all `security definer`, `execute` revoked from anon/authenticated except where noted)
- `local_start_cycle(ws, plan, payment jsonb, admin)`, **updated by D16:**
  - The new cycle always starts **now** (the renewal day).
  - The previous cycle becomes `superseded`, or stays `ended` if it had already lapsed.
  - Counters start at 0 and extras at 0.
  - **Updated by D22:** `ends_at` = 00:00 (workspace timezone, default Asia/Colombo) on **renewal day + (`cycle_days` + 1) days**, i.e. R + 31 days with the default of 30. That's the next renewal day, when agents pause (D11).
  - Example: renewed on 7 December ⇒ the cycle covers 7 December to 6 January inclusive, and agents pause at **00:00 on 7 January** (Sri Lanka time).
  - Computed in SQL as `(date_trunc('day', now() at time zone tz) + make_interval(days => cycle_days + 1)) at time zone tz`, so it's always midnight local time.
  - **Confirmed (D27): always R + 31 days**, whatever the month. Renewed on 1 April ⇒ pauses 00:00 on **2 May**; renewed on 1 February ⇒ pauses 00:00 on **4 March**. "Same date next month" is not used.
  - _(Previous text, kept for the record: "Note to confirm: this is R + 31 days, which isn't always the same date next month…". Answered by D27.)_
  - _(First-draft text, kept for the record: `ends_at` = 00:00 on the day `cycle_days` (30) days after the renewal day, e.g. 7 December ⇒ 6 January. Superseded by D22.)_
  - The `scheduled` status from the first draft is kept in the schema for future use, but renewals no longer create future-dated cycles.
- `local_add_allowance(ws, kind, amount, note, payment jsonb, admin)` (new, D14):
  - writes `local_cycle_adjustments` and updates `extra_*` on the active cycle, under the workspace advisory lock
  - refuses if there's no active cycle (renew first)
  - returns the new `local_state`
- `local_state(ws)` (members may call it for their own workspace) returns a JSON object:
  - active or not, `starts_at`, `ends_at`, `days_left`
  - minutes: WhatsApp, landline, total used, limit, remaining (landline only if included)
  - contacts: used, limit, remaining
  - flags: landline included, calling blocked, contacts exhausted
- `local_claim_contact(ws, contact, source)` returns a boolean. It takes an advisory lock per workspace and then decides:
  - no active cycle ⇒ false
  - contact already counted this cycle ⇒ true
  - `contacts_used < limit` ⇒ insert the row, add 1 to the counter, true
  - otherwise ⇒ false
- `local_record_call(ws, call_id, channel, seconds)` is idempotent on `call_id`:
  - it counts the exact seconds, with no rounding (D13)
  - it adds to the right counter
  - it returns the remaining seconds
  - landline seconds are ignored (logged) if the cycle doesn't include landline
- `local_roll_cycles()` (cron): promotes `scheduled` cycles whose `starts_at <= now()`, marks `active` cycles with
  `ends_at <= now()` as `ended`, and returns the workspaces that changed so the Edge Function can pause or resume them.

### 5.3 Renewal day (D11)
New cron `bs-local-cycles`, every minute, calls the Edge Function `local-cycles`. That function runs `local_roll_cycles()` and then, for each
workspace whose cycle has **ended** with nothing scheduled:
- sets live agents to `status='paused', pause_reason='cycle_ended'` and pushes the engine config, so voice and auto-callback turn off
- pauses running or scheduled campaigns with `pause_reason='cycle_ended'`
- sends notifications 3 days before, 1 day before and on the day (owner in-app + email when SMTP is configured)
- leaves the orchestrator, playground, document ingest and voice previews to refuse on their own: their gates check
  `local_state.active` and return 402 `cycle_ended` "Your package has ended. Contact BuildStart to renew."

On **renewal** (`admin-api renew_cycle` or a scheduled cycle taking over) the same function does the reverse:
- resumes agents whose `pause_reason='cycle_ended'` (and only those, never user/admin pauses), but only while WhatsApp is connected
- resumes campaigns paused for `cycle_ended`
- pushes the engine config and notifies the owner

### 5.4 Superadmin renewal flow
Account drawer → **Renew**:
- package (defaults to the current one)
- start: **always today**, the renewal day (D16). The start-date picker from the first draft is dropped.
- optional payment record: amount, currency, method (cash, bank transfer, card, other), reference, note

The next renewal day (today + 31 days at 00:00 Sri Lanka time, D22; e.g. renewed 7 December ⇒ "Pauses at 00:00 on 7 January unless renewed") is computed and shown before saving. The renewal is audited, and the drawer shows a **cycle and payment history**.

Renewing early (before the renewal day) also starts the new cycle immediately, and anything left in the old cycle is not carried over. The dialog warns about this and shows what's left.

### 5.5 Adding minutes or contacts manually (D14)
Account drawer → **Add minutes** / **Add contacts**:
- the amount (minutes or contacts), a required note, and an optional payment record
- one click, applied straight away through `local_add_allowance`, and audited

If calling was stopped because minutes ran out, or new contacts were getting the fixed limit message, normal service resumes immediately:
- calling is turned back on with an engine config re-push
- campaigns paused for `minutes_exhausted` are resumed
- new contacts get AI replies again

A negative amount is allowed as a correction, with a note. The drawer shows the adjustment history for each cycle.

---

## 6. Counting usage for local accounts

### 6.1 One switch point: `_shared/entitlements.ts` (new)
```
getMarket(db, ws)            -> 'global' | 'local'                       (one indexed query, per request)
gate(db, ws, feature, minCredits)
   global: return hasCredits(db, ws, minCredits)                          // identical to today
   local : cycle active? + feature-specific rule (below)
```
Each of the 12 `hasCredits` call sites becomes `gate(db, ws, '<feature>', <same min as today>)`. On global workspaces the
call reduces to the existing `hasCredits` with the existing threshold, so behaviour is unchanged by construction.

| Feature (call site) | Local rule |
|---|---|
| messaging reply (`messaging-worker`) | cycle active **and** `local_claim_contact` succeeds (Section 6.3) |
| orchestrator, playground, voice preview and translation, document ingest, agent go-live, campaign launch/resume | cycle active |
| campaign dispatch (per dial) | cycle active **and** minutes remaining > 0 |

`chargeUsage` also branches: for a local workspace it calls `consume_credits(…, p_free => true)`. A usage event is still recorded, so
the admin cost reports keep working, but **no credits are debited and no debt is created**, and `syncCreditPause` is skipped.
Defence in depth inside Postgres:
- `consume_credits` forces `p_free := true` when the workspace is local.
- `run_free_plan_cycles()`, `expire_lots()` and `credit_reminders()` only touch `market='global'` workspaces.
- `syncCreditPause` returns early for local workspaces.

The global branches of these functions are unchanged.

### 6.2 Call minutes (WhatsApp + landline, one pool)
- New column `calls.channel text not null default 'whatsapp' check (channel in ('whatsapp','landline'))`.
- `engine-webhook onCallCompleted`: after the existing upsert and charge, a local workspace also calls
  `local_record_call(ws, call_id, channel, duration_seconds)`. Seconds are counted from connection, the same as global billing,
  and **by the second with no rounding (D13)**. Remaining = (`call_minutes` × 60 + `extra_call_seconds`) − WhatsApp seconds − landline seconds.
- Minutes added by the superadmin (Section 5.5) raise the remaining time straight away and lift any calling block.
- **Stopping at the limit:**
  - Outbound and campaign calls (WhatsApp and landline) pass `max_call_seconds = min(package max_call_seconds, remaining)` per call. This already works for outbound in the engine.
  - Inbound: `engineConfig()` gets the remaining seconds through `CompileContext`.
    - When the remaining time drops below the package `max_call_seconds`, the agent config is re-pushed with the lower cap.
    - At 0, `voice_enabled=false` and `auto_callback=false`; messaging keeps running.
    - WhatsApp calls then aren't answered by the agent either, which matches the landline "just ring" behaviour (D18). Phase 2 checks what the WhatsApp caller actually experiences with `voice_enabled=false` and documents it.
  - The engine config is re-pushed only when a threshold is crossed, not after every call.
  - Calls running in parallel can overrun the limit by up to one call's length. This is accepted and documented, and the counters show the true usage.
- When minutes run out: calling stops (the agents' `calling_blocked` is derived from `local_state`, not stored), running campaigns
  pause with `minutes_exhausted`, and the owner is notified at 80% and 100%.
- The landline share is counted only if the cycle's package includes landline. Without it, landline calls can't happen anyway (Section 7).

### 6.3 WhatsApp contacts (D6, D7)
A contact counts **the first time the platform sends them a WhatsApp message in a cycle**. Each of the four customer-facing send points
calls `local_claim_contact()` **before** sending, for local workspaces only:

| Send point | If the claim fails |
|---|---|
| `messaging-worker` (AI reply) | **Updated by D14:** send **one fixed limit message** to that contact instead of an AI reply. The inbound message stays visible in the inbox, the conversation is flagged "Contact limit reached: answered with the limit message", and the owner is notified once per cycle. |
| `inbox-send` (manual reply from the dashboard) | 402 `contact_limit` with a clear message. |
| `campaign-dispatcher` pre-call message | Skip the message (the call itself is governed by minutes). |
| `campaign-results` follow-up message | Skip it, and log the reason on the target. |

**The fixed limit message (D14):**
- **Text:** a new fixed message `contact_limit` in `_shared/fixed-messages.ts`, for example "Thanks for your message. We'll get back to you soon."
  - It's translated once per agent at compile time, like the other fixed messages, so it goes out in the agent's language (Sinhala by default for local, D20).
  - The wording is editable later. Confirm the exact text (Section 14).
- **Once per contact per cycle:** a new table `local_limit_notices (cycle_id, contact_id, sent_at, primary key (cycle_id, contact_id))` makes sure each contact gets it **only once per cycle**. Further messages from that contact in the same cycle get no automatic reply and stay in the inbox for the owner.
- **Not counted:** it is a send, but it's **not counted as a contact**, since it exists because the limit was reached.
- **Resuming:** once the superadmin adds contacts (Section 5.5), that person's next message gets a normal AI reply and is counted.

These are **not** counted: owner handoff alerts, messages the owner sends from their own phone (`message.owner_sent`), playground or
test conversations, inbound messages on their own, calls (calls use minutes), and the fixed limit message above. Contacts already counted in the cycle keep getting replies
after the limit is reached; only *new* contacts are refused. In the next cycle the same person counts again on the first message sent.

### 6.4 Chat retention for local accounts (D7)
New nightly job `local_apply_chat_retention()`: for `market='local'` workspaces it deletes `messages` (and their media files)
older than the package's `chat_retention_days` (default 90).
- Conversations, contacts, leads, bookings, orders and call records are kept. Recordings follow the existing `recording_retention_days`.
- Global workspaces are untouched.
- **Confirmed (D15):** messages are deleted from our servers after 90 days. This includes the message rows and any media files in storage (`inbound-media`). It's done in batches so the nightly job can't lock the messages table for long.
- A conversation whose messages have all been deleted keeps its summary and contact link, so the inbox still shows who the customer was.
- The Settings page shows local owners a line: "Chats are kept for 90 days."

### 6.5 Previews (D9)
Voice previews and translation stay available. For local accounts they're never counted, and they're still rate-limited
by the package's `voice_preview_daily`, exactly like global.

**Confirmed (D17):** while a local cycle has lapsed, previews, the playground and document upload are blocked too (402 `cycle_ended`), along with the agents and the orchestrator.

### 6.6 Default languages for local accounts (D20)
Findings:
- Sinhala (`si-LK`) is already in the platform's language list (`seed_voices_languages_playbooks.sql`).
- Each agent's language is `channel_configs.language`, default `en-US`, one row each for `calling` and `messaging`.
- The orchestrator prompt already says "Reply in the owner's language".

Changes, for local workspaces only:
- **Calling and messaging agents:** when an agent is created in a `market='local'` workspace (`create_agent`), both `channel_configs` rows start with `language='si-LK'`.
  - `adapt_language` stays on, so the agent still switches when a customer speaks another language.
  - The default voice stays as in global unless the admin or owner picks another one. The Voice page already lets them hear Sinhala samples (with auto-translated preview text).
  - Global workspaces keep `en-US`.
- **Workspace locale:** `create_local_account` sets `locale` to `si-LK`, so anything that falls back to the workspace locale (e.g. campaign language) also defaults to Sinhala.
- **Orchestrator:** stays in English by default and switches when the owner asks or writes in another language.
  - The current rule ("Reply in the owner's language"), with an English opening message, already does this, so **no prompt change for global**.
  - Phase 2 includes a test in English, in Sinhala, and with "please reply in Sinhala" typed in English.
  - Only if that test fails, add a **local-only** instruction through a new template variable (empty for global): "Start in English. If the owner asks for another language or writes in one, switch to it and keep using it." The global prompt output stays byte-for-byte the same.
- **The dashboard UI** stays in English (the app has no translations today).

---

## 7. Landline: the AI agent on a Cloud Telecom PBX line

### 7.1 Architecture
```
Customer phone ─ PSTN ─ Cloud Telecom Asterisk (pbx01.cloudtelecom.lk)
                              │  SIP over WSS :8089      │ DTLS-SRTP / ICE (UDP), G.711 8 kHz
                              ▼                          ▼
                   Go engine: landline module (new)  ──►  same Gemini Live pipeline as WhatsApp calls
                     • SIP user agent per line (REGISTER / INVITE / BYE / CANCEL, digest auth)
                     • Pion WebRTC peer per call (PCMU/PCMA), G.711 ⇄ 16 kHz / 24 kHz resampling
                     • line pool + capacity, watchdog, recorder (MinIO), outbox webhooks
                              │  HMAC-signed HTTPS
                              ▼
                   Supabase: landline config (encrypted), entitlement, calls, minutes, UI
```
The guide's **browser** design (SIP.js in an agent's tab) is replaced by the **engine acting as the softphone**, because the AI, not
a person, is on the call. From the guide we keep:
- the PBX facts: host `pbx01`, realm `asterisk`, G.711, E.164 dialling, Sri Lanka routes only
- per-line credentials and max concurrent calls
- capacity counting under a mutex
- the watchdog and end-reason/media-stats logging
- password encryption at rest
- the acceptance checklist

**Cloud Telecom settings (D21).** These are the same for every account, stored once in `platform_settings.landline`, editable in superadmin, and **never entered per account**:

| Setting | Value |
|---|---|
| WebSocket (WSS) URL | `wss://pbx01.cloudtelecom.lk:8089/ws` |
| SIP domain | `pbx01.cloudtelecom.lk` |
| SIP URI pattern | `sip:<extension>@pbx01.cloudtelecom.lk` (derived, not entered) |
| Transport | SIP over secure WebSocket (WSS), TCP port 8089 |
| Auth realm | `asterisk`, read from the digest challenge, so it isn't configured |
| Auth username | the extension (derived, not entered) |
| Dial format | `sip:+94XXXXXXXXX@pbx01.cloudtelecom.lk` (the "plus" setting) |
| ICE / STUN | `[{"urls":"stun:stun.l.google.com:19302"}]`. No TURN server yet |
| PBX media IP | `124.43.80.117`, over UDP |
| Outbound calls | Sri Lankan numbers only; limits enforced by the PBX |

**Network check (done, read-only).** The production server resolves `pbx01.cloudtelecom.lk` to `124.43.80.117`, connects on TCP 8089 and gets a valid certificate.

**Still to prove in Phase 0:** UDP media (ICE/DTLS-SRTP) between the server and `124.43.80.117`.
- The server has a public IP, so with STUN only it should work without TURN.
- If a Hetzner Cloud Firewall or `ufw` on the host filters UDP, the plan is to allow return traffic from `124.43.80.117`, or a narrow UDP range that Pion is pinned to with `SettingEngine.SetEphemeralUDPPortRange`. This must not touch the other services on the server.

### 7.2 Engine work (`buildstart-calling-agent`, new `internal/landline` package; new files only, no refactor of existing code per D28)
1. **SIP signalling over WSS.** Use `github.com/emiago/sipgo` (it has a WS/WSS transport and digest auth), pinned to a reviewed version,
   or a minimal hand-written user agent if the spike finds a gap.
   - REGISTER for every line with inbound enabled. Refresh at about 80% of `expires`, reconnect with backoff, and report status.
2. **Media.**
   - One Pion `PeerConnection` per call, with only PCMU/PCMA registered, ICE using `platform_settings.landline.ice_servers`, DTLS-SRTP and rtcp-mux.
   - Small, unit-tested G.711 μ-law/A-law codecs.
   - Resampling: 8 kHz up to 16 kHz for `GeminiLiveAgent.FeedCallerAudio`, and Gemini's 24 kHz output down to 8 kHz, sent in 20 ms RTP frames.
3. **Inbound call:**
   - The line receives an INVITE and the engine checks that the line is accepting calls (Section 7.4) and has capacity left (in-memory counter under a mutex).
   - **Not accepting** (minutes used up or cycle ended), **updated by D18:** the engine sends `180 Ringing` and **never answers**.
     - The caller hears ringing until they hang up (the PBX sends CANCEL, the engine replies `487`) or the PBX's own no-answer timer runs out.
     - Each one is logged as a missed call, reason `quota_blocked` or `cycle_ended`, and still shows on the Calls page.
     - The same applies to a line whose agent isn't live.
   - **Line full** (already at "Max calls at the same time"): `486 Busy Here`, the normal telephone **busy tone** (**confirmed, D25**). This is a real busy line, not a quota block.
   - **The concurrency limit is landline-only (D25).** It's counted per landline line in the engine's landline module and never applied to WhatsApp calls. WhatsApp keeps today's behaviour: one number can take any number of WhatsApp calls at once. The engine's WhatsApp call path and the agent config get **no new concurrency check**.
   - The existing `max_concurrent_campaign_calls` package limit is unchanged. It's campaign pacing (how many campaign calls the dispatcher places at once), not a cap on WhatsApp calls. For landline campaigns the effective pacing is the lower of that setting and the line's "Max calls at the same time".
   - Otherwise it sends 180, builds the answer, sends 200 OK, waits for the ACK and starts the AI pipeline.
   - The agent used is the line's `agent_id` (its agent config, greeting, tools, recorder). The caller number comes from From/P-Asserted-Identity, normalised to E.164.
4. **Outbound call:** `POST /api/v1/landline/calls {agent_id, phone, client_ref, greeting, context, max_call_seconds}` (global API key only).
   - It reserves a slot on the account's **single line** (D19), up to its "Max calls at the same time"; if the line is full it returns 409 and the campaign retries later. Then it INVITEs `sip:+94…@pbx01.cloudtelecom.lk`.
   - Only Sri Lankan numbers (`+94…`) are allowed. The engine refuses anything else before dialling, and the PBX also enforces it (D21).
   - SIP results map to outcomes: 486/600 ⇒ busy, 408/480/487 ⇒ no answer, 404/484 ⇒ invalid number.
5. **Shared pipeline. Updated by D28: no refactor of the WhatsApp call code.**
   - The first draft planned to pull the WhatsApp-independent parts of `Session.createCall` into shared helpers.
   - To remove the risk of changing WhatsApp calls, the landline module instead **builds its own call wiring in new files**. It reuses existing pieces only by calling them as they are today, never by moving or editing them:
     - `agent.NewGeminiLiveAgent`, `GeminiLiveAgent` methods
     - `sessionStore.getAgentConfig`, `newCallAudioRecorder` / `uploadCallRecording`
     - `OutboxDispatcher.Enqueue`, the broker's call records
     - `invokePlatformTool`. If it's only reachable as a `Session` method, the landline module gets a **new** function with the same logic in a new file, and the original stays untouched.
   - Small duplication is accepted as the price of zero risk to WhatsApp calls. A later, separate refactor can merge the two, but only after landline has run stably and only with its own review.
   - The existing `callregistry`, `callrouting`, `session`, `bridge` and `sessionmanager` tests must pass unchanged, and no existing test may be edited to make it pass.
6. **Events.** The same outbox (`platform='global'`, `business_id=agent_id`) and the same event types (`call.completed`,
   `call.missed`, `call.ended`, `recording.ready`). They add `channel:"landline"`, `line_id`, `sip_call_id`, `end_reason` and `media_stats`.
7. **Watchdog.**
   - Hard maximum of `max_call_seconds`.
   - No RTP for 30 s ⇒ BYE (`media_lost`).
   - On restart: reset in-memory capacity and re-register lines.
8. **Recordings.** Same stereo recorder and MinIO bucket, with keys under `landline/`. `GET /api/v1/landline/calls/{id}/recording` (with presign
   support) mirrors the WhatsApp endpoint, so `recording-proxy` can serve both.
9. **Never retry a call automatically** after a dropped connection (from the guide).

### 7.3 Credentials and configuration (Supabase side)
- New table `landline_lines`, **one row per local account (D19)**, enforced with `unique (workspace_id)`:
  - **Entered by the superadmin** when creating the account (or later in the account drawer):
    - `extension`
    - `password_enc` (the SIP password)
    - `caller_id` (the number customers see)
    - `max_calls` ("Max calls at the same time", 1–10)
  - **Derived, not entered:**
    - the auth username is the extension
    - the SIP URI is `sip:<extension>@<sip_domain>`
    - everything else comes from `platform_settings.landline` (D21)
  - **Agent link:** `agent_id` is the agent that answers and dials.
    - The account has no agent when it's created, so it starts empty.
    - It's filled in automatically when the account's first agent is created (**confirmed, D26**). If the account later has several agents, **the owner** can choose which one handles the landline from their own dashboard (and the superadmin can too).
    - The owner's change goes through a new member RPC `set_landline_agent(agent_id)`. It checks the caller is the owner or an admin of the workspace and that the agent belongs to it, updates only `landline_lines.agent_id`, and tells the engine to reload. No other landline column is writable by the owner.
    - Until an agent is linked and live, inbound calls just ring (D18).
  - **Other columns:**
    - `inbound_enabled` and `outbound_enabled` (default true)
    - `enabled`, `status` (`unregistered|registered|error`), `last_error`, `last_registered_at`, `last_tested_at`, timestamps
- `password_enc`:
  - AES-256-GCM using `LANDLINE_SECRET_KEY` (64 hex characters in `/opt/supabase-project3/global-app.env`, never in the database or the repo), stored as `v1:` + base64(nonce‖ciphertext).
  - The column is **never** granted to any client role and never returned by any API. The UI only sees `has_password`.
  - Back up the key separately; if it's lost, passwords have to be entered again.
- Shared PBX settings live in `platform_settings.landline`, edited in superadmin: `wss_url`, `sip_domain`, `ice_servers`, `dial_format`, `max_call_min`.
- **How the engine gets the credentials** (in memory only):
  - The engine calls a new Edge Function `engine-landline` with the existing HMAC (`x-engine-signature`, `ENGINE_WEBHOOK_SECRET`). It does this at startup, every 60 s, and when `admin-api` sends `POST /api/v1/landline/reload` (a notification only, carrying no secrets).
  - The function returns the decrypted line configs **only** for lines on entitled workspaces (Section 7.4).
  - The engine keeps them in memory, never writes them to its own database or logs, and wipes them when a line is removed.
- **Line test:** `admin-api test_landline_line` ⇒ engine `POST /api/v1/landline/lines/{id}/test`. The engine does REGISTER then un-REGISTER and returns the result,
  which is stored as `last_tested_at` and `status`. A failed test takes the line out of the pool until it's saved again or a later test passes.

### 7.4 Who can use landline (checked in two places)
A line is handed to the engine and accepts calls only if **all** of these are true. `engine-landline` checks them, and the engine
re-checks them per call from its last fetch:
- `workspaces.market = 'local'` and `feature_flags.landline = true`
- the active cycle's snapshot has `limits.landline = 1` (the package includes landline)
- the cycle is active and minutes remain
- the line and its agent are enabled, the agent is `live`, and `calling_enabled` is on

When any of these turn false (cycle ends, minutes run out, package changes, market switched to global), the next config fetch marks
the line `accepting=false`.
- **Updated by D18:** inbound calls then **just ring** and aren't answered, and outbound requests are refused.
- The line stays registered, so calls keep reaching the engine and the ringing behaviour holds (instead of the PBX treating the extension as offline).
- `engine-landline` is also called as soon as the cycle ends, minutes run out or the superadmin adds minutes. The engine doesn't wait up to 60 s, so the change takes effect within seconds.

### 7.5 Product surfaces
- **Campaigns:** new `campaigns.channel` (`whatsapp` default | `landline`).
  - The channel choice is shown only to entitled workspaces.
  - For landline, import keeps landline numbers (today they're skipped as non-WhatsApp) and validates against Sri Lankan E.164.
  - The WhatsApp pre-call message is not offered.
  - `campaign-dispatcher` calls `engine.startLandlineCall` for landline campaigns. Pacing, retries, quiet hours, opt-outs and reports are unchanged.
- **Calls page:** a channel badge and filter. Transcripts, summaries, outcomes and recordings work the same way.
- **Agent → Connect page:** a read-only "Landline" card with the account's line (caller ID, max calls at the same time, status), shown only when entitled. The owner can't see or change the extension password.
- **Owner dashboard (D26):** for packages with landline, a "Your landline" card shows:
  - **the landline number (the Caller ID)**, e.g. "011 727 5373"
  - connection status (Connected / Not connected / Error)
  - "Max calls at the same time"
  - which agent answers it, with a **Change** dropdown when there's more than one agent (via `set_landline_agent`)

  It reads a member view `my_landline` (caller ID, status, max calls, agent) that never includes the extension password.
- **Auto-callback** for missed landline calls: not in the first release. WhatsApp auto-callback is unchanged (**to confirm** whether
  landline needs it, Section 14).

---

### 7.6 Go engine safety rules (D28)
The engine (`buildstart-calling-agent`, systemd `buildstart-calling-agent.service` on 178.104.127.220) handles live WhatsApp
calls and messages for **both** platforms. Every engine change for this project follows these rules. Any rule that can't be met is a
stop-and-ask, not a judgement call.

**Code**
1. **New files only for landline logic.** `internal/landline/*` plus new `cmd/server/landline_*.go` files.
   - Existing files get only the minimal wiring needed to plug the module in:
     - register the new routes, under their own `/api/v1/landline/` prefix
     - start the landline manager after the existing startup has finished
   - Each wiring change is a few lines, reviewed line by line.
2. **No edits to the WhatsApp call or messaging paths.** That means `session.go`, `callregistry.go`, `callrouting.go`, `bridge.go`, `whatsapp.go`, `messaging.go`, `internal/voip/**` and `internal/wa/**` aren't changed. `internal/agent/gemini_live.go` isn't changed either. If landline needs different Gemini behaviour (e.g. a different sample rate), resampling happens in the landline module around the unchanged agent.
3. **Off by default.**
   - A new env var `LANDLINE_ENABLED` defaults to **false**.
   - While it's false, the landline manager doesn't start, no SIP connection is opened, and the landline routes return 404.
   - The engine binary with landline compiled in must then behave **exactly** like today's binary. A dedicated test checks that startup, routes and goroutine count match with the flag off.
4. **Isolation from failures.**
   - The landline manager runs in its own goroutines with `recover()` at every entry point (SIP handlers, media loops, watchdog), so a landline panic is logged and contained, never crashing the process.
   - Network calls to the PBX and Supabase use timeouts and contexts.
   - Landline holds no lock shared with the WhatsApp code, which uses its own mutexes.
5. **Resource limits.**
   - Landline caps total concurrent landline calls server-wide (env `LANDLINE_MAX_CALLS_TOTAL`, default 10) on top of each line's max.
   - It pins Pion's UDP ports to a narrow configured range.
   - It logs memory and goroutine counts per call in debug mode.
   - The server has ~2 GB free (7 GB total, ~5 GB used), so load is tested before going live (step 8 below).
6. **Platform isolation.** Landline routes accept only the **global** platform API key. Events go to the global outbox only. Nothing in the `local` (wacaller) platform's code, data or webhooks is touched.
7. **Dependencies.**
   - New Go modules (e.g. `sipgo`) are pinned to exact, reviewed versions and checked for licence and known vulnerabilities (`govulncheck`).
   - `go.mod` changes are additions only: no upgrades of existing dependencies (whatsmeow, pion, etc.) as part of this work.

**Testing before any deploy**
8. All of the following must pass:
   - existing Go tests unchanged: `go test ./...` and `go test -race ./...`
   - `go vet` and `govulncheck`
   - the new landline unit tests
   - a local integration test against Asterisk in Docker
   - a **load test**: N simultaneous landline calls plus simulated WhatsApp traffic, checking CPU and memory headroom on a machine the size of the production server
   - with `LANDLINE_ENABLED=false`, a **regression smoke test of WhatsApp** on a staging engine: pairing, inbound call answered by the AI, outbound/campaign call, auto-callback, message send/receive, recording and webhooks for both platforms

**Deploying (Phase 0 spike and production)**
9. The **Phase 0 spike runs as a separate process**: its own binary, systemd unit and port, and its own test extension. It **never** runs inside the production engine. Production isn't touched until the spike passes and the code has been reviewed.
10. Production rollout, in this order:
    - Build on the server from a tagged commit, and **keep the previous binary** next to it (`buildstart-calling-agent.prev`) for a one-command rollback.
    - Deploy first with `LANDLINE_ENABLED=false` and verify WhatsApp for both platforms for at least 24 hours.
    - Then turn the flag on, restart at a low-traffic time, and enable a single test landline account first.
11. **Restart impact:** a restart drops calls in progress (true today as well). Restarts are done in a quiet window, the WhatsApp sessions are checked after every restart (all paired sessions back to `connected`), and calls in progress are checked through `/api/v1/calls` before restarting.
12. **Rollback:**
    - set `LANDLINE_ENABLED=false` and restart (landline off, everything else as before), or
    - restore the previous binary and restart.

    Both are documented in the engine README and tested once before go-live.
13. Engine changes follow the repo's `AGENTS.md` workflow: commit to GitHub → sync to the server → build with Go → `systemctl restart buildstart-calling-agent.service`. Always done by a person on the plan's checklist, never by an automated deploy.

## 8. What local users see (only when `market='local'`)

`AuthProvider` loads `workspace.market`. For local workspaces it also loads `local_state()` instead of `wallet_balance`. The global
branch of every component below stays as it is today.

| Place | Global (unchanged) | Local |
|---|---|---|
| Top bar pill (`CreditsPill`) | credits | **Minutes left / contacts left**, cycle end date; a popover with WhatsApp/landline split |
| Dashboard widget | Credits | **Usage this cycle**: minutes (WhatsApp, landline if included, total / limit / remaining) and contacts (used / limit / remaining), days left |
| Usage page | credit history | Cycle summary + per-cycle history, minutes by channel, contacts list for the cycle |
| Billing page | Stripe plans, top-ups | Package name and limits, cycle dates, "Your package is managed by BuildStart. Contact us to renew or change it." No Stripe UI |
| Banners and modal (`AccountGuards`) | low or out of credits | Cycle ends in 3 days or 1 day; cycle ended (agents paused); minutes used up (calling stopped); contact limit reached (new contacts not answered) |
| Campaign editor estimate | credits | Estimated minutes vs minutes remaining |
| Agents page pause labels | existing | + "Package ended", "Minutes used up" |
| Settings → Delete workspace text | mentions credits | Wording without credits |
| Next renewal date (everywhere usage is shown) | n/a | "Renews on 7 Jan" (agents pause at 00:00 that day unless renewed, D22), plus the minutes and contacts the superadmin added this cycle (D14), shown as "+60 min added, expires 7 Jan" (D24) |
| Dashboard, landline packages only | n/a | "Your landline" card: **the landline number (Caller ID)**, status, max calls at the same time, and the agent answering it, with **Change** (D26) |
| Inbox, contact-limit conversations | n/a | Flag "Contact limit reached: answered with the limit message" (D14) |
| Settings | n/a | "Chats are kept for 90 days" (D15) |

---

## 9. Superadmin dashboard

### 9.1 Users tab
- A market badge and filter (Global / Local) and a **Create local account** button (only when `feature_flags.local_market` is on).
- The account drawer gains a **Local** panel:
  - package, current cycle with live usage, and the next scheduled cycle
  - **Renew**
  - **Add minutes** / **Add contacts** (Section 5.5)
  - **Edit this cycle's limits**
  - cycle and payment history
  - **Reset password**
  - **Landline lines**
  - **Switch market**

### 9.2 Create local account (`admin-api create_local_account`)
**Inputs:**
- owner name and email
- password: typed, or generated (≥ 12 characters); shown once to the admin
- business name, country (default LK), timezone (Asia/Colombo), currency (LKR), locale (default `si-LK`, D20)
- package. The first cycle starts **today** and the first renewal day is 30 days later (D16).
- optional payment record
- **If the chosen package allows landline (D19)**, the form shows a "Landline" section with four required fields:
  - **Extension**
  - **SIP password** (write-only, never shown again)
  - **Caller ID customers see**
  - **Max calls at the same time** (1–10)

  Everything else comes from the shared Cloud Telecom settings (D21). The section is hidden for packages without landline.

**Server steps:**
1. Validate the inputs, check the flag, and check the email isn't already used.
2. `auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { market: 'local', created_by_admin }, user_metadata: { full_name } })`. Because `email_confirm` is true, no verification email is sent, and nothing forces a password change (D10).
3. The trigger creates the profile, workspace (`market='local'`) and owner membership, with no credit lots.
4. Set the workspace fields and `local_start_cycle(…)`. If landline is included, insert the single `landline_lines` row with the password encrypted and `agent_id` empty until the first agent is created, then tell the engine to reload.
5. Audit (no password in the log) and return the workspace id.
6. If any step fails, roll back by deleting the auth user (the workspace cascades), so no half-created accounts are left behind.

**Landline later:** if an account moves to a package with landline, the drawer's **Landline** panel asks for the same four fields. If it moves to a package without landline, the line is turned off (kept, not deleted, so switching back is quick). Changing the extension or password triggers an engine reload and a re-registration.

The account then signs in at buildstart.io with email and password straight away. The admin, or the customer, sets up the agent through the normal
orchestrator flow. Google sign-in with the same email later links to the same account (GoTrue identity linking).

### 9.3 Local packages tab
CRUD over `plans where market='local'` with the fields in Section 4. Validation and audit are the same as for global plans.

### 9.4 Switch market (`admin-api set_market`)
- **Global → local:**
  - refuse while a Stripe subscription is active (it must be cancelled first)
  - expire remaining credit lots (a ledger note keeps the history)
  - start a local cycle on the chosen package and recompile the agents
- **Local → global:**
  - end the active and scheduled cycles
  - start the global Free credit period (`start_plan_period(free)`)
  - turn the account's landline lines off (the engine drops them on the next fetch) and clear quota pauses
- Both directions need a typed confirmation and a reason, are audited, and notify the owner.

### 9.5 Overview
New tiles: local accounts, cycles ending in the next 7 days, accounts waiting for renewal, landline lines with errors.

---

## 10. Security review

| Risk | Control |
|---|---|
| A user makes their account local to avoid paying | `market` isn't in client grants; a trigger blocks non-service-role updates; sign-up can't set app metadata; only `admin-api` (platform admin + MFA) can change it; audited. |
| A user picks a local package or reads its prices | RLS hides local plans from anonymous visitors and other accounts; `billing` rejects local plan ids; public pricing filters `market='global'`. |
| Usage counted wrong or exceeded under concurrency | Counters change only inside Postgres functions with advisory locks; recording is idempotent on `call_id`; claims are unique on `(cycle_id, contact_id)`. |
| Local accounts accidentally use or create credits | `consume_credits` forces free for local; credit cron jobs and pausing skip local; no Stripe paths. |
| Landline passwords leak | AES-256-GCM at rest with the key outside the database and repo; column never granted; never returned by list APIs; sent only engine-to-Supabase over HTTPS + HMAC; memory only in the engine; never logged; `Cache-Control: no-store` on the engine-landline response; changes audited without the secret. |
| Abuse of the engine landline API | Global API key only; per-line capacity; Sri Lankan routes and concurrency limited **at the PBX** (ask Cloud Telecom to restrict each extension); maximum call length; no automatic redial. |
| Landline used without entitlement | Entitlement checked by `engine-landline` and again per call in the engine (Section 7.4). |
| Owner changes more than the landline agent | `set_landline_agent` is the only owner write: it checks owner/admin membership and that the agent is in the same workspace, and updates `agent_id` only. `my_landline` exposes caller ID, status, max calls and agent, never the extension password (D26). |
| Admin-created passwords | Set by the admin, shown once, never stored in plain text by us (GoTrue hashes them); "Reset password" in the drawer; recommend customers change it in Settings (optional, not forced). |
| Superadmin mistakes | Typed confirmations for market switch, renew and delete; full audit; feature flags for staged rollout. |
| Cross-account data | Unchanged: every table is workspace-scoped with RLS; new tables follow the same pattern and are covered by `rls.test.sql`. |

---

## 11. Change list by file

**Database (one new additive migration, e.g. `20261207000023_local_market.sql`):**
- `workspaces.market`, `plans.market`, `calls.channel`, `campaigns.channel`
- extended check constraints: `agents.pause_reason` + `cycle_ended`; `campaigns.pause_reason` + `cycle_ended`, `minutes_exhausted`
- the `market` guard trigger and the plans RLS policy change
- `local_cycles`, `local_cycle_contacts`, `local_call_usage`, `landline_lines`, view `my_local_cycle`
- functions from Section 5.2, plus `local_apply_chat_retention()`
- `handle_new_user()` local branch; `market='global'` filters in `run_free_plan_cycles`, `expire_lots`, `credit_reminders`, `can_buy_topup`
- `consume_credits` forced free for local
- seed local packages (inactive), `platform_settings.landline`, flags `local_market`/`landline` = false
- cron `bs-local-cycles` (every minute) and `bs-local-retention` (nightly)
- round 2 additions:
  - `local_cycle_adjustments` and `local_cycles.extra_call_seconds` / `extra_contacts` with `local_add_allowance()`
  - `local_limit_notices`
  - `landline_lines unique (workspace_id)`
  - `create_agent` sets `si-LK` for local workspaces
  - `platform_settings.landline` seeded with the Cloud Telecom values (D21)
  - cycle length in days (30)
- round 3 additions:
  - renewal end = 00:00 Asia/Colombo on R + 31 days (D22)
  - member view `my_landline` (caller ID, status, max calls, agent; no password)
  - member RPC `set_landline_agent(agent_id)` (D26)

**Edge Functions:**
- new `_shared/entitlements.ts`, new `local-cycles`, new `engine-landline`, new `_shared/landline-crypto.ts`
- `admin-api`: create_local_account (with the four landline fields), renew_cycle, add_allowance (minutes/contacts), edit_cycle_limits, set_market, reset_password, landline line set/test/reload, package validation
- `_shared/fixed-messages.ts`: new `contact_limit` message (translated per agent at compile time)
- every `hasCredits` call site → `gate()`: messaging-worker, orchestrator-chat, playground-chat, voice-preview, agent-control, campaign-manage, campaign-dispatcher
- local branch in `chargeUsage` / `syncCreditPause`
- contact claims in messaging-worker, inbox-send, campaign-dispatcher and campaign-results
- `engine-webhook`: channel, `local_record_call`, threshold pushes
- `compiler.engineConfig` gets the remaining-minutes cap
- campaign-manage and campaign-dispatcher: landline channel and minute estimates
- `billing` refuses local; `recording-proxy` handles landline recordings
- `_shared/engine.ts`: landline client methods

**Frontend:**
- `AuthProvider` (market + local state)
- Dashboard "Your landline" card (Caller ID, status, max calls, agent with Change) for landline packages (D26)
- CreditsPill, DashboardPage, UsagePage, BillingPage, AccountGuards, CampaignEditor, AgentsPage, Calls page, Connect page and Settings (local branches only)
- admin: Users drawer, Create local account dialog, Local packages tab, Overview tiles, landline lines panel
- `usePublicPricing` and `plugins/site.ts` filter `market=global`

**Engine (Go):**
- `internal/landline` (SIP user agent, Pion media, G.711, resampling, pool, watchdog)
- ~~shared call-pipeline helpers pulled out of `session.go`~~ **superseded by D28:** no changes to `session.go` or any WhatsApp path. The landline call wiring lives in new files (Section 7.2 item 5, Section 7.6). Existing files get only route registration and a flag-guarded startup hook.
- `LANDLINE_ENABLED` (default false) and `LANDLINE_MAX_CALLS_TOTAL` env vars; flag-off parity test; README rollback steps
- landline HTTP routes
- config fetch from `engine-landline`
- recording endpoint
- tests

---

## 12. Testing (global must not change)

1. **Global regression (must pass unchanged):**
   - the existing pgTAP suites `credits`, `account_lifecycle`, `rls`, `admin_campaigns`, `bookings`, `knowledge`
   - Deno `_test.ts` files and the Go test suite
   - plus new tests that prove, for a **global** workspace:
     - sign-up still creates a Free credit period
     - `gate()` equals `hasCredits()` at every threshold
     - `consume_credits` still debits
     - the pricing and billing responses are unchanged
2. **New pgTAP `local_market.test.sql`:**
   - the app-metadata local path creates no credit lots
   - authenticated users can't update `market` (both the grant and the trigger)
   - local plans are hidden from anonymous visitors and other accounts
   - `local_claim_contact`: first time / repeat / limit / new cycle
  - the fixed limit message is sent once per contact per cycle and never counted
  - `local_add_allowance` raises the remaining minutes and contacts and lifts blocks; negative corrections
  - renewal starts today and ends at 00:00 Asia/Colombo on today + 31 days (7 December ⇒ 7 January, D22), and resets counters and extras (extras expire with the cycle, D24)
  - `set_landline_agent` lets the owner pick only their own workspace's agent and change nothing else; `my_landline` never exposes the password
  - landline concurrency is checked only for landline calls; WhatsApp calls have no new concurrency check (D25)
  - the chat retention job deletes local messages and media older than 90 days and never touches global
  - a local `create_agent` gets `si-LK`; a global one still gets `en-US`
  - only one landline row per workspace
   - `local_record_call`: idempotent, rounding, landline excluded without the package
   - cycle roll-over: scheduled → active, active → ended
   - `consume_credits` is free for local
   - credit cron jobs skip local
   - `landline_lines.password_enc` is unreadable by clients
3. **Deno unit tests:** `entitlements.gate` matrix, landline AES-GCM round trip and tamper detection, `engine-landline` HMAC and entitlement filtering.
4. **Go unit tests:** G.711 codecs (known vectors), resampler, line pool capacity under concurrency, SIP response mapping, watchdog. Run integration tests against
   a local Asterisk in Docker (WebRTC/WSS enabled) in CI.
5. **End-to-end on production with flags on for one test account:**
   - create a local account, log in without verification
   - set up the agent, connect WhatsApp
   - contacts and minutes counting, limit behaviour
   - renewal-day pause and renew/resume
   - switch market both ways
   - landline: inbound, outbound, both-way audio, caller ID, recording, transcript, minutes in the pool, line test, **calls just ring when minutes are used up or the cycle ended (D18)**, 486 only when the line is full, and only `+94` numbers can be dialled
  - Sinhala by default for the calling and messaging agents; the orchestrator in English and switching on request (D20)
   - the guide's Section 11 checklist adapted to the engine

---

## 13. Phases and estimate

| Phase | Content | Estimate |
|---|---|---|
| 0. Landline spike | Engine-only prototype: REGISTER over WSS to pbx01, place and receive one call with Pion (G.711, DTLS-SRTP, ICE from the Hetzner host), two-way audio into Gemini Live. **Go/no-go gate** for Phase 5 (UDP media from the server is the main unknown). | 3–4 days |
| 1. Market foundation | Columns, guard trigger, plans RLS and pricing filter, `handle_new_user` branch, credit-function filters, flags, `create_local_account`, `set_market`, reset password, Local packages tab | 4–5 days |
| 2. Quota engine | Cycles, claims, call recording, `gate()` at all 12 sites, `chargeUsage` branch, renewal cron and pause/resume, notifications, chat retention, threshold engine pushes; round 2: manual minutes/contacts, fixed limit message, Sinhala defaults | 6–8 days |
| 3. User-facing UI | Local branches of the pill, dashboard, usage, billing, banners, campaign estimate, labels | 3–4 days |
| 4. Superadmin UI | Users drawer local panel, renew/payments/history, add minutes/contacts with history, edit cycle limits, landline fields in the create form and drawer, overview tiles | 3–4 days |
| 5. Landline production | Engine module + pipeline refactor (**updated by D28: no refactor; new files only, Section 7.6**), `engine-landline`, crypto, line CRUD/test UI, campaigns channel, calls UI, recordings; plus the Section 7.6 safety work (flag-off parity test, load test, staging WhatsApp regression, staged rollout with 24 h flag-off soak) | 12–16 days |
| 6. Hardening and rollout | Full regression, security review of the diff, E2E on production with flags on for a test account, docs | 3–4 days |

Total: about **6–8 weeks** for one developer. The round 2 answers add about a day to Phase 2. Landline gets slightly simpler (one line per account, fixed PBX settings), so the overall range is unchanged. The Go safety work (D28, Section 7.6) adds about 2 days to Phase 5, which puts the total at the upper end: about **7–8 weeks**. Phases 1–4 (local accounts without landline) can ship on their own after about 3.5 weeks.
Landline follows once the Phase 0 spike passes.

**Deployment order for each phase:**
1. Additive migration, with flags off.
2. Edge Functions.
3. Frontend.
4. Engine.
5. Turn the flags on for a test account, then turn them on generally.

Rollback is a flag flip. The new columns and tables are inert while the flags are off.

---

## 14. Open questions to confirm before building

**Round 1 (answered 7 December 2026, see D13–D21 in Section 0).** Kept here for reference, with the answers:

| # | Question | Answer |
|---|---|---|
| 1 | Call rounding | By the second (D13) |
| 2 | Contacts at the limit | Send one fixed message; superadmin can add contacts and minutes manually (D14) |
| 3 | Chat retention | Delete after 90 days (D15) |
| 4 | Renewal timing | Pause on the renewal day; renewal starts that day, next renewal 30 days later (D16) |
| 5 | Lapsed cycle | Previews and playground stop too (D17) |
| 6 | Landline when blocked | Don't answer, just let it ring; package-gated landline fields at account creation (D18, D19) |
| 7 | Lines per account | One line, up to "Max calls at the same time" calls (D19) |
| 8 | Language | Agents Sinhala, orchestrator English and switches on request (D20) |
| 9 | Cloud Telecom | Shared settings received (D21); each landline customer gets their own Cloud Telecom account |

**Round 2 (answered 7 December 2026, see D22–D26 in Section 0):**

| # | Question | Answer |
|---|---|---|
| 1 | Renewal boundary | Pause at 00:00 Sri Lanka time on the 7th for a cycle renewed on 7 December (D22) |
| 2 | Fixed limit message text | Confirmed (D23) |
| 3 | Added minutes and contacts | Expire at the end of the cycle (D24) |
| 4 | Line full | Busy tone; the concurrency limit applies to landline only, WhatsApp calls are unlimited (D25) |
| 5 | Landline agent | First agent by default, the owner can change it; show the landline number (Caller ID) on the owner's dashboard (D26) |

**Round 3 (answered 7 December 2026, see D27–D28):**

| # | Question | Answer |
|---|---|---|
| 1 | Renewal in 30/31-day months | Always 31 days later (D27) |
| — | Go server | Be extremely careful, don't break anything: Section 7.6 safety rules (D28) |

No open questions remain. The plan is ready for review and a go-ahead to start Phase 0.

The round 3 question below is kept unchanged for the record.

**Round 3: one point left to confirm** (the plan uses the first option until told otherwise):
1. **Renewal date in months with 30 or 31 days.** D22 gives 7 December ⇒ 7 January. As a fixed rule ("renewal day + 31 days") that also gives 1 April ⇒ **2 May** and 1 February ⇒ **4 March**. The alternative is "**same date next month**" (1 April ⇒ 1 May, 1 February ⇒ 1 March; for the 29th–31st, the last day of a shorter month). Which one?

The round 2 questions below are kept unchanged for the record.

**Round 2: small points left to confirm** (the plan uses the stated default until told otherwise):
1. **Renewal boundary:** for a cycle renewed on 7 December, agents pause at 00:00 on **6 January** (30 days later). Or should it be 7 January?
2. **Fixed limit message text:** default "Thanks for your message. We'll get back to you soon.", sent in the agent's language. OK, or different wording?
3. **Added minutes or contacts:** they expire at the end of the current cycle (default). Or should they carry over?
4. **Line full:** when all of "Max calls at the same time" are in use, callers get a normal busy tone (486, default). Or should those calls also just ring?
5. **Several agents in one local account:** the landline is linked to the first agent created by default, and the superadmin can change it. OK?

The original round 1 questions below are kept unchanged for the record.

1. **Call rounding:** count each call by the second (500 min = 30,000 s), or round each call up to a whole minute (telco style)?
   The plan makes it a per-package setting. Which default?
2. **Contacts while the limit is reached:** the plan leaves new contacts unanswered and flags them in the inbox. Alternatively, send one fixed
   "we'll get back to you" message (that would itself be a send). Which?
3. **Chat retention:** delete local chat messages older than 90 days (configurable per package), or just guarantee they're kept
   *at least* 90 days and never delete them?
4. **Renewal-day timing:** pause at 00:00 Sri Lanka time on the renewal day, as planned? And should early renewals start
   when the current cycle ends (planned default) or immediately?
5. **During a lapsed cycle:** the plan also blocks the playground, document upload and voice previews (they use AI). Is that OK,
   or should previews stay available while a cycle has lapsed?
6. **Landline when blocked:** answer with 486 Busy (planned), or play a short recorded message first? And does landline need
   auto-callback for missed calls like WhatsApp?
7. **Landline lines per account:** can one account have several extensions (e.g. separate inbound and outbound lines), and does
   each line belong to one agent? The plan supports several lines, each assigned to one agent.
8. **Local currency and display:** LKR for local packages and payment records. Should local accounts default to English, or
   should Sinhala/Tamil be the default agent language for local?
9. **Cloud Telecom:** confirm a server (not a browser) may register the extensions, the concurrency and route limits per extension,
   and whether they provide TURN if the server's UDP media needs it.
