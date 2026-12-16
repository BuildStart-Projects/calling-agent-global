# Modular agents and skills: plan

Status: **plan only, nothing is built.** First version 2026-12-13, updated 2026-12-14. Based on the current code and the live supabase3 data.

---

## 1. Short answer

We turn the three fixed agent types (Sales, Booking, Order) into **three skills**. An agent has one **main skill**, which decides the goal and flow of the call. It can also have **helper skills**, which add what she can also do in the same call.

Example: a salon calls its leads with **Sales** as the main skill. When a lead wants to come in, the **Bookings** helper lets her book the slot in the same call. Today a Sales agent can only save the lead for the team.

**Scope of this plan**
- Only the three skills we have today: **Sales, Bookings, Orders**. No new skills, no payment links, no outside connections (Shopify and similar).
- The work is to **modularize them carefully** and keep the structure **easy to extend**. A later skill must be a new folder, with no change to the core.
- **Her current quality must stay.** How she speaks, her pauses, her vocabulary and her Sinhala are not touched (section 6).
- Nobody uses the platform yet, so we don't need a gentle move of existing agents, a fallback to the old type or a feature flag. We rebuild cleanly.

---

## 2. Where we are today

| Part | Today | What has to change |
|---|---|---|
| Agent type | `agents.type` is `sales`, `booking` or `order`, fixed at creation | Replaced by a list of skills with one main skill |
| Tools | `toolsForType()` picks `BOOKING_TOOLS` or `ORDER_TOOLS` by type (`runtime-tools.ts`, `commerce-tools.ts`) | Each skill brings its own tools |
| Calling prompt | `calling.base` + one `calling.type.<type>` block with the goal and steps (`compiler.ts:192`) | Main skill block + short helper blocks |
| Chat prompt | `messaging.base` + `messaging.type.<type>` | Same change as calling |
| Prompt switches | `is_sales`, `has_booking_tools`, `has_order_tools` and the catalogue heading, all set from the type (`compiler.ts:104–144`) | Set from the skills that are on |
| Confirmation calls | For bookings and orders, in `confirmations.ts` | Become part of the Bookings and Orders skills |
| Campaign results | One fixed list (`booked`, `ordered`, `interested`…) for every agent | Each skill adds its own results |
| Details to collect | One list per agent (`collect_fields`) | One list per skill |
| Calling server (Go) | Two fixed lists of tool names decide what she says while a tool runs (`cascade_history.go:118–121`) | Each tool says what kind it is |
| Type checks | In about 24 files, backend and dashboard | Gone at the end |
| Data | `bookings`, `orders`, `leads` are separate tables, linked to the agent | **Nothing to change** |

---

## 3. What a skill is

A skill is one folder that holds everything about it:

| Part | What it is | Bookings example |
|---|---|---|
| **Identity** | Key, name, description, version | `booking`, "Bookings" |
| **Roles** | Can it be main, helper or both | Both |
| **Main block** | Goal and steps of the whole call, when it is the main skill | "Your main job is to book appointments. 1. Find out which service…" |
| **Helper block** | Short "when the customer wants X, do this", when it is a helper | "When the customer wants to book, check free times, offer two…" |
| **Chat blocks** | The same two, for the WhatsApp chat agent | |
| **Tools** | What she can do, each with its kind | `check_availability` (looks up), `create_booking` (action)… |
| **Settings** | With validation | Slot length, gap, notice time, confirmation calls |
| **Required setup** | What must exist before the skill can go live | A bookable service with a duration, weekly booking hours |
| **Details to collect** | Its own list | Name, preferred staff member |
| **Call results** | Results it adds to campaigns and call logs | `booked` |
| **Calls it starts** | Outbound calls that belong to it | Confirmation call the day before |
| **Setup questions** | For the setup chat | "Which services can be booked, and how long does each take?" |
| **Screens** | Its pages in the dashboard | Calendar, booking hours, rules |

### Main and helper

- **Exactly one main skill per agent.** Only its main block says "Your main job is…" and gives the steps, so two skills can never give two goals.
- **Helper skills never take over the call.** They add one short block and their tools. When the helper's part is done (booked, ordered), she goes back to the main flow.
- **Shared rules stay in `calling.base`:** read back before something final, wait for a clear yes, never invent times or prices. Skills don't repeat them.

### The three skills

| Skill | Main | Helper | Tools | Results | Calls it starts |
|---|---|---|---|---|---|
| **Sales** | Yes | **Not at first** | `capture_lead` with the sales fields, and the sales playbook | `interested`, `not_interested` | Campaigns to leads |
| **Bookings** | Yes | Yes | `check_availability`, `create_booking`, `find_my_bookings`, `cancel_booking`, `reschedule_booking` | `booked` | Booking confirmation calls |
| **Orders** | Yes | Yes | `quote_order`, `create_order` | `ordered` | Order confirmation calls |

Sales as a helper would mean "pitch on a booking call". That's a different way of selling and a risk to quality, so it waits until someone needs it.

### Allowed combinations at first

| Main | Helpers |
|---|---|
| Sales | none · Bookings · Orders · Bookings + Orders |
| Bookings | none · Orders |
| Orders | none · Bookings |

That's 8 combinations. Each one is tested before users can choose it (section 6).

### Core: always on, not a skill

Business info, catalogue, FAQs, opening hours, voice and language, `search_knowledge`, `capture_lead`, `handoff_to_human`, `mark_do_not_contact`, `schedule_callback`, `record_campaign_outcome`, `record_confirmation`, `end_call`, campaigns, call backs, the do-not-contact list and credits.

**Rule:** if every business needs it, it's core. If only some do, it's a skill.

---

## 4. The design

### Code

```ts
// supabase/functions/_shared/skills/booking/skill.ts
export default defineSkill({
  key: "booking", version: 1,
  roles: ["main", "helper"],
  prompts: {                                    // texts stay in prompt_templates, editable without a deploy
    calling:   { main: "skill.booking.calling.main",   helper: "skill.booking.calling.helper" },
    messaging: { main: "skill.booking.messaging.main", helper: "skill.booking.messaging.helper" },
  },
  tools: [checkAvailability, createBooking, findMyBookings, cancelBooking, rescheduleBooking],
  settings: BookingSettings,                    // validated on save
  requirements: [bookableService, bookingHours],
  collectFields: ["preferred_staff"],
  outcomes: ["booked"],
  outbound: [bookingConfirmationCall],
  promptVars: (ctx) => ({ /* only this skill's variables */ }),
});
```

```
_shared/skills/
  registry.ts     the list of skills: the only place that knows all of them
  types.ts        the skill contract (defineSkill)
  sales/          skill.ts, tools.ts, playbook (moved from sales-playbook*.ts)
  booking/        skill.ts, tools.ts (from commerce-tools.ts), confirmation calls
  order/          skill.ts, tools.ts, confirmation calls
```

- **The core only talks to the registry**, never to one skill by name. No `if (skill === "booking")` outside the skill's own folder.
- **A skill may use the core, never another skill.** If two skills need the same thing, it moves into the core.

### Database

```sql
agent_skills (
  agent_id, workspace_id, skill_key,      -- primary key: (agent_id, skill_key)
  role text check (role in ('main','helper')),
  enabled, settings jsonb, skill_version, created_at, updated_at
)
-- one main skill per agent: unique (agent_id) where role = 'main' and enabled
```

- `agents.type` is removed.
- `bookings`, `orders`, `leads`, `booking_settings` and `availability_rules` stay as they are.
- Members can read `agent_skills`. Only owners and admins can change it, through one server function. It checks the package and the allowed combinations, validates the settings and recompiles the agent.

### How the prompt is built

```
calling.base          who she is, truthfulness, language, length, confirming, boundaries   (unchanged)
  YOUR GOAL           ← the main skill's main block
  ALSO ON THIS CALL   ← one short block per helper skill
  sales playbook      ← only if Sales is the main skill
  business info, catalogue, FAQs
elevenlabs.sinhala_speech, elevenlabs.voice_output_rules   (local voice only, unchanged)
```

- **The voice layer stays shared and fixed.** A skill block may only contain a goal, steps, facts and tools. It never contains style, number, pause or length rules, so no skill can make her sound worse.
- The prompt switches (`has_booking_tools`, `is_sales`…) come from the skills that are on, not from a type.
- Each catalogue item is marked *bookable*, *orderable* or *information only*. The catalogue heading follows from that, and the tools check it.

### Tools

- Only the tools of switched-on skills are sent. Core tools are always sent.
- **Checked on every tool call, not only in the prompt:** a tool runs only if its skill is on for that agent.
- A failing tool returns a normal "couldn't do it" to her. It never ends the call.
- Each tool declares its **kind**: `lookup` (she waits for the answer), `record` (saved quietly) or `action` (changes something for the customer). The calling server uses this instead of its two fixed name lists. **If a tool sends no kind, the server keeps using the fixed lists**, so the wacaller CRM, which shares the server, isn't affected.

### Rules the server enforces

- Exactly one main skill, only allowed combinations, at most 3 skills per agent.
- A skill goes live only when its required setup is complete.
- **Switching a skill off never deletes data.** Old bookings and orders stay visible. She stops taking new ones, and its automatic calls stop.

---

## 5. What the user sees

**Creating an agent**
1. "What should your agent mainly do?" Sell / Take bookings / Take orders. That picks the main skill.
2. "Should she also be able to…" take bookings / take orders. Those become helpers.
3. The setup chat asks only what the chosen skills need.

**The agent page** (doesn't exist today; the dashboard opens Voice & settings instead)

```
Anna's Salon                                     ● Live   [Pause]
Overview | Knowledge | Skills | Voice | Messaging | Test | Connect
───────────────────────────────────────────────────────────────────
 🎯 Sales       ★ Main     On    18 interested this week   [Open]
 📅 Bookings      Helper   On    2 things missing          [Finish setup]
 🛍 Orders                 Off                             [Turn on]
```

**Opening a skill** always shows the same three tabs:

| Skill | Data | Setup | Rules |
|---|---|---|---|
| **Sales** | Interested customers and their stage | Sales playbook | Next step, questions to ask |
| **Bookings** | Calendar, upcoming and past bookings | Services, booking hours, days off | Slot length, gap, notice, confirmation calls |
| **Orders** | Order list with statuses | Products, options, prices | Delivery areas, fee, pickup, payment methods, confirmation calls |

- The left menu shows Bookings and Orders when the skill is on or old data exists. Leads is always shown. (Today Leads is hidden for booking and order agents, although they do save leads.)
- Most of these screens already exist (`BookingsPage`, `OrdersPage`, availability, playbook). They mainly need to move.

---

## 6. Keeping her quality

Her quality comes from parts this plan doesn't change:

| Part | Changed? |
|---|---|
| Calling server: pauses, interruptions, turn-taking, text clean-up, voice | **No** (only the tool kind, which falls back to today's lists) |
| `elevenlabs.sinhala_speech`, `elevenlabs.voice_output_rules` | **No** |
| Number words (`sinhala-speech.ts`) | **No** |
| Model and voice settings | **No** |
| How the prompt is put together, tools and tool texts | **Yes.** This is where the risk is |

The risk is real: renaming one tool field from `say` to `_say` once made her end calls by mistake three times as often.

**How we protect her quality**

1. **Exact copy check (free).** An offline copy of the prompt builder already reproduces every live prompt exactly. In phase 1, every agent's prompt and tool list must stay **identical, character for character**. That proves the restructuring itself changed nothing.
2. **Conversation test set.** About 60 moments from real calls: price questions, interruptions, "ඔව්", goodbyes, misheard words, tool use. Booking and order have few real calls, so we write moments for them and add 3–4 real test calls. We record today's replies and scores as the **baseline**.
3. **Pass rules** for every change she would hear (phase 2 onwards, and every combination):
   - Prices and facts 100% correct, no invented times or prices
   - Wrong hang-ups and wrong tool calls no more often than today
   - "Sounds human" and grammar scores no lower than today, within the margin of error
   - First reply at most about 0.15 s slower
   - With a helper skill: she books or orders correctly, then goes back to the main flow
4. **Your own ear.** A 5-minute test call by you after each phase has the final say.

Steps 2 and 3 use OpenRouter (her replies plus two AI judges), estimated at $2–5 per full run. Each run needs your OK.

---

## 7. Keeping it extendable

Adding a skill later must mean only:

1. A new folder in `_shared/skills/` with `skill.ts`, its tools and its prompt keys
2. Its prompt texts in `prompt_templates`
3. One line in `registry.ts`
4. Its screens in the dashboard's skill folder
5. Its moments in the test set, and its allowed combinations

…and **nothing else**: no change to the compiler, the tool runner, the calling server, the campaign code or existing tables. Settings live in `agent_skills.settings`; only a skill with its own data adds its own table.

**How we make sure of it:** at the end, a test-only dummy skill (never shown to users) is added the same way. If that needs a core change, the design isn't finished.

What the core offers every skill: prompt variables, tool calls with the agent's context, settings storage and validation, setup requirements and readiness, call results, outbound calls through the existing campaign and confirmation queue, and screens inside the agent page.

---

## 8. How we build it

Each phase is finished and checked before the next one starts. Times are rough.

| Phase | Work | Finished when | Time |
|---|---|---|---|
| **0. Safety net** | Save every agent's compiled prompt and tools as the reference. Build the conversation test set and record the baseline | Before/after comparison is automatic, baseline scores saved | 2 days |
| **1. Skills inside, same outside** | Skill contract, registry, three skill folders made from today's code, `agent_skills`, compiler and tools read skills instead of the type, tool kinds (calling server keeps its fallback) | **Every agent's prompt and tools are exactly the same as before**, all tests pass | 4 days |
| **2. Main and helper** | Split each type block into main and helper blocks, new prompt order, allowed combinations, booking hours apart from opening hours, catalogue item flags, details and results per skill | All 8 combinations pass the rules in section 6, on calls and chat, local and global. Your test call | 5 days |
| **3. Dashboard** | Agent page, Skills tab, skill pages, creation steps, menu | A user can add Bookings to a Sales agent without our help | 4–5 days |
| **4. Setup chat per skill** | Switching a skill on asks only its missing questions | Readiness shown per skill | 2 days |
| **5. Clean-up** | Remove `agents.type`, the `calling.type.*` and `messaging.type.*` templates and all type checks. Dummy skill test (section 7). A short "how to add a skill" guide | No type checks left, the dummy skill works without core changes | 2 days |

About **3.5 weeks**.

**What stays untouched:** voice and phone code in the calling server, the voice templates, the wacaller CRM and the other Supabase instances. The only calling-server change is reading the tool kind, with today's behaviour as the fallback. It's deployed with its tests, like every engine change.

---

## 9. Risks

| Risk | Protection |
|---|---|
| She sounds worse after the rebuild | Fixed voice layer, exact-copy check in phase 1, pass rules and your test call from phase 2 |
| Two skills give her two goals | Only the main skill has a goal. Helpers only add "when the customer wants X" |
| Too many tools make her less reliable (Sales + Bookings + Orders is about 15) | Only switched-on skills' tools, short tool texts, at most 3 skills, every combination tested |
| A booking or order made by mistake on a sales call | The same read-back and clear-yes rule, and helper tools check that their skill is on |
| Skills slowly become tangled | The core never names a skill, a skill never uses another skill, the dummy skill test |
| The calling-server change affects the wacaller CRM | The tool kind is optional, and the old lists stay as the fallback |
| Too many options confuse small businesses | One question for the main skill, one for helpers. The setup chat does the rest |

---

## 10. Decisions needed from you

| # | Question | My recommendation |
|---|---|---|
| 1 | What do users call them? | **"Skills"** |
| 2 | Extra charge for skills? | **No.** All three in every package. `agent_skills` lets us limit later skills by package |
| 3 | How many per agent? | **Up to 3** (one main, two helpers) |
| 4 | Can Sales be a helper? | **Not at first** |
| 5 | Local, global or both? | **Both.** One code base, tested on local test accounts first |
| 6 | Calendar per agent or per business? | **Per agent**, as today |
| 7 | OpenRouter for the quality tests | About $2–5 per run, roughly 6 runs, each asked for first |

**Recommended start:** phases 0 and 1. They change nothing she says and make everything after them safer.
