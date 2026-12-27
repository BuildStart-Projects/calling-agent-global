# Modular agents and skills: plan

Status: **built, and live since 27 December 2026** (migrations 41–45 and the functions are on supabase3; M6 is not). What is left is unticked in section 11.12. For how it was meant to work, start with the build spec in section 11. First version 2026-12-13, updated 2026-12-17 (section 5: user experience and UI) and 2026-12-24 (skill map, price and discounts, where results show up, agent names and choosing an agent; then checked against the code, corrected, and the build spec added). Based on the current code and the live supabase3 data.

---

## 1. Short answer

We turn the three fixed agent types (Sales, Booking, Order) into **three skills**. An agent has one **main skill**, which decides the goal and flow of the call. It can also have **helper skills**, which add what she can also do in the same call.

Example: a salon calls its leads with **Sales** as the main skill. When a lead wants to come in, the **Bookings** helper lets her book the slot in the same call. Today a Sales agent can only save the lead for the team.

**Scope of this plan**
- Only the three skills we have today: **Sales, Bookings, Orders**. No new skills, no payment links, no outside connections (Shopify and similar).
- The work is to **modularize them carefully** and keep the structure **easy to extend**. A later skill must be a new folder, with no change to the core.
- **Her current quality must stay.** How she speaks, her pauses, her vocabulary and her Sinhala are not touched (section 6).
- Nobody uses the platform yet, so we don't need a gentle move of existing agents, a fallback to the old type or a feature flag. We rebuild cleanly. One update copies each agent's type into the new skills table, so our own test agents keep working.
- **Setup gets simpler at the same time** (section 5): 5 guided steps instead of 7, everything editable by hand as well as by chat, any step can be reopened, and skills can be added later without starting again.
- **Skills are shown as a clickable map** (section 5): the agent and her skills only. Clicking a skill opens what she knows for it, to add or change by chat or by hand.
- **Agents get real names and the Business menu gets an agent selector** (section 5), so Leads, Orders, Bookings and Contacts can show all agents or one.
- **No change to the calling server (Go).** Everything is in the edge functions, the database and the dashboard.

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
| Type checks | In about 24 files, backend and dashboard, and in 4 database functions | Gone at the end |
| Setup chat | One `orchestrator.type.<type>` prompt per type, and at most 5 questions | One setup prompt per skill, with questions for each skill |
| Booking settings | Created only for Booking agents. Without them no free times are found | Created when the Bookings skill is added |
| Automatic booking confirmations | Only for the Booking type (`confirmation-dispatcher/index.ts:69`) | For every agent with Bookings on, main or helper |
| Data | `bookings`, `orders`, `leads` are separate tables, linked to the agent | **The tables stay.** They only get a few new columns (section 11.3) |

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
| **Tools** | What she can do | `check_availability`, `create_booking`… |
| **Settings** | With validation | Slot length, gap, notice time, confirmation calls |
| **Required setup** | What must exist before the skill can go live | A bookable service with a duration, weekly booking hours |
| **Next steps it completes** | Which sales next steps it can finish on the call | A visit or a demo |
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

- `agents.type` is removed. This happens in the last phase. Until then it's kept equal to the main skill.
- `bookings`, `orders`, `leads`, `booking_settings` and `availability_rules` stay as they are. Some get a few new columns (section 11.3).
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
- Each catalogue item is marked *bookable*, *orderable* or *information only*. The catalogue heading follows from that, and the tools check it. The existing service/product mark stays, because one item can be both bookable and orderable.

### Tools

- Only the tools of switched-on skills are sent. Core tools are always sent.
- **Checked on every tool call, not only in the prompt:** a tool runs only if its skill is on for that agent.
- A failing tool returns a normal "couldn't do it" to her. It never ends the call.

### Rules the server enforces

- Exactly one main skill, only allowed combinations, at most 3 skills per agent.
- A skill goes live only when its required setup is complete. The server checks this, not only the page. The list is in section 11.5.
- **Switching a skill off never deletes data.** Old bookings and orders stay visible. She stops taking new ones, and its automatic calls stop. Section 11.6 says what happens to queued calls and running campaigns.

---

## 5. User experience and UI

### What's wrong today

| Today | Problem |
|---|---|
| A type picker ("Step 1 of 7"), then 6 steps: Build, Voice, Messaging, Handoff, Test, Connect | Seven screens before going live. Messaging and Handoff are each a whole step for one or two settings |
| What she knows is entered **mainly through the AI chat**. The panel next to it can already be edited by hand (business details, services, booking hours, FAQs, playbook), but that's easy to miss, and only the chat can finish setup | When the AI was down on 15–16 Dec (the 402 errors), a new user in Brazil was stuck in the chat. A small fix (one price) also needs a chat |
| The type is fixed at creation | To add bookings to a sales agent, the user has to start again |
| No undo, and no history the user can see. Versions are saved in `agent_blueprint_versions`, but changes to services and FAQs made by hand are not | A wrong change made in the chat can't be taken back |
| Every change goes live without asking, most within 5 minutes. The user isn't told when | Trying out a bigger change (a new skill, another voice) on a live agent means real customers hear it first |
| Agents get a generic name ("Sales agent", "Order agent") and can't be renamed. In supabase3, 7 agents are called "Order agent", 6 "Sales agent" and 5 "Booking agent" | With several agents, the owner can't tell them apart |
| Orders, Leads and Contacts show all of the account's agents in one list, with no agent name and no filter. Only Bookings has an agent picker | With two agents, the owner can't see which agent an order or lead belongs to |

### Principles

1. **Guided the first time, free after.** A new agent gets a short path with one obvious next step. After that nothing is locked: every step is a page the user can open at any time, and nothing they did is reset.
2. **The AI helps, it never blocks.** Everything she knows is shown as cards that can also be edited by hand. The chat, a file upload and a form all change the **same cards**, through the same server check. If the AI is down, the user can still finish.
3. **Safe to change.** Every change saves automatically and can be undone. Bigger changes on a live agent wait until the owner publishes them (later version; the first version asks for confirmation and can restore).
4. **Only ask what the chosen skills need.** A Sales agent never sees a booking question.
5. **Plain words.** "Bookings", "What she knows". Never "orchestrator", "blueprint", "compile" or error codes.

### First-time path: 5 steps instead of 7

| # | Step | What happens | Replaces |
|---|---|---|---|
| 1 | **Skills** | Main skill and helpers, on one screen | The type picker |
| 2 | **Teach** | Chat and cards side by side, grouped by skill, with "ready" shown per group. Handoff and WhatsApp chat settings are cards here | Build, Messaging, Handoff |
| 3 | **Voice** | Voice and language, as today | Voice |
| 4 | **Test** | Test chat, as today | Test |
| 5 | **Go live** | A final check, the QR code, then Go live | Connect |

- **The stepper at the top is always clickable.** Each step shows ✓ done, ! needs attention, or its number. Steps never lock. Only the Go live button checks that the agent is ready.
- **Every screen has one main button** ("Continue", "Go live") in a sticky bar at the bottom, and a quieter "I'll do this later".
- **Progress is saved all the time.** Closing the tab and coming back opens the same step at the same question.

**Step 1: Skills**

```
 What should your agent mainly do?                                   Step 1 of 5
 ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
 │ 🎯 Sell            │  │ 📅 Take bookings   │  │ 🛍 Take orders     │
 │ Turns callers into │  │ Books visits into  │  │ Takes complete,    │
 │ customers          │  │ your calendar      │  │ priced orders      │
 │ Courses · Property │  │ Salons · Clinics   │  │ Food · Shops       │
 └────────────────────┘  └────────────────────┘  └────────────────────┘

 She can also…                       (appears once a main skill is picked)
  [✓] 📅 Book a visit during the call    "A lead wants to come in on Saturday"
  [ ] 🛍 Take an order during the call   "A caller wants to buy right now"

  Not sure?  [✨ Describe your business]

 Name this agent (only you see this)   [ Colombo branch               ]
                                                                [Continue →]
```

- **Main skill:** three large cards, exactly one choice.
- **Agent name:** optional. It's only for the dashboard, to tell agents apart. Customers never hear it (see "Agent names and choosing an agent" below).
- **Helpers:** switches that appear after the main skill is picked. Only the allowed combinations are offered (section 3), each with one example sentence.
- **"Describe your business":** a short text box. The AI suggests a main skill and helpers, and the user confirms them. If the AI is down, this link simply isn't shown.

**Step 2: Teach** (the most important screen)

```
┌ Chat ─────────────────────────────────┐┌ What she knows ─────────── 72% ready ┐
│ ✨ Which services can people book,     ││ ▸ Business              ✓ Done       │
│    and how long does each take?       ││ ▸ Sales playbook        ✓ Done       │
│    Why we ask ⓘ                       ││ ▾ Bookings              ! 2 missing  │
│                                       ││   Services  Haircut 45m · Colour 2h ✎│
│ [Haircut, 45 min] [📎 Upload my menu] ││   Booking hours         [+ Add]      │
│ [Skip for now]                        ││   Rules     30 min gap, 2h notice ✎  │
│                                       ││ ▸ When she hands over   Optional     │
│ ✓ Saved 2 services · Undo             ││ ▸ WhatsApp chat         ✓ On         │
│                                       ││                                      │
│ [ Type, paste a link or drop a file ] ││                                      │
└───────────────────────────────────────┘└──────────────────────────────────────┘
```

- **Left: the chat** asks the next question that matters for the chosen skills. Every question has a "Why we ask" tooltip, example answers as chips, and "Skip for now".
- **Action receipts:** after each answer the chat shows what it saved ("✓ Saved 2 services · Undo"), and the card that changed flashes on the right. The user can always see what the AI did.
- **Right: cards** in collapsible groups. Core first (business, hours, FAQs), then one group per skill, then optional groups (handoff, WhatsApp chat). Each group shows ✓ done, "! 2 missing" or "Optional".
- **✎ or + opens a side sheet** with a normal form for that card. Forms and chat change the same data, so the user can switch between them freely.
- **Imports:** drop a PDF or a photo of a price list, or paste a website link. Found items appear as **suggested cards** with "Add all", "Review" and "Skip". Nothing is added without the user agreeing. Files and photos come first; website links are new server work for a later version.
- **If the AI is down:** the chat says "The AI helper isn't available right now. Your message is saved and I'll try again. You can keep going with the cards on the right." It tries again by itself and never shows a code like "402".

**Step 5: Go live**

```
 Ready to go live?
 ✓ Business info          ✓ Sales playbook        ✓ Voice: Hasini, Sinhala
 ! Bookings: booking hours missing   → Bookings stays off until it's ready  [Fix]
 [Show QR code]  →  Connected as +94 77 123 4567  →  [Go live]
```

- **A final check** lists each part, with a "Fix" button that opens the right card.
- **Only the main skill can stop go-live.** The server checks this too (section 11.5). A helper that isn't ready stays off, with a note, and can be finished later.
- Then the QR code and Go live, as today.

### Changing something from an earlier step

- **Open any step** from the stepper, or any card from the agent page. Nothing is reset, and later steps keep what was in them.
- **Three ways to change the same thing:** ✎ on the card, asking in the chat ("Colour is now 9,000"), or uploading a new price list. All three show the same receipt with Undo.
- **Changing the main skill or removing a helper** opens a dialog that says what will happen in plain words. For example: "She'll aim to book a visit on every call. Your sales playbook is kept and used again if you switch back." **Data is never deleted:** old bookings, orders and leads stay.
- **Undo** sits on the toast for 10 seconds. After that the user can use **History** (a drawer on the agent page), a list like "Today 14:02 · You, in chat · Colour price 8,000 → 9,000 [Restore]".

**Live agents: bigger changes wait for Publish** (later version)

> **First version, without drafts:** a bigger change shows a dialog that says what will change, then applies at once. History can restore it. Drafts need their own storage, because the calling server keeps one config per agent and the tools read the live data. The design below is kept for that later version.

- **Before the first go-live**, every change applies at once.
- **After go-live, small knowledge changes apply at once**, with undo: a price, an FAQ, a holiday. Users expect that, the same as editing a website.
- **Bigger changes wait in a draft:** main skill, helpers, voice and the sales playbook. A bar shows on every page of that agent:

```
 ● 2 changes not live yet: Bookings turned on, new voice                 [Publish]
```

- Publish applies the draft. Discard is in the same menu.

### Adding something new

- **"+ Add" in the agent header** opens a short searchable menu: Service or product · FAQ · Holiday or special hours · File or price list · Skill · Campaign. On desktop, ⌘K opens the same menu. Each choice opens the right side sheet.
- **In the chat:** chips like "Add a service", "Update prices", "Holiday hours", as today.
- **Adding a skill** (from the Skills tab, a card like "📅 Bookings: let her book visits during calls [Add]") opens a small guided flow in a side sheet:
  1. **What she'll do:** one sentence and a short example of the call
  2. **What she needs:** only that skill's 2–3 questions, by chat or form
  3. **Turn on:** only possible once it's ready. On a live agent the owner confirms first (in the later version, through the draft and Publish)

  Until it's on, the skill shows "Setting up" and the agent keeps working as before.

### Guidance everywhere

- **"Next step" card** at the top of the agent page, with one action and a time: "Next: add your booking hours · about 2 min [Do it]". It disappears when everything is done.
- **Checklist** on the Overview tab, grouped by skill, with "Required" and "Recommended" labels and a progress ring per skill.
- **Empty states never leave the user stuck.** Each one has an example for that skill and three ways to fill it: "✨ Fill with the AI", "📎 Upload", "+ Add by hand".
- **Errors say what to do,** never codes: "Couldn't save the price. Check your connection and try again."

### The agent page (after creation)

This page doesn't exist today; the dashboard opens Voice & settings instead.

```
 Anna's Salon          ● Live               [+ Add]  [History]  [Pause]
 Overview | What she knows | Skills | Voice | Connect
 ─────────────────────────────────────────────────────────────────────────
 Next: add your booking hours · about 2 min                       [Do it]

 🎯 Sales       ★ Main     On                                     [Open]
 📅 Bookings      Helper   On    2 things missing                 [Finish setup]
 🛍 Orders                 Off                                    [Add]
```

- **What she knows:** the same chat and cards as the Teach step. The Knowledge item in the left menu opens it for the chosen agent.
- **Handoff and WhatsApp chat settings** are cards under "What she knows", so they no longer need their own pages.
- On a computer, the skill list above is shown as the **skill map** (next section). On a phone it stays a list.

### The skill map

The skills part of the agent page is a **clickable map**, like the job view in GitHub Actions: boxes joined by lines. It shows **only the agent and her skills**, meaning what she can do. No channels, no results and no numbers (leads, orders). Its main job is getting to a skill's knowledge to read it, add to it or change it.

```
 ┌──────────────────────────────────────────────────────────────┐
 │                    ┌────────────────┐                        │
 │        ┌───────────┤ 🎯 Sales ★ Main ├───────────┐            │
 │  ┌─────┴──────┐    └────────────────┘    ┌──────┴───────┐    │
 │  │ Anna's     │                          │ 📅 Bookings   │    │
 │  │ Salon      ├──────────────────────────┤   Helper     │    │
 │  └─────┬──────┘                          └──────────────┘    │
 │        └ ─ ─ ─ ─ ─ ─ ┌ ─ ─ ─ ─ ─ ─ ─┐                       │
 │                      │ + Add a skill │                       │
 │                      └ ─ ─ ─ ─ ─ ─ ─┘                       │
 └──────────────────────────────────────────────────────────────┘
 ▼ 🎯 Sales: what she knows          [✨ Ask AI about Sales]   Leads →
 ┌────────────────────────────┐ ┌────────────────────────────┐
 │ Customer types        ✎    │ │ Questions she asks    ✎    │
 │ Students · Parents         │ │ 4 questions                │
 └────────────────────────────┘ └────────────────────────────┘
 ┌────────────────────────────┐ ┌────────────────────────────┐
 │ Handling doubts       ✎    │ │ Price and discounts   + Add│
 │ "Too expensive" · "Later"  │ │ Not set yet                │
 └────────────────────────────┘ └────────────────────────────┘
 ┌────────────────────────────┐ ┌────────────────────────────┐
 │ Proof                 ✎    │ │ Never say             ✎    │
 └────────────────────────────┘ └────────────────────────────┘
```

**How it works**
- **The map is not an editor.** We lay it out automatically, so it always looks tidy. Users don't drag boxes or draw arrows; the rules in section 3 decide what can connect. Lines are labelled "main" or "can also", so nobody reads them as an order of steps.
- **Each box shows only its state:** ★ main or helper, ✓ ready, "! 2 missing" (amber) or "Setting up".
- **Clicking a skill** selects it and opens that skill's knowledge as cards below the map. Clicking another skill switches the cards. The map stays on top, so the owner always knows where they are.
- **Clicking the agent box** ("Anna's Salon") opens what every skill uses: business basics, opening hours, FAQs, the general catalogue, voice and handoff. That knowledge belongs to no single skill, so it sits behind the agent.
- **"+ Add a skill"** is a dashed box. It lists only skills allowed for this agent. Others are greyed out with the reason ("Sales can only be the main skill"). Choosing one starts the add-skill flow (see "Adding something new"), and the new box appears with a short animation.
- **One link to the results:** the header above the cards has one link to that skill's list in the left menu ("Leads →", "Orders →", "Bookings →"), already filtered to this agent. The map itself shows no data.

**What each skill shows below the map**

| Skill | Cards |
|---|---|
| **Sales** | Customer types (their problems and what to pitch), questions she asks, handling doubts, **price and discounts**, proof, never say, next step (pay, visit, demo…), and the uploaded playbook file |
| **Bookings** | Bookable services and durations, booking hours, days off, slot rules, confirmation calls |
| **Orders** | Products and options, delivery areas and fees, pickup, payment methods, confirmation calls |

**Adding knowledge to a skill: two ways, same result.** Example: how to answer when a customer bargains.
1. **With the AI:** with Sales selected, "Ask AI about Sales": "If they ask for a discount, give 5% only if they pay in full today." The chat already knows it's about Sales. It saves the rule under Sales → Price and discounts, shows "✓ Added to Price and discounts · Undo", and the card flashes.
2. **Directly:** "+ Add" on the Price and discounts card opens a short form.

**How the AI chat behaves**
- **A skill is selected:** the chat works only on that skill.
- **Nothing is selected:** the AI decides where each fact belongs and always says where it put it ("Saved under Bookings → Booking hours").
- **Clashes:** if the new information clashes with something already saved, it asks before replacing it.

**Look and feel:** a soft dot-grid background, smooth animation when a box is added or changes state, and dark mode. Built with plain SVG and CSS, which is enough for at most 4 boxes. If we later need zoom, panning or many skills, React Flow (`@xyflow/react`) is the standard library for this.

**On a phone:** the same boxes stack vertically with short lines between them, and the cards open below the selected box.

### Sales: price and discounts

Bargaining is common for our customers, and on a voice call she must never offer more than the owner allows. So it gets its **own card with fixed limits**, not free text under "Handling doubts":

| Field | Example |
|---|---|
| Largest discount allowed | 5% (or a fixed amount) |
| Only when | Paying in full today · Buying 2 or more · Never |
| What to say when they push for more | "That's the best price I can give. I can ask the owner to call you." |

- **The server checks the limit**, not only the prompt. She can never confirm a price below the lowest allowed price, the same way prices are already checked against the catalogue. This holds for order totals and chat. **On calls** the server gives her the exact lowest price, but it can't block what she says aloud, so there it's a prompt rule (section 11.8).
- With no limit set, she gives no discounts and offers to pass the request to the owner.
- Like every card, it can be filled in the chat or by hand.

### Where results show up

Results stay in the **left menu**, as today. The difference is that each item checks the skills that are switched on, not the agent's type.

| Menu item | Shown when |
|---|---|
| 🎯 Leads | Always: every agent can save leads (`capture_lead` is core) |
| 🛍 Orders | Any agent has Orders on, **as main or helper**, or orders already exist |
| 📅 Bookings | Any agent has Bookings on, as main or helper, or bookings already exist |

Example: Sales as main and Orders as helper shows **Leads** and **Orders**. Sales as main and Bookings as helper shows **Leads** and **Bookings**. With both helpers, all three.

- **Leads and their results are linked.** When a lead orders or books on a sales call, the lead moves to "Won · ordered" or "Won · booked" with a link to the order or booking. The order or booking shows "From a sales call" with a link back to the lead.
- **Calls get a result label** ("🛍 Ordered", "📅 Booked") that opens the order or booking.
- **Contacts show one timeline per customer:** their lead, calls, orders and bookings, each with the agent that handled it.
- **Switching a helper off** keeps its menu item while old orders or bookings exist. Nothing goes missing; she just stops taking new ones.

### Agent names and choosing an agent

**What's already separate:** everything is stored per agent: services, catalogue, booking hours, booking rules, knowledge, bookings, orders and leads. The booking and order tools always filter by their own agent. Two agents in one account **never mix** what they say or offer, and a booking with one never blocks a slot in the other's calendar. Only some dashboard lists mix them (see "What's wrong today").

**Agent names**
- **Name at creation:** the optional field on step 1, "Name this agent (only you see this)".
- **Automatic name if left empty:** the business name and main skill, for example "Anna's Salon · Bookings". The business name is only known after Teach, so the agent starts as "New agent" and is renamed automatically once Teach learns it, unless the owner typed their own name.
- **Unique within an account:** "2" is added if needed.
- **Rename at any time** with ✎ next to the name in the agent page header.
- **A colour and initial per agent,** shown in the selector, lists, calendar and handoff alerts, so lists are easy to scan.
- **Customers never hear this name.** One fix is needed for this: today the agent name is used as the business name when that is empty (section 11.11). The prompt uses "the assistant", not the agent name. It does appear in the handoff alert to the owner ("Via: WhatsApp · Colombo branch"), which becomes clearer with real names.
- **Existing agents:** a one-time update renames the generic ones ("Order agent" and so on) to "Business name · Skill" from their saved business names. Nobody uses the platform yet, so this is safe.

**Choosing an agent in the left menu:** one selector at the top of the Business section, shared by all its pages.

```
 BUSINESS
 [● All agents ▾]
   🎯 Leads
   🛍 Orders
   📅 Bookings
   👥 Contacts
```

- **Pick once, every page follows:** Leads, Orders, Bookings and Contacts all show the chosen agent, like switching projects in Vercel or Supabase.
- **Remembered and kept in the page address** (`?agent=…`), so a link like "Orders →" from a skill opens the list already filtered.
- **A chip at the top of each page** ("● Colombo branch ✕") shows the list is filtered. ✕ goes back to all agents.
- **"All agents"** shows everything, with an agent column (colour and name) on Leads, Orders and Contacts.
- **Bookings with "All agents":** one combined calendar, each agent's bookings in its own colour, with a legend. With one agent chosen, that agent's calendar only, as today.
- **Contacts with an agent chosen:** only customers who dealt with that agent.
- **With only one agent, the selector and the agent column are hidden**, so nothing gets busier for most users.

**Separate businesses use separate workspaces.** A workspace already holds one business name, currency, time zone, bill and customer list. Several agents in one workspace suit **one business** with several agents (two branches, or a sales line and a bookings line). Two completely different businesses should be two workspaces. Checked on 24 December: one login can't switch between workspaces today; the dashboard always opens the first one. For now a second business uses a second login. A workspace switcher can be added later.

**Opening a skill** always shows the same three tabs. On the skill map, **Setup** and **Rules** are the cards below the map, and **Data** is the skill's list in the left menu, already filtered to this agent:

| Skill | Data | Setup | Rules |
|---|---|---|---|
| **Sales** | Interested customers and their stage | Sales playbook | Next step, questions to ask, price and discounts |
| **Bookings** | Calendar, upcoming and past bookings | Services, booking hours, days off | Slot length, gap, notice, confirmation calls |
| **Orders** | Order list with statuses | Products, options, prices | Delivery areas, fee, pickup, payment methods, confirmation calls |

- The left menu shows Bookings and Orders when the skill is on or old data exists. Leads is always shown. (Today Leads is hidden for booking and order agents, although they do save leads.)
- Most of these screens already exist (`BookingsPage`, `OrdersPage`, availability, playbook). They mainly need to move.

### UI building blocks

These are the patterns people now know from AI apps, kept simple. **Every component below is already in the dashboard** (`frontend/src/components/ui`), so nothing new needs to be installed.

| Pattern | Where | Why it's easy | Component |
|---|---|---|---|
| Chat beside a live panel | Teach, What she knows | The user sees the result of every answer | `resizable` (desktop), `drawer` (phone): already used |
| Suggested replies | Under each question | One tap instead of typing | Buttons, already used |
| Action receipts with Undo | In the chat after each change | Shows exactly what the AI did | `sonner` toast + chat line |
| Highlight on change | The card that changed | The eye goes to the right place | `framer-motion`, already used |
| Suggested cards (Add / Review / Skip) | After an import or "Describe your business" | The AI proposes, the user decides | `card` |
| Side sheet forms | ✎ and + everywhere | Edit without leaving the page | `sheet`, `form` |
| Clickable stepper | First-time path | Shows where the user is and lets them go back | Today's `SetupStepper`, made clickable |
| Checklist with progress rings | Overview, Go live | Always clear what's left | `progress`, `accordion` |
| "Next step" card | Top of the agent page | One clear thing to do | `card` |
| Command menu | "+ Add", ⌘K | One place to add anything | `command`, `popover` |
| Confirm dialogs in plain words | Main skill, helpers, voice | No surprises | `alert-dialog` |
| Draft bar (later version) | Live agents | Change safely, publish once | Sticky bar |
| History drawer | Agent header | Anything can be restored | `sheet`, `scroll-area` |
| Skeletons, not spinners | While loading | Feels fast, nothing jumps | `skeleton` |
| Skill map (clickable boxes and lines) | Agent page | Shows at a glance what she can do. One click opens a skill's knowledge | Plain SVG and CSS, `framer-motion` |
| Agent selector | Top of the Business section in the left menu | Choose once, every list follows | `select` or `command`, `badge` for the filter chip |
| Agent colour and initial | Selector, lists, calendar, alerts | Easy to tell agents apart | `avatar`, `badge` |

**Not used:** multi-agent graphs, node editors and drag-and-drop flow builders. They look modern, but they are too much for a salon owner. The three skills and the chat cover what flow builders do. The **skill map** gives the same premium look without editing: we place the boxes, and the user only clicks them.

### On a phone

- The chat fills the screen. "What she knows" opens as a bottom drawer, as today, with a "3 new" badge when something changed.
- Side sheets open full screen. The main button sits in a sticky bar at the bottom.
- The skill map stacks vertically. The agent selector sits at the top of the menu, which opens from the menu button.

### What we reuse and what's new

| Reuse | New |
|---|---|
| The chat and panel layout, phone drawer, file uploads, suggested replies (`OrchestratorWorkspace`, `OrchestratorChat`) | Editable cards and side sheet forms, built from today's forms. They send the same change the chat sends, through one server function, so both are checked the same way |
| The readiness score | Readiness per skill, the "Next step" card, the final check |
| The stepper (`SetupStepper`) | Always clickable, with ✓ and ! states, 5 steps |
| The Voice, Test and Connect pages | The new step order. The pages themselves stay |
| Bookings, Orders and playbook pages | Agent page, Skills tab, add-skill flow, "+ Add" menu |
| Saved versions (`agent_blueprint_versions`) | History with restore: each version also stores what changed, before and after, so no new `agent_changes` table is needed. The draft bar for bigger changes on live agents comes in a later version |
| | AI-down state in the chat, with automatic retry and no error codes |
| The skills list on the agent page | The skill map, a skill's cards below it, "Ask AI about <skill>", "+ Add a skill" |
| The playbook editor (`SalesPlaybookSection`) | The "Price and discounts" card, with the limit checked by the server |
| The Bookings agent picker | The shared agent selector, agent column and filter chip on Leads, Orders, Bookings and Contacts, and the combined colour calendar |
| `create_agent` (it already accepts a name) | Name field on step 1, automatic "Business · Skill" name, rename ✎, colour per agent, one-time rename of generic names |
| Left menu (`nav.ts`) | Items shown from switched-on skills instead of agent types; Lead ↔ order/booking links; result labels on calls; contact timeline |

---

## 6. Keeping her quality

Her quality comes from parts this plan doesn't change:

| Part | Changed? |
|---|---|
| Calling server: pauses, interruptions, turn-taking, text clean-up, voice | **No** |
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
   - Helper texts stay within the length limits in section 11.7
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

…and **nothing else**: no change to the compiler, the tool runner, the calling server, the campaign code or existing tables. Settings live in `agent_skills.settings`; only a skill with its own data adds its own table. For this, phase 2 opens the fixed lists of call and campaign results in the database.

**One known exception:** `confirmation_calls` only knows bookings and orders. A later skill with its own confirmation calls needs one small migration there. Its lookup tools work without a Go change, but she says the general "one moment" line while they run.

**How we make sure of it:** at the end, a test-only dummy skill (never shown to users) is added the same way. If that needs a core change, the design isn't finished.

What the core offers every skill: prompt variables, tool calls with the agent's context, settings storage and validation, setup requirements and readiness, call results, outbound calls through the existing campaign and confirmation queue, and screens inside the agent page.

---

## 8. How we build it

Each phase is finished and checked before the next one starts. Times are rough. **Order: agent names first, then 0 → 1 → 2 → 4 → 3a → 3b → 5.** The checklist for each phase is in section 11.12.

| Phase | Work | Finished when | Time |
|---|---|---|---|
| **0. Safety net** | Save every agent's compiled prompt and tools as the reference. Build the conversation test set and record the baseline | Before/after comparison is automatic, baseline scores saved | 2 days |
| **1. Skills inside, same outside** | Skill contract, registry, three skill folders made from today's code, `agent_skills`, compiler and tools read skills instead of the type | **Every agent's prompt and tools are exactly the same as before**, all tests pass | 4 days |
| **2. Main and helper** | Split each type block into main and helper blocks, new prompt order, allowed combinations, booking hours apart from opening hours, catalogue item flags, details and results per skill, discount rules on the server, booking confirmations for helpers, rules for switching a skill off | All 8 combinations pass the rules in section 6, on calls and chat, local and global. Your test call | 5 days |
| **3a. Guided setup** | The 5-step path, Skills screen, Teach screen with editable cards and side sheet forms, AI-down state, final check, server-side ready check, finishing setup without the AI, standard texts, undo | A new user can go live **with the AI switched off**, using only the cards | 5 days |
| **3b. Agent page and changes** | Agent page, **skill map** with each skill's cards below it and "Ask AI about <skill>", Skills tab, skill pages, add-skill flow, "+ Add" menu, Next step card, History with restore, confirmation for bigger changes (draft bar and Publish later), **Price and discounts** card with the server-side limit, left menu from skills, lead ↔ order/booking links, result labels on calls | A user can add Bookings to a live Sales agent and make it live without our help | 7–8 days |
| **4. Setup chat per skill** | Setup prompts per skill, more questions when helpers are chosen. Switching a skill on asks only its missing questions | Readiness shown per skill | 2 days |
| **5. Clean-up** | Remove `agents.type`, the `calling.type.*` and `messaging.type.*`, `orchestrator.type.*` templates and all type checks. Dummy skill test (section 7). A short "how to add a skill" guide | No type checks left, the dummy skill works without core changes | 2 days |

About **5 weeks**. The agent names and agent selector below are extra, about 2–3 days, and are done first. These times were estimated before the additions of 24 December, so expect somewhat more.

**What stays untouched:** the calling server, the voice templates, the wacaller CRM and the other Supabase instances.

---

## 9. Risks

| Risk | Protection |
|---|---|
| She sounds worse after the rebuild | Fixed voice layer, exact-copy check in phase 1, pass rules and your test call from phase 2 |
| Two skills give her two goals | Only the main skill has a goal. Helpers only add "when the customer wants X" |
| Too many tools make her less reliable (Sales + Bookings + Orders is about 15) | Only switched-on skills' tools, short tool texts, at most 3 skills, every combination tested |
| A booking or order made by mistake on a sales call | The same read-back and clear-yes rule, and helper tools check that their skill is on |
| Skills slowly become tangled | The core never names a skill, a skill never uses another skill, the dummy skill test |
| Too many options confuse small businesses | One screen for skills, one clear next step, only the questions the chosen skills need (section 5) |
| The AI is down and users can't finish setup | Every card can be filled by hand. The chat shows a plain message and retries by itself |
| Users forget to publish a draft (later version) | Only bigger changes use the draft. The bar shows on every page of that agent |
| She offers a bigger discount than allowed | Discounts have their own card with a fixed limit, checked by the server in order totals and chat, not only the prompt. On calls she gets the exact lowest price. No limit set means no discounts |
| A bigger change on a live agent turns out wrong | A clear confirmation before, Restore in History after |
| Going live fails halfway because the AI is down | Standard texts, and the old status is set back if anything fails |
| A longer prompt makes her answer slower | Length limits for helper texts, and first-reply time measured for every combination |
| A Sales agent with Bookings promises a call back instead of booking | The Sales steps change when a helper can finish the next step (section 11.7) |
| Orders or leads of two agents get mixed up in the dashboard | Agent selector, agent column and colours on every Business list. Data is already stored per agent |
| Too much time spent polishing the skill map | It's a fixed layout with at most 4 boxes, not an editor. The cards behind it come first |

---

## 10. Decisions needed from you

The build uses these recommendations as defaults. Tell us before the phase that needs it if you want one changed.

| # | Question | My recommendation |
|---|---|---|
| 1 | What do users call them? | **"Skills"** |
| 2 | Extra charge for skills? | **No.** All three in every package. `agent_skills` lets us limit later skills by package |
| 3 | How many per agent? | **Up to 3** (one main, two helpers) |
| 4 | Can Sales be a helper? | **Not at first** |
| 5 | Local, global or both? | **Both.** One code base, tested on local test accounts first |
| 6 | Calendar per agent or per business? | **Per agent**, as today |
| 7 | OpenRouter for the quality tests | About $2–5 per run, roughly 6 runs, each asked for first |
| 8 | Changes on a live agent | **Small knowledge changes apply at once with undo. Skill, voice and playbook changes** ask for confirmation in the first version, and **go through a draft and Publish** in a later one |
| 9 | Fewer setup steps | **Yes: 5 steps.** Messaging and Handoff become cards in Teach |
| 10 | "Describe your business" suggests the skills | **Yes**, but the user always confirms |
| 11 | Editable cards before the skills work | **Yes.** They work with today's agent types too, and stop users getting stuck when the AI is down |
| 12 | Skills shown as a graph like n8n? | **A clickable map, not an editor.** The agent and her skills only, no data. Clicking a skill opens its cards below |
| 13 | Where shared knowledge lives (business, hours, FAQs, catalogue) | **Behind the agent box** on the map |
| 14 | Discounts | **Their own "Price and discounts" card**, with a limit checked by the server in orders and chat. On calls it's a prompt rule |
| 15 | Choosing an agent in the Business menu | **One shared selector** at the top of the Business section, with "All agents" as the default. Hidden with one agent |
| 16 | Bookings with "All agents" | **One combined calendar, a colour per agent** |
| 17 | Agent names | **Optional name at creation, "Business · Skill" if empty, rename at any time.** One-time rename of today's generic names |
| 18 | Two completely different businesses | **Two workspaces**, not two agents in one. There is no workspace switcher yet, so a second login for now |
| 19 | Questions in the setup chat | **5 for the main skill, 3 more per helper** |
| 20 | Website links as import | **Later version.** Files and photos first |

**Recommended start:** agent names and the agent selector, then phases 0 and 1. Phases 0 and 1 change nothing she says and make everything after them safer.

**Can be done now, separately:** editable cards and the AI-down state from phase 3a (about 2 days). They don't depend on skills and would have stopped the Brazil user getting stuck on 15 Dec.

**Also can be done now, separately:** agent names (step 1 field, automatic name, rename ✎, colour) and the agent selector with the agent column on Leads, Orders, Bookings and Contacts (about 2–3 days). They work with today's agent types.

---

## 11. Ready for development: the build spec

Added 2026-12-24 after checking the plan against the code and the supabase3 tables. **Where this section is more exact than an earlier one, follow this section.** Nothing here has been built yet.

### 11.1 Settled for the first version

- **No change to the calling server (Go).** Everything is in the edge functions, the supabase3 database and the dashboard.
- **Existing agents need no special care.** Nobody uses them now. One update copies each agent's type into `agent_skills`, so our own test agents keep working. No fallback, feature flag or quiet period.
- **No drafts yet.** A bigger change on a live agent shows a plain confirmation, then applies. History can restore it. The draft bar and Publish are kept in section 5 for a later version.
- **Discounts:** the server enforces the limit in order totals and in chat. On calls it gives her the exact lowest price, so she never works it out herself. What she says aloud on a call can't be blocked, so there the limit is a prompt rule.
- **Website links** (section 5, imports) are new server work, because today only files can be imported. They come in a later version. Files and photos work from the start.
- **The recommendations in section 10 are the defaults** unless you change one.

### 11.2 Limits we build within

1. **Tool names stay exactly as they are.** The calling server has fixed lists of the tools that look something up and the tools that only save something. All tools of the three skills already work with those lists.
2. **The agent config sent to the calling server keeps its format.** Only the text in `business_prompt` and the entries in `tools` change.
3. **A later skill's lookup tool** works without a Go change, but she says the general "one moment" line instead of the "let me check" line.
4. **Tools must answer within 8 seconds.** Reading the agent's skills adds one small query per tool call.
5. **One config per agent on the calling server.** That is why drafts need separate storage and are left for later.

### 11.3 Database changes (supabase3, `public` schema only)

Six small migrations, each deployed with the phase that needs it. Numbers continue after `20261214000040`.

```sql
-- M1: agent names (step A)
alter table public.agents
  add column name_source text not null default 'auto' check (name_source in ('auto','user')),
  add column color smallint not null default 0;          -- index into a fixed palette, set at creation
-- then: auto_agent_name(agent) = "Business · Skill", plus " 2" when taken; rename generic names; create_agent uses it
create unique index agents_name_per_workspace on public.agents (workspace_id, lower(name));
-- trigger: a rename from the dashboard sets name_source = 'user' (same idea as mark_user_edit)

-- M2: skills (phase 1)
create table public.agent_skills (
  agent_id      uuid not null references public.agents(id) on delete cascade,
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  skill_key     text not null check (skill_key ~ '^[a-z_]{2,40}$'),
  role          text not null check (role in ('main','helper')),
  enabled       boolean not null default false,
  enabled_at    timestamptz,                             -- empty + not enabled = "Setting up"
  settings      jsonb not null default '{}'::jsonb,
  skill_version int not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (agent_id, skill_key)
);
create unique index agent_skills_one_main on public.agent_skills (agent_id) where role = 'main' and enabled;
alter table public.agent_skills enable row level security;
create policy "members read" on public.agent_skills for select
  using (public.is_member(workspace_id) or public.is_platform_admin());   -- no write policy: only the server writes
insert into public.agent_skills (agent_id, workspace_id, skill_key, role, enabled, enabled_at)
  select id, workspace_id, type, 'main', true, now() from public.agents;
-- init_agent_children also adds the main skill row for every new agent

-- M3: catalogue flags, discounts, open result lists, test bookings (phase 2)
alter table public.catalog_items
  add column bookable  boolean not null default false,
  add column orderable boolean not null default false;   -- both false = information only
update public.catalog_items c set bookable = (a.type = 'booking'), orderable = (a.type = 'order')
  from public.agents a where a.id = c.agent_id;
alter table public.order_quotes add column discount_minor bigint not null default 0, add column discount_note text;
alter table public.orders       add column discount_minor bigint not null default 0, add column discount_note text;
alter table public.campaign_targets drop constraint campaign_targets_outcome_check,
  add constraint campaign_targets_outcome_check check (outcome ~ '^[a-z_]{2,40}$');
alter table public.calls drop constraint calls_outcome_check,
  add constraint calls_outcome_check check (outcome ~ '^[a-z_]{2,40}$');   -- allowed values are checked by the registry
-- get_available_slots: add "and not b.is_test", so test bookings never take a real time

-- M4: setup chat per skill (phase 4)
alter table public.orchestrator_sessions add column skill_key text,
  drop constraint orchestrator_sessions_mode_check,
  add constraint orchestrator_sessions_mode_check check (mode in ('onboarding','knowledge','campaign_script','skill'));

-- M5: history and links (phases 3a and 3b)
alter table public.agent_blueprint_versions
  add column changes jsonb not null default '[]'::jsonb,  -- [{target, key, before, after}]
  add column skill_key text;
alter table public.bookings add column engine_call_id text, add column conversation_id uuid references public.conversations(id) on delete set null;
alter table public.orders   add column engine_call_id text, add column conversation_id uuid references public.conversations(id) on delete set null;
alter table public.leads    add column engine_call_id text, add column conversation_id uuid references public.conversations(id) on delete set null,
  add column booking_id uuid references public.bookings(id) on delete set null,
  add column order_id   uuid references public.orders(id)   on delete set null;

-- M6: clean-up (phase 5)
-- init_agent_children, create_agent, admin_agents and admin_workspace_detail read agent_skills; then drop agents.type
```

- **`agents.type` stays until phase 5** and is always kept equal to the main skill, so half-finished work never breaks a page.
- **Booking settings:** today the `booking_settings` row is created only for Booking agents. Without it, no free times are ever found. Adding the Bookings skill must create it.
- **Catalogue `kind` (service or product) stays.** The new flags are separate, because one item can be both bookable and orderable. When a skill is added, the owner ticks which items it covers. Items with a duration are pre-ticked for Bookings, and items with a price and no duration for Orders.

### 11.4 The skill contract

This completes the example in section 4.

```ts
type Skill = {
  key: string; name: string; description: string; version: number;
  roles: Array<"main" | "helper">;
  helpersAllowed: string[];                      // when it is main; the 8 combinations come from here
  prompts: {
    calling:   { main: string; helper?: string };   // keys in prompt_templates
    messaging: { main: string; helper?: string };
    setup: string;                                  // questions for the setup chat
  };
  promptVars: (ctx) => Record<string, unknown>;  // each block is rendered with its own skill's values only
  tools: SkillTool[];                            // declaration + run(args, ctx)
  coreTools?: Record<string, ToolDecl>;          // e.g. Sales' version of capture_lead, only as main
  settings: ZodSchema;
  requirements: Array<{ key; label; required: boolean; done: (k) => boolean }>;
  collectFields: string[];
  completesNextSteps?: string[];                 // Bookings: visit, demo · Orders: order
  outcomes: string[];
  onAdd?: (ctx) => Promise<void>;                // Bookings: create booking_settings
  onOff?: (ctx) => Promise<void>;                // cancel queued confirmation calls
};
```

- **Tool order is fixed:** core tools, skill tools in registry order (sales, booking, order), call-only core tools, then `end_call`. This is today's order, which phase 1 needs for its exact-copy check.
- **Every tool call checks the skill** in `runRuntimeTool`, as `toolsForType` does today.
- **Discount rules are core, not Sales,** because Orders also needs them and a skill never uses another skill. The card shows under Sales, or under Orders when Sales isn't on.

### 11.5 What must be ready before going live

| | Required (stops it) | Recommended (only shown) |
|---|---|---|
| **Every agent** | Business name and what it does | Handoff number, location or service area |
| **Sales** | At least one product or service, and the next step | Who buys and why, common doubts, the playbook |
| **Bookings** | One bookable service with a duration, weekly booking hours | Details to collect, slot rules |
| **Orders** | One orderable product with a price, and delivery or pickup | Payment methods, details to collect |

- **Checked on the server** in `agent-control`, not only on the page. If something is missing it returns a plain list, and the page shows "Fix" buttons. Pausing and resuming don't check it again.
- **Main skill:** on from creation. **Helper before the first go-live:** turns on by itself when its required setup is complete. **Helper added to a live agent:** the owner presses "Turn on".
- **Finishing setup without the AI:** today only the setup chat moves an agent from draft to ready. A new `finish_setup` action does the same when the required setup is complete, and closes the open setup session.
- **Standard texts:** going live fails today when the AI is down and the greeting is still missing. `ensureShortTexts` must then use standard texts (English and Sinhala, English for other languages) without saving them, so the next successful AI call writes the real ones. A missing playbook doesn't stop anything; she uses the business information.
- **Going live must be all or nothing:** today the agent is marked live before its prompt is built. If building fails, set the old status back and show a plain message.

### 11.6 Server functions

| Function | What it does |
|---|---|
| **`agent-skills`** (new) | `create` (main, helpers, name) · `suggest` ("Describe your business") · `add` · `turn_on` · `turn_off` · `set_main` · `save_settings`. Owners and admins only. Checks the package, the allowed combinations and the settings, then rebuilds the prompt |
| **`agent-change`** (new) | Every edit by hand, plus `undo` and `restore`. Input: agent, skill, and a list of `{target, key, value}`. Uses the same shared module as the setup chat (`_shared/agent-changes.ts`), so both check and record changes the same way |
| `orchestrator-chat` | Uses the shared module. Works per skill. Returns `ai_unavailable` instead of an error code |
| `agent-control` | `finish_setup`, the ready check, and all-or-nothing go-live |
| `agent-compile`, `engine-tools`, `messaging-worker`, `playground-chat` | Read skills instead of the type |
| `confirmation-dispatcher` | Automatic booking confirmations for every live agent with **Bookings on**, main or helper. Today it's only for the Booking type |
| `campaign-manage`, `engine-webhook`, `sales-playbook` | Results and checks from skills |

**When a change is live.** Today most changes wait up to 5 minutes for the sweep. `agent-change` and the setup chat rebuild the prompt right after saving. The receipt says "Saved · live now", or "Saved · live within 5 minutes" if that rebuild fails. On an agent that isn't live yet it just says "Saved". Calls already running keep the old prompt.

**Undo and history.** Each change stores the value before and after in `agent_blueprint_versions.changes`. Undo and Restore write the old value back as a new change. If the value was changed again since, the owner is asked first. We keep the last 200 changes per agent. No separate `agent_changes` table is needed.

**Values edited by hand are locked,** and today the setup chat can't change them at all. When the owner clearly gives a new value in the chat ("Colour is now 9,000"), it asks for a one-line confirmation and then saves it. Imports and the AI's own suggestions never change a locked value.

**Switching the main skill.** The old main becomes a helper if the new combination allows it, otherwise it is switched off with everything kept. The dialog lists what will change before the owner confirms.

**Switching a skill off:**
- Queued confirmation calls of that skill are cancelled, and its "Confirm by phone" button is hidden.
- Running campaigns continue, but booking confirmation campaigns are paused when Bookings is switched off. The dialog says so.
- A call already running gets "not available" from that skill's tools, and she offers that the team will follow up.

### 11.7 Prompt changes

| Today | New | Phase |
|---|---|---|
| `calling.base`, `messaging.base` | **Unchanged.** The main steps and the "ALSO ON THIS CALL" part both go into the existing `{{type_flow}}` | |
| `elevenlabs.sinhala_speech`, `elevenlabs.voice_output_rules` | **Unchanged** | |
| `calling.type.<type>` | `skill.<key>.calling.main`, same text, plus the Sales change below | 2 |
| `messaging.type.<type>` | `skill.<key>.messaging.main`, same text, plus the same Sales change | 2 |
| | `skill.booking.calling.helper`, `skill.order.calling.helper`, and the two chat versions | 2 |
| `orchestrator.type.<type>` | `skill.<key>.setup` | 4 |
| | `orchestrator.mode.skill`: setting up one added skill | 4 |
| `orchestrator.base` | "Agent type" becomes the list of skills. The tool list follows the skills | 4 |
| `calling.outbound` | The fixed result list in rule 6 becomes `{{campaign_outcomes}}`, filled from the skills | 2 |

In phase 1 the skills still point to today's `calling.type.*` and `messaging.type.*` texts, so the result can be compared character by character. All texts stay editable in the admin dashboard.

**Draft helper texts** (final wording is tested in phase 2):

```
skill.booking.calling.helper
BOOKING: when the customer wants to come in or agrees to a visit, book it on this call.
1. Find out which service and which day or part of the day suits them, then check availability.
2. Offer up to two or three available times. Let them choose.
3. Collect their name{{#collect_extra}}, {{collect_extra}}{{/collect_extra}}. Read back the service, day, time and name in one sentence. After a clear yes, create the booking.
4. If nothing fits, offer the nearest times, or offer that the team will contact them.
Then go back to your main job. Don't bring up booking before they show interest.

skill.order.calling.helper
ORDERS: when the customer wants to buy now, take the order on this call.
1. Confirm each item, the quantity and any required options.
2. Ask: delivery or pickup{{#delivery_areas}} (delivery covers {{delivery_areas}}){{/delivery_areas}}. For delivery, collect the address.
3. Get the total from quote_order and say it clearly. Never calculate totals yourself.
4. Read back the items, total, delivery or pickup and payment method. After a clear yes, place the order.
Then go back to your main job. Don't push an order before they show interest.

skill.booking.messaging.helper
BOOKING (when they want to come in): service → check_availability → up to 3 times, one per line → name{{#collect_extra}}, {{collect_extra}}{{/collect_extra}} → summarise and ask to confirm → create_booking → confirm with the *day and time*. Then go back to your main job.

skill.order.messaging.helper
ORDERS (when they want to buy now): items, options and quantities → delivery or pickup and address → quote_order → itemised summary with the *total* → confirm → create_order → payment instructions exactly as configured. Then go back to your main job.
```

**Sales with a helper: who finishes the next step.** Today step 7 always saves a lead for the team. If the next step is a visit and Bookings is on, she must book it, not promise a call back. Added to step 7 of the Sales main text:

```
{{#next_step_done_now}}You can finish this yourself on this call: follow the matching part of ALSO ON THIS CALL below, then record it with capture_lead (intent "ready_to_buy"). Don't say the team will arrange it.{{/next_step_done_now}}
```

The core sets `next_step_done_now` when a switched-on helper can complete the chosen next step (`completesNextSteps`). Without a matching helper the text is exactly as today.

**Other prompt rules**
- **Opening hours and booking hours are shown separately.** Today booking hours replace the opening hours in the prompt, which is wrong for a Sales agent that also takes bookings.
- **Catalogue heading:** Sales as main, or Bookings and Orders together, "Products & services". Only Bookings "Services". Only Orders "Products". If both are on, each item says whether it can be booked, ordered or both.
- **Length limits:** a helper block is at most 700 characters for calls and 400 for chat. The business information keeps today's limits (24,000 and 40,000). The largest live prompt is already about 33,000 characters, so every combination is also measured for its first-reply time (section 6).

### 11.8 Discounts

Stored in `agent_blueprints.data.pricing.discount`:

```json
{ "type": "percent", "value": 5, "when": ["paid_in_full"], "min_qty": null,
  "refuse_line": "That's the best price I can give. I can ask the owner to call you." }
```

- **The server works out the lowest price** of each item, rounded up to a whole unit, and adds it to the catalogue line in the prompt: `Colour: 9,000 LKR (lowest with discount: 8,550)`. Items without a price or with a "from" price get none.
- **Prompt rule:** never mention the lowest price first. Offer it only when the customer asks for a discount and meets the condition. If they push for more, use the owner's line.
- **Chat:** the reply check already blocks amounts that aren't in the business information. The lowest price is now in there, so it passes, and any lower price is blocked.
- **Orders:** `quote_order` gets an optional `discount_reason`, only when a limit is set. The server calculates the discount on the items, not on delivery, checks `min_qty` itself, and saves `discount_minor` and the reason. Conditions it can't see, such as paying in full today, are saved with the order so the owner can check them.
- **Calls:** prompt rule only, as described in 11.1.
- **No limit set:** the prompt and tools stay as they are today. She gives no discounts and offers to pass the request to the owner.

### 11.9 Results and links

- `create_booking`, `create_order` and `capture_lead` save the call id (`engine_call_id`) or the chat they came from.
- **Won leads:** when a booking or order is made, the customer's newest open lead with the same agent, up to 30 days old, becomes `won` and gets the link. If the lead is saved after the booking in the same call or chat, it is linked then. Cancelling the booking or order keeps the link and shows "cancelled".
- **Call result label:** taken from the tools that really succeeded (`create_order` → `ordered`, `create_booking` → `booked`), and only otherwise from the AI summary. If both happened, the main result is `ordered` and the page shows both links.
- **Reference numbers** (B-1001, O-1001) count per agent, so lists with "All agents" always show the agent next to the number.
- **Test bookings** are hidden from the calendar, the same as test orders and leads.

### 11.10 Setup chat

- **Questions:** 5 for the main skill plus 3 for each helper, at most 11. New setting: `orchestrator_questions_per_helper`. `orchestrator_max_questions` stays 5.
- **Order:** business basics, then the main skill, then each helper. Never a question about a skill that isn't chosen.
- **Adding a skill later** opens a `skill` session with at most 3 questions, only about what that skill still misses.
- **Tools:** `set_availability` and `save_sales_notes` depend on the skills, not on the type.
- **When the AI is down:** the message is already saved before the AI is called. The page retries by itself every 30 seconds for 5 minutes, then shows a "Try again" button. The cards keep working.
- **Imports:** found items come back as suggestions and are saved only after "Add all" or "Review". Today the chat saves them directly.

### 11.11 Files to change

| Area | Files |
|---|---|
| **New, server** | `_shared/skills/` (section 4), `_shared/agent-changes.ts`, `agent-skills/`, `agent-change/` |
| **Prompt and tools** | `compiler.ts`, `compile-agent.ts`, `runtime-tools.ts`, `commerce-tools.ts`, `messaging-agent.ts`, `elevenlabs.ts:195`, `sales-playbook.ts`, `sales-playbook-writer.ts` |
| **Setup** | `blueprint.ts` (requirements), `orchestrator-tools.ts`, `orchestrator-chat/`, `sales-playbook/`, `agent-control/` |
| **Calls and campaigns** | `campaigns.ts`, `campaign-manage/`, `confirmations.ts`, `confirmation-dispatcher/`, `engine-webhook/` |
| **Dashboard, type checks** | `nav.ts`, `AppLayout.tsx`, `useAgents.ts`, `NewAgentPage`, `BuilderPage`, `DashboardPage`, `AgentsPage`, `BlueprintPanel`, `sections.tsx`, `BookingsPage`, `AdminOps` |
| **Dashboard, other** | `SetupShell`, `SetupStepper`, Leads, Orders, Contacts, Calls and Campaign detail pages |
| **Database functions** | `init_agent_children`, `create_agent`, `admin_agents`, `admin_workspace_detail`, `get_available_slots`, `update_blueprint_field` |

**Customers must never hear the agent's name.** Today `compiler.ts`, `campaigns.ts` and `sales-playbook-writer.ts` use it when the business name is empty. With private names like "Colombo branch" they must use "this business" instead.

**Hand editing already exists** for business details, services, booking hours, FAQs, handoff and the playbook. Those forms are kept and moved into the side sheets. New parts: saving through `agent-change`, Undo, discounts, and the forms that are missing today. Those are delivery and pickup on/off, the delivery fee and free-delivery minimum, payment methods, and the Sales answers (who buys and why). The next step can already be set by hand in the playbook, so the ready check must accept it from there too. Without these forms, setup can't be finished with the AI switched off.

### 11.12 Build order and checklist

Build in this order: **A → 0 → 1 → 2 → 4 → 3a → 3b → 5.** Phase 4 comes before the screens because the Teach step needs the per-skill questions.

> **Status, 2026-12-24:** the code of phases 0 to 5 is finished and tested on this computer. **Nothing is deployed yet**, and no paid AI run or test call was done. Migrations: `20261224000041` to `20261224000044`. All offline checks: `./tools/test.sh`.
>
> The whole path was also clicked through in a browser, against a local copy of the database and the real edge functions: a new user went live **with the AI switched off**, and on a live agent a skill was added, switched on, switched off and put back.
>
> **M6 is not in `supabase/migrations/`.** It waits in `supabase/after_deploy/`, because the old functions and dashboard stop working after it. Move it to `supabase/migrations/` and run it last, after a database backup.
>
> **Phase A is not built**, except: a name field when creating an agent, renaming on the agent page, and the agent's name in the Orders and Leads lists and the contact timeline when there is more than one agent.
>
> Small differences from the text above:
> - `bookable` and `orderable` have no fixed default. The database fills them in for new items from the agent's skills and the item's duration.
> - `agent-skills` also has `status`, `set_items` and `save_discount`. `suggest` powers "Describe your business".
> - An agent can only record results that belong to its skills. A Sales agent without helpers no longer has "booked" and "ordered". This is the only change for agents with one skill.
> - A booking confirmation campaign now needs the Bookings skill.
> - New agents are made with the database function `new_agent`, which accepts any skill that has a main text. `create_agent` goes away with M6.
> - A helper that is ready switches on at go-live, or when the prompt is built. On a live agent the owner switches it on.
> - The setup path is for agents that have never been live. After that, the same steps are tabs on the agent page. Old addresses still work.
> - The words "she" and "her" are used for the agent on the new screens.

**A. Agent names and agent selector**
- [x] M1, automatic name, rename ✎, colour, one-time rename, "this business" instead of the agent name
- [x] Agent selector, agent column, filter chip, `?agent=`, combined calendar (built 27 December; migration `20261224000045_agent_names.sql`)
- Done when: two agents in one account can be told apart on every Business page, and with one agent nothing looks different

**0. Safety net**
- [x] Save every agent's calling prompt, chat prompt and tool list as the reference. It holds business data, so it stays **outside git**
- [x] Repository tests with 6 made-up agents: each type, local and global
- [x] Conversation test set (`tools/conversation-test`, 52 moments)
- [ ] Baseline run (OpenRouter, only after your OK)
- Done when: one command shows every difference from the reference

**1. Skills inside, same outside**
- [x] M2, the registry, three skill folders, `loadAgentSkills`
- [x] Compiler, tools, chat agent, ElevenLabs layer and playbook read skills
- [x] `agents.type` kept equal to the main skill
- Done when: the difference from the reference is **empty**, and all existing tests pass

**2. Main and helper**
- [x] M3, new prompt keys, helper texts, `next_step_done_now`, separate hours, catalogue flags
- [x] Discount rule in the prompt, chat check and `quote_order`
- [x] Automatic confirmations for helpers, results from skills, rules for switching a skill off
- [x] `agent-skills` function with all combination checks
- [ ] Deploy (after your OK), quality run of the conversation test set, and the test call
- Done when: the 8 combinations pass section 6 on calls and chat, local and global. A test call books a visit on a Sales agent

**4. Setup chat per skill**
- [x] M4, `skill.<key>.setup`, `orchestrator.mode.skill`, question limits, confirmation for locked values
- Done when: each combination is asked only its own questions, and adding a skill asks at most 3

**3a. Guided setup**
- [x] `changes` and `skill_key` from M5, `agent-change`, Undo, live status in receipts
- [x] Required and recommended setup, `finish_setup`, standard texts, all-or-nothing go-live
- [x] The 5 steps, Skills screen, cards and side sheets, suggestions from files, AI-down state
- Done when: a new user goes live **with the AI switched off**, and a missing requirement stops go-live on the server too

**3b. Agent page and changes**
- [x] The rest of M5: links and result labels
- [x] Agent page, skill map, add-skill flow, "+ Add" menu, History with Restore, discount card, contact timeline
- [x] Confirmation dialog for bigger changes on a live agent (no draft bar yet)
- Done when: Bookings can be added to a live Sales agent, used on a test call, switched off and restored, without our help

**5. Clean-up**
- [x] All type checks gone from the code, dummy skill test, guide: `reports/HOW_TO_ADD_A_SKILL.md`
- [x] M6 written and tested, old templates switched off (not deleted)
- [ ] Run M6 on supabase3, last, after a backup and your OK
- Done when: searching the code for the agent type finds nothing, and the dummy skill works without a core change

**In every phase**
- **Deploy order:** database, then edge functions, then the dashboard. New answers from the server only add fields, so the old page keeps working until Vercel finishes.
- **Before each deploy:** all tests and type checks pass, the changed functions and templates are backed up, and you give the OK.
- **To go back:** restore the backed-up functions and switch the previous template version on again. M1 to M5 only add columns and loosen checks, so old code keeps working with them. **M6 can't be undone that way,** so it comes last, after a database backup.
- **Only supabase3** and this repository. You commit and push `calling-agent-global`.
- **Test calls** only to the approved test number, from the local test account. No OpenRouter test run without your OK.
