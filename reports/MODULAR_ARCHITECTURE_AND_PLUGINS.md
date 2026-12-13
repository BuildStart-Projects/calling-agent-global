# Modular agents and plugins: plan

Status: **plan only, nothing is built** (2026-12-13). Based on the current code and the live supabase3 data.

---

## 1. Short answer

**Yes, do it.** One agent, with plugins the owner switches on and off, is a better design than three fixed agent types. I recommend four conditions:

1. **Plugins are modules in our own code, not a marketplace.** We build them, users switch them on and configure them. No outside code runs in our system.
2. **Keep a starting choice, but as a template.** A blank agent with a list of plugins is harder for a salon owner than "Salon". The template only pre-selects plugins, and everything can be changed later.
3. **Each agent has one main goal.** Several plugins can be on, but the agent must know what to lead with. Otherwise a phone conversation gets confused.
4. **First rebuild the existing three as plugins with no change in behaviour.** Only then combine them, and only then add new ones.

**Why it's worth it**
- Every Starter and Free package allows **1 agent**. A restaurant that wants orders *and* table bookings can't have both today.
- The agent type is checked in **24 code files** (12 backend, 12 frontend). Every new type means touching most of them.
- The type can't be changed after the agent is created. A wrong first choice means deleting the agent and starting again.
- It's the cheapest moment to do it: 9 agents exist, all test accounts.

---

## 2. Where we are today

| Part | Today | Ready for plugins? |
|---|---|---|
| Go engine | Receives a list of tools and sends every tool call to Supabase | **Yes.** No change needed to start |
| Tool code | Booking, order and base tools are already separate lists | Mostly. The list is chosen by type |
| Data | `bookings`, `orders` and `leads` are separate tables, linked to an agent and not to its type | **Yes.** Nothing to move |
| Prompts | One base + one block per type ("Your main job is…") | **No.** Two blocks would contradict each other |
| Knowledge | One shared catalogue, one list of "details to collect", one set of hours | **Partly** (section 5) |
| Setup chat and readiness score | One list of questions per type | Needs splitting per plugin |
| UI | Menu, tabs and pages check the type; there is no real agent page | **No.** The biggest visible part of the work |

---

## 3. The design

```
                         AGENT
  ┌───────────────────────────────────────────────┐
  │ CORE, always on                               │
  │ business info · catalogue · FAQs · voice      │
  │ hand over to a person · call back · leads     │
  │ do-not-contact · campaigns · end call         │
  ├───────────────────────────────────────────────┤
  │ PLUGINS, switched on by the owner             │
  │ [Bookings ★ main]  [Orders]  [Sales]  [next…] │
  └───────────────────────────────────────────────┘
                          │ compile (base + one block per plugin + their tools)
          ┌───────────────┼────────────────┐
     Go engine       WhatsApp chat    Dashboard UI
       calls            agent        (tabs and pages)
```

**Core or plugin?** If every business needs it, it's core. If only some do, it's a plugin. Lead capture stays in core: 15 of the 71 leads came from booking and order agents.

### What a plugin contains

One folder per plugin, with everything about it in one place:

| Part | Booking example |
|---|---|
| Name, icon, description, version | "Bookings" |
| Tools the agent can use | `check_availability`, `create_booking`, `cancel_booking`… |
| Prompt block for calls and for WhatsApp | "When the customer wants an appointment: …" |
| Settings, with validation | slot length, buffer, notice time, confirm automatically |
| Required setup items | a service with a duration, weekly hours |
| Questions for the setup chat | "Which days are you open for appointments?" |
| UI | settings page, data page (calendar), menu item |
| Extras | quick campaign "Confirm tomorrow's bookings", confirmation calls |

```ts
definePlugin({
  key: "booking", version: 1, markets: ["global", "local"],
  settings: BookingSettings,            // validated on save
  tools: [checkAvailability, createBooking, /* … */],
  prompts: { calling: "plugin.booking.calling", messaging: "plugin.booking.messaging" },
  requirements: [services, weeklyHours],
  setupActions: [setAvailability],
  onEnable,                             // e.g. create default booking settings
});
```

Prompt texts stay in `prompt_templates`, so they can still be changed without a deploy.

### Database: one new table, one new column

```sql
agent_plugins (
  agent_id, workspace_id, plugin_key,   -- primary key: (agent_id, plugin_key)
  enabled, settings jsonb, enabled_at, updated_at
)
agents.main_plugin                      -- what the agent leads with
```

- `bookings`, `orders`, `leads`, `booking_settings` and `availability_rules` stay as they are.
- Members can read `agent_plugins`. Only owners and admins can change it, through one server function that checks the package, validates the settings and recompiles the agent.
- `agents.type` stays until the end as a safety net, then goes.

### Rules the server enforces

- A tool runs only if its plugin is on for that agent. This is checked on **every call**, not only in the prompt.
- **Switching off never deletes data.** Old bookings stay visible. The agent stops taking new ones, and automatic confirmation calls stop.
- A failing plugin returns a normal "couldn't do it" to the agent. It must never end the call.

---

## 4. What the user sees

**Creating an agent**
1. "What kind of business is it?" Salon → Bookings. Restaurant → Orders + Bookings. Course or service seller → Sales. Or "Start blank".
2. The setup chat asks only what the chosen plugins need.

**The agent page** (it doesn't exist today; the dashboard currently opens Voice & settings instead)

```
Anna's Salon                                    ● Live   [Pause]
Overview | Knowledge | Plugins | Voice | Messaging | Test | Connect
──────────────────────────────────────────────────────────────────
 📅 Bookings   ★ Main goal     On    12 this week      [Open]
 🛍 Orders                     On    2 things missing  [Finish setup]
 🎯 Sales                      Off                     [Turn on]
 🔜 Payment links              Coming soon
```

**Opening a plugin** always shows the same three tabs:

| Plugin | Data | Setup | Rules |
|---|---|---|---|
| **Bookings** | calendar, upcoming and past bookings | services, weekly hours, days off | slot length, buffer, notice, confirmation calls |
| **Orders** | order list with statuses | products, options, prices | delivery areas, fee, pickup, payment methods |
| **Sales** | interested customers and their stage | sales playbook | next step, questions to ask |

- The left menu shows Bookings and Orders when a plugin is on, or when old data exists. Leads is always shown.
- **Existing problem this fixes:** Leads is hidden for accounts with only booking or order agents, although those agents do save leads.
- Most of these screens already exist (`BookingsPage`, `OrdersPage`, availability, playbook). They mainly need to move.

---

## 5. The hard parts

Switching tools on and off is easy. These need real care:

| Problem | Solution |
|---|---|
| **Prompts that contradict each other.** Each type says "Your main job is…" | One goal line from the main plugin. Every other plugin becomes "When the customer wants X, do this" |
| **Too many tools make the voice agent less reliable.** With all three on, a call has 15 tools; a Sales agent has 8 today. Our tests today showed GPT-6 Luna over-reacts to small wording changes about tools | Short tool texts, a limit of **3 plugins per agent** at first, and a test of every allowed combination |
| **Opening hours and booking hours are mixed.** If booking hours exist, the agent presents them as the opening hours. Wrong for a restaurant that takes bookings only in the evening | Separate them: opening hours in core, booking hours in the plugin |
| **Catalogue mixes services and products.** Today the type decides which one can be added | Each item says what it is: *bookable*, *orderable* or *information only*. Tools check it |
| **One "details to collect" list** (address for orders, preferred staff for bookings) | Each plugin gets its own list |
| **Sales and Orders overlap** | If Orders is on, the sales "next step" can place the real order. If not, it saves a lead, as today |
| **Longer prompts cost more** | Small effect: thinking is about 4% of the local call cost. Global (Gemini Live) must be measured |

---

## 6. How we build it

Each phase is finished and tested before the next one starts. Times are rough estimates.

| Phase | Work | Finished when | Time |
|---|---|---|---|
| **0. Safety net** | Save the compiled prompt and tool list of every agent as a reference | We can compare before and after automatically | 1 day |
| **1. Plugins inside, same outside** | Plugin registry, `agent_plugins`, move the existing agents over, replace the type checks in the backend | **Every agent's prompt and tools are exactly the same as before** | 3–4 days |
| **2. Combining plugins** | New prompt structure, main goal, separate hours, catalogue flags, details per plugin | Test conversations pass for every pair and for all three, on calls and WhatsApp, local and global | 4–5 days |
| **3. New UI** | Agent page, Plugins tab, plugin pages, templates, menu | A user can add Bookings to a Sales agent without our help | 5–6 days |
| **4. Setup chat per plugin** | Switching a plugin on starts a short chat with only its missing questions | Readiness is shown per plugin | 2 days |
| **5. First new plugin** | Build one small plugin to prove the design | Built **without changing core code** | 2–3 days |
| **6. Clean-up** | Remove `agents.type` and the old templates | No type checks left | 1 day |

About 4 weeks in total. The UI can be released behind a feature flag, first for test accounts.

**Rollback:** until phase 6 the old type is still stored. Through phase 1 we can go back by restoring the previous functions. From phase 2, agents with several plugins would go back to their main one.

**What stays untouched:** the voice and phone code in the Go engine, the wacaller CRM and the other Supabase instances. One small engine change is useful later for the local voice: it has two fixed lists of tool names (which tools look something up, which only save). New tools work without it, but sending this with each tool is cleaner.

---

## 7. Later plugins

| Idea | What it adds |
|---|---|
| Payment links | Sends a payment link on WhatsApp after an order or booking |
| Google Calendar | Keeps bookings in sync. This is a **connection** for the Bookings plugin, not a separate skill |
| Order or delivery status | "Where is my order?" |
| Feedback | Calls or messages after a visit and saves the rating |
| Quotations | Collects the requirements and prepares a quote |
| Own system (API) | Calls the customer's own software. Powerful, but needs strict security: allowed addresses only, time limits, signed requests. **Not early** |

**When to build one:** several customers ask for the same thing, and it needs its own action or data. If a FAQ or an instruction solves it, it isn't a plugin.

---

## 8. Risks

| Risk | Protection |
|---|---|
| Live agents change behaviour during the rebuild | Phase 0 comparison; no release if a prompt or tool list differs |
| Users switch on everything and the agent gets worse | Plugin limit, one main goal, and a plugin only becomes active when its required setup is complete |
| Too many options confuse small businesses | Templates, good defaults, and the setup chat does the work |
| Plugins slowly become tangled | A plugin may use core but never another plugin directly |
| We build the platform and never use it | Phase 5 is part of the plan |

---

## 9. Decisions needed from you

| # | Question | My recommendation |
|---|---|---|
| 1 | What do users call them? | **"Skills"** in the app, because owners think "my agent can take bookings". "Plugin" stays our internal word |
| 2 | Extra charge for plugins? | **No.** Include Bookings, Orders and Sales in every package. The table lets us limit later ones by package |
| 3 | How many per agent? | **Up to 3** at first |
| 4 | Local, global or both? | **Both.** One code base; release to local test accounts first |
| 5 | Calendar per agent or per business? | **Per agent**, as today. Sharing one calendar between agents can come later |
| 6 | First new plugin? | **Payment links**, if customers ask for it. It's small and works with both Bookings and Orders |

**Recommended start:** phases 0 and 1. They change nothing for users and make everything after them cheaper.
