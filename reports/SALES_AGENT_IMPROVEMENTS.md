# Sales Agent — Implementation Plan

> Status: **plan only, nothing implemented yet.** Written 11 Dec 2026.
> Background and reasoning: `reports/CALLING_AGENT_ARCHITECTURE.md` → "Sales (Order) calling agent - Proposed architecture" (Step 1).

---

## 1. What we are building

A new **Sales Agent** type that replaces **Inquiry Agent** on the "create an agent" screen.

**What the Sales Agent must do.** It is a pitching agent, not a convincing agent and not an order-taker:

- Most people don't call to buy. They call **to get an idea**.
- So the agent **talks with them and finds out why they need the product**: their situation and their problem.
- Then it **pitches exactly to that point**: only the one or two benefits that solve *their* problem, in their words.
- **Different customers have different problems**, so the pitch differs per caller. The same question
  ("how much is it?") from a job-holder, a shop owner and a sceptical caller gets three different follow-ups.
- When they're ready, it gives one clear next step. When they're not, it leaves the door open politely.

**How (Step 1 from the architecture doc):**
1. A **sales prompt**: a new agent behaviour with a discover → match → pitch → objection → next-step flow.
2. A **sales playbook** for each agent: customer types, their problems, what to pitch to each, objections and answers,
   proof and the next step. The AI drafts it from the owner's info and the owner reviews it.

### In scope
- Sales Agent type (database, edge functions, prompts, setup UI).
- Sales playbook: data, AI draft, review/edit section in setup, compiled into the prompt.
- Sales behaviour on **calls and WhatsApp** (the Test page uses the WhatsApp prompt, so both are needed).
- Leads that record *why* someone was interested or didn't buy (customer type, problem, objection).

### Out of scope (kept for later)
- **No engine / architecture change.** Same Go engine, same Gemini 4 Live, same call flow.
- No caller memory across calls, no automatic WhatsApp follow-up, no live "sales coach" (Steps 2-3).

### Must stay untouched
- **Booking Agent and Order Agent**: their compiled prompts, tools, setup screens and behaviour must be
  **byte-for-byte identical** before and after this work (verified automatically, see §9).
- **Existing Inquiry agents** keep working exactly as now (1 live today). Inquiry is only removed from
  the "create" screen; the backend keeps supporting it.

---

## 2. Before and after

```text
  TODAY (create-agent screen)                    AFTER
  ┌───────────────┐ ┌───────────────┐ ┌──────────────┐     ┌───────────────┐ ┌───────────────┐ ┌──────────────┐
  │ Booking Agent │ │ Inquiry Agent │ │ Order Agent  │     │ Booking Agent │ │  Sales Agent  │ │ Order Agent  │
  │ (unchanged)   │ │ answers +     │ │ (unchanged)  │ ──> │ (unchanged)   │ │ understands + │ │ (unchanged)  │
  │               │ │ leads         │ │              │     │               │ │ pitches       │ │              │
  └───────────────┘ └───────────────┘ └──────────────┘     └───────────────┘ └───────────────┘ └──────────────┘
```

| | Inquiry Agent (today) | Sales Agent (new) |
|---|---|---|
| Job | Answer questions, collect a lead | Understand the caller, pitch what fits them, guide to a next step |
| First reply to "how much?" | The price | The price **+ one question about their situation** |
| Knowledge | Products, prices, FAQs | Same **+ sales playbook** (customer types, problems, pitches, objections) |
| Pitch | None | 1-2 points matched to *this* caller's problem |
| Objections | Not handled | Acknowledge → answer from playbook → check (max 2 tries) |
| Lead record | Intent + summary | + customer type, main problem, objection, stage reached, next step |

---

## 3. How a Sales Agent call will flow

```text
   ┌──────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐   ┌──────────────┐   ┌───────────┐
   │ 1. ANSWER│──>│ 2. DISCOVER│──>│ 3. MATCH   │──>│ 4. PITCH   │──>│ 5. OBJECTION │──>│ 6. NEXT   │
   │ their    │   │ one easy   │   │ silently   │   │ 1-2 points │   │ acknowledge, │   │ STEP      │
   │ first    │   │ question   │   │ pick the   │   │ for THEIR  │   │ answer from  │   │ ready: how│
   │ question │   │ about their│   │ closest    │   │ problem,   │   │ playbook,    │   │ to buy    │
   │ briefly  │   │ situation  │   │ customer   │   │ in their   │   │ check        │   │ not ready:│
   │          │   │            │   │ type       │   │ words      │   │ (max 2 tries)│   │ WhatsApp /│
   └──────────┘   └─────┬──────┘   └─────┬──────┘   └────────────┘   └──────────────┘   │ callback  │
                        ▲                │ not clear yet                                └─────┬─────┘
                        └────────────────┘ (max 3 questions before pitching)                  ▼
                                                                         capture_lead: customer type,
                                                                         problem, objection, stage
```

**Example** (eExpertz course). The real call would be in Sinhala; it's shown in English here:

```text
Caller : How much is the course?
Agent  : It's 4,900 right now with the current offer. Are you looking at this as a side income,
         or do you already sell something?
Caller : I have a small phone accessories shop.
Agent  : Nice. Then the big part for you is buying stock directly from China, so you pay less and
         keep more on each sale. Where do you buy your stock now?
Caller : From a wholesaler in Colombo. But I'm not sure, there are lots of scams online.
Agent  : Fair, a lot of people worry about that. We run our own Alibaba businesses and teach from that,
         and you get support on WhatsApp after you join. Would it help if I send the details on
         WhatsApp so you can look at them first?
```

Another caller asking the same first question ("I work 9 to 5") would hear about self-paced videos and
starting small from home instead.

---

## 4. The sales playbook

### 4.1 What it contains (`agent_blueprints.blueprint.sales_playbook`, JSON)

```text
sales_playbook
├── customer_types[]        (2-5)   who they are, their problems, what to pitch to them
│     ├── name                      "Shop owner"
│     ├── how_to_spot               "already sells something; mentions stock, suppliers, margins"
│     ├── problems[]                "supplier prices too high", "low margins"
│     └── pitch_points[]            "import directly from China", "compare suppliers"   (max 3)
├── discovery_questions[]   (2-5)   "What made you look into this?", "Do you sell anything now?"
├── objections[]            (2-8)   { objection: "Too expensive", answer: "…" }
├── proof[]                         only real facts the owner gave (students, results, testimonials)
├── offer                           only if the owner stated one, else null
├── next_step                       { action: pay | order | visit | demo | callback, how: "…" }
├── never_say[]                     "don't promise earnings", "no discounts beyond the listed offer"
└── meta                            { status: draft | approved, generated_at, edited_at, source_hash }
```

A rendered example for eExpertz is in `CALLING_AGENT_ARCHITECTURE.md` (S4).

### 4.2 How it gets created (owners won't write it themselves)

```text
  Onboarding chat (Build page)            Playbook writer                    Owner
  ┌─────────────────────────────┐        ┌─────────────────────────────┐    ┌──────────────────────────┐
  │ orchestrator.type.sales asks│        │ Gemini 3 Flash, one call    │    │ "Sales playbook" section │
  │ 2-3 sales questions within  │ ─────> │ input: business info,       │──> │ in the blueprint panel:  │
  │ the normal question budget: │ finish │ catalog, FAQs, documents,   │    │ edit, delete, add,       │
  │ - who usually buys?         │ onbo-  │ owner's sales answers       │    │ "Regenerate", "Approve"  │
  │ - why do they buy / what    │ arding │ output: playbook JSON       │    └────────────┬─────────────┘
  │   problem does it solve?    │        │ (validated, see 4.3)        │                 │
  │ - what do people hesitate   │        └─────────────────────────────┘                 ▼
  │   about?                    │                                          compiled into the calling
  └─────────────────────────────┘                                          + WhatsApp prompts
```

- **Auto-draft:** when onboarding finishes for a sales agent, the writer drafts the playbook automatically.
- **Regenerate:** a button in the section (charged to orchestrator credits, rate-limited like previews).
- **Edits by the owner** are locked (the same lock mechanism the blueprint already uses), so a later
  regenerate never overwrites them.
- **Works before approval:** a draft is still used (better than nothing), but readiness shows
  "Review your sales playbook" until approved.
- **Stale warning:** if business info, catalog or FAQs change a lot (`source_hash`), show
  "Your products changed; regenerate the playbook?" No automatic overwrite.

### 4.3 Truthfulness checks on the generated playbook
- **Customer types, problems and objections** may be *inferred* (that's the point), but **proof, offer,
  prices, numbers and deadlines** must come from the owner's data.
- **Same rule the campaign writer already uses:** every number in `proof`, `offer` and `next_step` must appear in
  the source text, otherwise that item is dropped.
- **Size limits** (max items and characters) keep the prompt block under about 3,000 characters.

---

## 5. Prompt design

### 5.1 New templates
| Template | Purpose |
|---|---|
| `calling.type.sales` | Objective + the 6-stage call flow (§3) |
| `messaging.type.sales` | Same flow adapted for WhatsApp chat (and the Test page) |
| `orchestrator.type.sales` | Onboarding priorities for sales agents (what to ask the owner) |
| `generate.sales_playbook` | The playbook writer's instructions + JSON shape |

**Draft of `calling.type.sales`** (to be refined during the build and tested with probe calls):

```text
Your main job is to understand why each caller is interested and show them how {{business_name}}
solves their own problem, then help them take the next step when they are ready. Most callers are only
exploring: never treat a call as a hard sell.
---
1. Answer their first question in one short sentence (give the price if they ask).
2. Then ask one easy question about their situation (use the discovery questions). Ask at most three
   questions before you pitch.
3. Quietly match them to the closest customer type in the sales playbook. Don't say the type out loud.
4. Pitch only one or two points for that type, linked to what they told you, one point per turn.
   Never list all features.
5. If they hesitate: acknowledge it, answer from the playbook, then check how that sounds. Try at most
   twice on the same doubt.
6. Ready: give the next step clearly ({{next_step_label}}). Not ready: offer to send the details on
   WhatsApp or to call back, and respect a no.
7. Before ending, call capture_lead with the customer type, their main problem, any objection, how far
   you got, and the agreed next step.
```

### 5.2 Changes to shared templates (sales-only, invisible to other types)
`calling.base` and `messaging.base` get new versions where the sales text sits inside
`{{#is_sales}}…{{/is_sales}}` blocks. For booking/order/inquiry agents these blocks render to nothing
and the output stays identical.

| Today (all agents) | Sales agents only |
|---|---|
| "never pushy, theatrical or salesy" | "persuasive but honest; never pushy" |
| "Answer only what was asked… offer more only if they want it" (spoken-style block) | "Answer what was asked in a sentence, then connect it to their situation or ask one question" |
| (no playbook) | `SALES PLAYBOOK` block after the business information |

The spoken-style rule is in code (`spoken-style.ts`), so `spokenStyleBlock()` gets a `sales` option.
The default output (non-sales) is unchanged.

### 5.3 Tools
- Sales agents get the **base tools** (same set as inquiry today): `search_knowledge`, `capture_lead`,
  `handoff_to_human`, `mark_do_not_contact`, `schedule_callback`, plus the call-only ones. No
  booking/order tools in this version.
- **Sales-only `capture_lead` description** tells the model to fill `details` with `customer_type`,
  `main_problem`, `objection`, `stage_reached`, `next_step`. Tool declarations for the other types are
  unchanged. No database change needed (`leads.details` is already JSON).
- New lead intents used by sales: `ready_to_buy`, `interested`, `not_now`.

---

## 6. Changes by area (file list)

### Database (one migration, `supabase3` only)
- `agents.type` check constraint: add `'sales'`.
- `public.create_agent(p_type)`: accept `'sales'`.
- Insert templates: `calling.type.sales`, `messaging.type.sales`, `orchestrator.type.sales`,
  `generate.sales_playbook`, new versions of `calling.base` and `messaging.base` (sales blocks only).

### Edge functions (`supabase/functions`)
| File | Change |
|---|---|
| `_shared/blueprint.ts` | `AgentType` + `"sales"`; `REQUIREMENTS.sales` (business, offerings, playbook reviewed, next step, handoff); playbook in `compactBlueprint` |
| `_shared/sales-playbook.ts` (new) | Types, validation (numbers must be in source), size limits, render to prompt block |
| `_shared/compiler.ts` | `is_sales`, `sales_playbook_block`, `next_step_label`, catalog heading "Products & services" for sales |
| `_shared/spoken-style.ts` | `sales` option for the "answer only what was asked" rule |
| `_shared/runtime-tools.ts` | `sales` → base tools; sales `capture_lead` description |
| `_shared/orchestrator-tools.ts` | type union + playbook draft on `finish_onboarding` for sales |
| `orchestrator-chat/index.ts` | `TYPE_LABEL.sales = "Sales Agent"` |
| playbook generate action (new action in an existing function, or a small new function) | Regenerate button: writer call, credits, rate limit |

### Frontend (`frontend/src`)
| File | Change |
|---|---|
| `pages/app/NewAgentPage.tsx` | Replace the Inquiry card with **Sales Agent**: "Understands each caller and pitches what fits them." Examples: Courses & coaching, Real estate & vehicles, Services & agencies |
| `app/nav.ts` | `AgentType` + `"sales"`; Leads page visible for inquiry **or** sales agents |
| `features/knowledge/useAgentKnowledge.ts`, `features/agents/useAgents.ts` | Type union |
| `features/blueprint/BlueprintPanel.tsx`, `sections.tsx` | New **Sales playbook** section (sales only): customer types, questions, objections, proof, next step; edit / regenerate / approve |
| Leads page | Show customer type, problem, objection and stage from `details` when present |

### Not touched
Go engine, voice/greeting pipeline, booking and order templates, tools and UI, campaigns,
confirmation calls, billing.

---

## 7. Build order

| Phase | Work | Visible result |
|---|---|---|
| **A. Foundation** | Migration (type + RPC), `AgentType` everywhere, readiness, tool set, Sales card on create screen (inquiry card removed) | You can create a Sales Agent; it behaves like inquiry for now |
| **B. Prompts** | `calling.type.sales`, `messaging.type.sales`, sales blocks in base templates, spoken-style sales option | Sales behaviour on calls and WhatsApp, without a playbook yet |
| **C. Playbook** | Data model, writer + validation, onboarding questions, auto-draft, compile block | Agents pitch per customer type |
| **D. Owner UI** | Sales playbook section (edit / regenerate / approve), Leads page sales details | Owner sees and controls the pitch; sees why people didn't buy |
| **E. Verify + release** | All tests in §9, deploy functions → migration → frontend push | Live |

Rough effort: about 3-4 working days including testing.

---

## 8. Safety and rollback

- **Old template versions stay** in `prompt_templates`; re-activating them rolls back the prompts.
- **Additive only:** a new type value, new templates, new JSON key in the blueprint. No existing column
  or row is changed. Existing inquiry/booking/order agents keep their type.
- **Edge functions** are backed up on the server before deploy (same procedure as the spoken-style change).
- **Frontend:** you commit and push; Vercel deploys. A revert commit removes the Sales card.
- If something goes wrong, sales agents can be paused without affecting any other agent.

---

## 9. How we test it

1. **Untouched guarantee (automated).** Compile every existing booking, order and inquiry agent with
   the new code + templates and compare to today's compiled prompts: they must be **byte-identical**.
   Same for their tool declarations.
2. **Unit tests:** playbook validation (made-up numbers are dropped, size limits hold), readiness for
   sales, prompt rendering with and without a playbook.
3. **Probe calls on Gemini 4 Live** (same server-side probe as the spoken-style work), in Sinhala and
   English, with 4 scripted caller types per test business: job-holder, shop owner, sceptic, "just
   checking the price". Pass criteria:
   - the agent answers first, then asks about the caller's situation;
   - the pitch differs per caller type and matches what they said;
   - no invented numbers, offers or promises;
   - an objection is handled at most twice, then the agent offers a follow-up;
   - `capture_lead` is called with the customer type, problem and objection.
4. **End to end in the app:** create a Sales Agent from scratch, run onboarding, review the playbook,
   test on the Test page, then make a real WhatsApp call.

---

## 10. Decisions needed from you before we start

1. **Existing inquiry agent** (your BuildStart "Inquiry agent", live): keep it as inquiry (recommended),
   or convert it to a sales agent after release? no need of that inquiry agent. remove it. replace it entirely by sales agent
2. **eExpertz test agent** (currently an *order* agent): recreate it as a Sales Agent for testing
   (recommended), or convert its type in place? no need
3. **Sales Agent card wording and examples:** "Understands each caller and pitches what fits them."
   with Courses & coaching / Real estate & vehicles / Services & agencies. OK? yes
4. **Next step options** offered in setup: pay, order, visit, book a demo, callback. Any others for
   local businesses? yes
5. **Persuasion limit:** at most two tries per objection (recommended)? yes
6. **Playbook approval:** let a draft go live before the owner approves it (recommended, with a
   reminder), or block going live until approved? let a draft go live before the owner approves it

---

## 11. Implementation status (built 2026-12-11)

Step 1 (prompt + sales playbook) is built and live on `supabase3`. The engine and architecture are unchanged.

**Decisions as applied**
- Inquiry agent removed. The existing inquiry agent (BuildStart) was converted to `sales` instead of being deleted, so its data, WhatsApp session, leads and history are kept. New agents can be `booking`, `sales` or `order`.
- eExpertz stays an order agent.
- Next steps: pay, order, register, visit, book a demo, call back, details on WhatsApp.
- Each doubt gets at most two tries.
- The AI draft goes live straight away. The owner reviews, edits and approves it in the **Sales playbook** tab.

**What was built**

| Area | Change |
|---|---|
| Database | Migration `20261211000028_sales_agent`: inquiry → sales; type check and `create_agent()` accept `sales`; new templates `calling/messaging/orchestrator.type.sales` and `generate.sales_playbook`; `calling.base` v5, `messaging.base` v2 and `orchestrator.base` v2 with sales-only sections; inquiry templates deactivated. Migration `20261211000029_sales_agent_tuning`: after test calls, the agent waits to propose the next step until it understands the caller, and makes clear the team sends WhatsApp details. |
| Playbook | `_shared/sales-playbook.ts`: shape, limits, number check (an AI line with a number not in the owner's information is dropped), prompt block (max 3,500 characters on calls, 5,000 on WhatsApp). `_shared/sales-playbook-writer.ts`: drafts with `MODELS.writer`. It runs automatically on compile once setup is finished, only when no playbook exists, and at most one try an hour. |
| Edge function | New `sales-playbook` function: `save` (owner edits, locked as "You") and `regenerate` (charged as orchestrator tokens, 5 an hour). |
| Setup chat | New `save_sales_notes` tool, sales agents only: who buys, why, doubts, proof, next step. Sales readiness: basics 20, offerings 20, customers 20, next step 15, doubts 10, handoff 15. |
| Calls / WhatsApp | Sales-only `capture_lead`: intents `ready_to_buy`, `interested`, `not_now`, `question`, `callback`; details `customer_type`, `main_problem`, `objection`, `stage_reached`, `next_step`, `preferred_time`. Sales variant of the "speak like a real person" rule: answer, then link it to their need or ask one question. |
| Frontend | Sales Agent card; Sales playbook tab (view, edit, approve, redraft); "Products & services" label; Leads nav for sales; lead details on the Leads page. |

**Verified**
- Booking and order compiled prompts (calling and messaging) and tool declarations are byte-identical before and after. Checked offline with the real compiler, and on the live database after deploy.
- The booking and order setup-chat prompt is unchanged.
- 36 backend unit tests pass; `deno check` passes on all functions. Frontend typecheck, lint, tests and build pass.
- Gemini 4 Live test calls on the converted agent, four caller types in Sinhala and English (salon, clothing shop, guest house, dental clinic). Each time the agent learned the business, pitched only the fitting plan or feature, handled the doubt and recorded the lead with customer type, problem, doubt and stage.

**Rollback**
- Re-activate the previous template versions (`calling.base` v4, `messaging.base` v1, `orchestrator.base` v1).
- Restore the functions from `/opt/supabase-project3/backups/functions-before-sales-agent.tgz`.
- Converting back to inquiry would need the old type check, the old `create_agent()` and the inquiry templates re-activated.
