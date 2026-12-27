# How to add a skill

A skill is something the agent can do, such as Sales, Bookings or Orders. This guide adds an example skill called `quotes`. The proof that these steps are enough is `supabase/tests/skills/new_skill_test.ts`, which adds a made-up skill this way and uses it.

**Rule:** a skill may use the core, never another skill. If you have to change the compiler, the tool runner, the campaigns or the calling server, stop: something belongs in the skill contract instead.

## 1. Server: one folder and one line

1. Create `supabase/functions/_shared/skills/quotes/skill.ts` with `defineSkill({ … })`. Every field is explained in `skills/types.ts`; the shortest example is `skills/booking/skill.ts`.
   - `roles` and `helpersAllowed`: can it be the main skill, a helper, or both, and which helpers can it have?
   - `requirements`: what must be filled in. `required: true` stops the skill from being switched on (and the agent from going live when it's the main skill). `card` is the dashboard card where it is filled in.
   - `outcomes`: results it can record, each proven by one of its tools that succeeded.
   - `onAdd`: runs when the skill is added, for example to create its settings row. It must be safe to run twice.
2. Put its tools in `skills/quotes/tools.ts`. A tool returns `{ ok: true, … }` or `{ ok: false, error }`. Prices, times and totals always come from the database, never from the model.
3. Add it to `SKILLS` in `skills/registry.ts`. The order there is the order in the prompts.
4. To allow it as a helper, add its key to `helpersAllowed` of the main skills that may have it.

## 2. Texts: a migration

Add these to `prompt_templates`. They can be edited later in the admin dashboard.

| Key | What it is |
|---|---|
| `skill.quotes.calling.main`, `skill.quotes.messaging.main` | As the main skill: the goal, a line with `---`, then the steps |
| `skill.quotes.calling.helper`, `skill.quotes.messaging.helper` | As a helper: when the customer wants it, what to do, then back to the main job |
| `skill.quotes.setup` | What the setup chat should find out |

Never write about style, message length or how to say numbers. The core does that, and the Sinhala voice depends on it.

A skill with its own data adds its own table, with row level security, in the same migration. Simple settings go in `agent_skills.settings` and need no table.

## 3. Dashboard: one entry and its forms

1. Add an entry to `SKILLS` in `frontend/src/features/skills/meta.ts`: icon, texts, an example call, its cards and its list in the left menu.
2. For a new card: add its id, title and summary in `features/knowledge/cards.ts`, a form in `features/knowledge/forms/`, one line in `features/knowledge/CardSheet.tsx`, and its id in `features/knowledge/useOpenCard.ts`. Forms save through `useChanges`, which gives you checks, history and Undo.
3. A new kind of value also needs an entry in `_shared/agent-changes.ts`, where it is checked and described in words.
4. For its own list page: add it to `app/nav.ts` with `skill: "quotes"`.

## 4. Tests

- The combination tests in `supabase/tests/prompts/combinations_test.ts` pick up new combinations by themselves. Update the number of combinations there and in `frontend/src/features/skills/skills.test.ts`.
- Add its typical moments to `tools/conversation-test`.
- Run `./tools/test.sh`. The comparison with the real agents must say **"No differences"**: a new skill never changes an agent that doesn't have it.

## Known limits

These lists are fixed in the database, so a skill that needs one adds a small migration:

- **Its own confirmation calls:** `confirmation_calls.kind` only knows bookings and orders.
- **Its own kind of campaign:** `campaigns.goal_type`.

The calling server says its general "one moment" line while a new tool runs.
