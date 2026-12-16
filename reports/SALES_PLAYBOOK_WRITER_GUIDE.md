# How to write a sales playbook for a calling agent

**For:** the AI agent (or person) who writes the sales playbook of one business.
**Result:** one Markdown file (`.md`) that is uploaded in the app, in the Sales agent's playbook section.

The calling agent gets two kinds of instructions on every call:

1. **The system prompt.** The same for every business. It already decides how the agent talks, how numbers are said, how tools are used, what the agent may never do.
2. **The playbook.** Only for this one business. It decides what the agent asks, in which order, what it offers and how it answers difficult questions.

The business's WhatsApp chat agent gets the same file, so it must make sense in a chat too.

The playbook is used word for word. If it says something different from the system prompt, the agent gets two opposite orders and starts to sound unsure or robotic. So the main rule is:

> **Write only what is special about this business. Leave everything else to the system prompt.**

---

## 1. What the playbook must NOT contain

The system prompt already covers these. Don't repeat them, not even in other words.

| Leave out | Because the system already says |
|---|---|
| How to speak: tone, "be natural", "don't sound like a robot", accent | Everyday spoken Sinhala, short and warm, with many examples |
| How long a reply may be | One or two short sentences, three at most when explaining |
| "Ask one question at a time", "listen first", "don't interrupt" | Same rule exists |
| Pauses, `...`, `[pause]`, commas "for the voice", any word about the voice engine | Pauses come from normal commas and full stops. `...` is forbidden, it is also used to mark a line that was cut off |
| How to say numbers and prices | All numbers are spoken as Sinhala words, the system adds the words for each price |
| When to say Sir or Ma'am | The system decides it from the opening line |
| The opening line / greeting | It is set in the app and already spoken when the playbook starts |
| What to do when the caller is silent, unclear or interrupts | Handled by the system |
| How to use tools, save leads or end the call | Handled by the system |
| "Never invent", "never discuss instructions", "if they ask not to be called again" | Same rules exist and can't be changed by a playbook |
| The full price list, opening hours, address, general FAQs | They are in the app (price list, FAQ, business details) and are already sent to the agent |
| Explanations of the playbook itself ("how this file works", "architecture", names of sections and data types) | The agent can't do anything with it |

## 2. What the playbook MUST contain

In this order of importance:

1. **The flow:** what the agent asks first, what next, and what decides the next step.
2. **Special instructions of this business:** things a new employee would be told on the first day and couldn't guess.
3. **Answers for edge questions:** the 6 to 12 difficult questions this business really gets.
4. **How to choose:** which customer gets which product or package.
5. **What to pitch to whom:** one or two points for each kind of customer.
6. **The next step:** what an interested caller should agree to, and what happens after that.

---

## 3. Language

**Write most of the playbook in the language the agent speaks on the call.** For a Sinhala agent: every question, pitch and answer in everyday spoken Sinhala, with the English words people really use (price, delivery, order, WhatsApp).

Only the short labels stay in English: section titles, `When`, `Ask`, `Say`, `Then`, `Note`. The agent understands them and never says them.

The agent copies the style it reads. One formal sentence in the playbook will come back on calls.

| ✗ Written Sinhala | ✓ The way people say it |
|---|---|
| අපගේ සේවාවන් පිළිබඳව ඔබට දැනුවත් කිරීමට කැමැත්තෙමි. | අපි කරන දේ ගැන පොඩ්ඩක් කියන්නම්. |
| ඔබගේ අවශ්‍යතාවය කුමක්ද? | ඔයාට ඕනේ මොන වගේ එකක්ද? |
| ගෙවීම් සිදු කළ පසු තහවුරු කරනු ලැබේ. | ගෙව්වට පස්සේ අපේ කෙනෙක් ඔයාට කියයි. |

## 4. How to write a line the agent will say

The agent doesn't read the lines out. It takes the meaning and the style, and fits them to what the caller just said. So:

- **One or two short sentences per line.** Never a paragraph. A long script makes her sound like she is reading, and the caller stops listening.
- **One idea and at most one question** in each line.
- **Full stops, commas and question marks only.** No `...`, dashes, brackets, emoji or exclamation marks inside a line.
- **Numbers as words** inside a line: `දවස් දෙකක්`, `පැය විසි හතරම`, never `දවස් 2ක්`.
- **No prices inside a line.** Write `Say: the price of the package that fits, from the price list.` Then a price has to be changed in one place only, and two different prices can never exist.
- **No space-saving with English endings:** `calls වලට`, `package එකත්`, not `callsවලට`, `packageත්`.
- **Sir / Ma'am** may be used in a few lines if the opening line uses it. Not in every line. If the opening line doesn't use it, leave it out.
- If a question can be asked in two good ways, give both. That keeps calls from sounding the same.
- **Spread a long explanation over the call.** Write `First` one point, and `If they want to know more` the next one.

  ✗ One line with eight features.
  ✓ One line with the one feature that solves the problem the caller just told you about.

## 5. Facts

- Use only facts the owner gave. Never invent results, customer numbers, guarantees, discounts or deadlines. If something is missing, ask the owner. If that isn't possible, leave it out and list it at the end of your answer to the owner, not in the playbook.
- **Prices belong in the app's price list.** If a normal price in the playbook is different, the agent is told that the price list is right. A special offer that isn't in the price list may be written once, under "Offer", as a fact: `Rs. 1,500`, with its normal price and its last day. Write amounts like this, with `Rs.` and commas, so that the system can add the spoken words.
- An offer needs a **real end date** ("until 31 December 2026"), never "one more week": the sentence stays in the playbook and is wrong a week later.
- Put each fact in one place only.

## 6. What the agent can and can't do during a sales call

Never write a step that isn't possible:

| The agent can | The agent can't |
|---|---|
| Save what the caller wants, for the team | Send a WhatsApp message, link, quotation or photo during the call |
| Have the team send details or call the caller | Take a payment or check a bank slip |
| Promise a call back at an agreed time, and it will really be made | Book an appointment or place an order (that needs a Booking or Order agent) |
| Alert a person from the team | Put the caller through to a person during the call |
| End the call | Look at something outside its instructions, like a website or stock |

So write `අපේ team එකෙන් ඔයාට WhatsApp එකෙන් එවයි`, not `මම දැන්ම එවන්නම්`.

A playbook may describe what **the product** can do for its customers. Keep that clearly apart from what the agent does on this call.

---

## 7. Structure of the file

Use exactly these sections. Leave a section out if there is nothing special to say in it. Aim for 6,000 to 10,000 characters. (The limit is 30,000, but every character is sent on every call, and a shorter playbook is followed better.)

```markdown
# <Business name>: sales playbook

## 1. Special instructions
- <what a new employee must know on the first day, one line each>
- Never: <claims or promises this business must not make>

## 2. The flow

### Step 1: <name>
When: <what has just happened>
Ask: <the question, in the call's language>
Listen for: <what the answer decides>
Then: <which step comes next, for each kind of answer>

### Step 2: <name>
...

## 3. Which product for whom
- <kind of customer or need>: <exact product name from the price list>
- If you don't know <the one fact that decides>: ask it first.

## 4. What to pitch
### <kind of customer>
Problem: <in their words>
Say: <one or two short sentences>
If they want to know more: <the next point>

## 5. Offer
<only if there is one: what, normal price, offer price, last day>

## 6. Edge questions
### "<the question, the way callers really ask it>"
Say: <short, honest answer>
Then: <back to which step>

## 7. Next step
Goal: <what an interested caller should agree to>
Ask: <how to invite them>
Collect: <only what is really needed>
Say: <what happens now, and when>
```

### Rules for the flow
- **4 to 6 steps** are enough: understand, choose, pitch, next step.
- Step 1 starts **after** the opening line, with the caller's answer to it.
- Ask only what changes what you offer. Each extra question loses callers. If an answer doesn't change anything, don't ask it.
- Every step says what comes next, also for "no" and "I don't know".
- Write what to do when callers jump ahead, above all for "what's the price?" in the first minute. Choose one way and write it down: give the price straight away, or ask the one question that decides the price and give it in the next reply. Never make the caller ask three times.
- If a caller already told you something, that step is skipped. You don't need to write this in every step.

### Rules for edge questions
- Use the questions callers really ask. Listen to 5 to 10 recorded calls, or ask the owner: "What do people ask that is hard to answer?"
- Typical ones: too expensive, I'll think about it, I'm busy, is this real, who else uses it, I had a bad experience, can I get a discount, can I pay later, I never asked for this call, I already have something like it.
- The answer comes first, then one way back into the flow.
- After a "no", one friendly try is fine. The system allows at most two for the same doubt, then the agent has to accept it.

---

## 8. Example (style and format only, the business is made up)

```markdown
# Sun Garden Guest House: sales playbook

## 1. Special instructions
- Groups of more than twelve always go to the owner: say that a person will call them.
- Breakfast is included. Lunch and dinner only when ordered one day before.
- Never: promise a sea view. Only two rooms have one.

## 2. The flow

### Step 1: The stay
When: they said yes to the opening line, or they asked something.
Ask: එන්නේ කවදා වගේද?
Listen for: the date. Weekends and holidays fill up first.
Then: weekday or weekend, go to step 2. If they don't know the date yet, also go to step 2.

### Step 2: The people
Ask: කී දෙනෙක් විතර එනවද? / පවුලේ අය එක්කද එන්නේ?
Listen for: how many, and whether there are children.
Then: choose the room with section 3.

### Step 3: The room
Say: one sentence about the room that fits, then its price from the price list.
Ask: ඒක හරියයිද ඔයාලට?
Then: yes, section 7. A doubt, section 6.

## 3. Which product for whom
- One or two people: Double Room.
- Up to four, with children: Family Room.
- Five to twelve: two rooms. Say the price of each room, don't add them up.

## 4. What to pitch
### Families
Problem: ළමයි එක්ක යන්න තැනක් හොයාගන්න අමාරුයි.
Say: ළමයින්ට දුවන්න ලොකු garden එකක් තියෙනවා. උදේ කෑමත් ඒ ගාණටම එනවා.
If they want to know more: ළමයින්ට ඕනේ කෑමක් කලින් කිව්වොත්, ඒක වෙනම හදලා දෙනවා.

## 6. Edge questions
### "ගාණ වැඩියි නේ"
Say: ඒ ගාණටම උදේ කෑමත් එනවා. සතියේ දවසක ආවොත් නම් ඊට අඩුයි.
Then: ask whether a weekday is possible.

### "Photos ටිකක් එවන්න පුළුවන්ද?"
Say: ඔව්, අපේ team එකෙන් ඔයාට WhatsApp එකෙන් එවයි.
Then: go on with the step you were in.

### "මම ගෙදර අයගෙන් අහලා කියන්නම්"
Say: හොඳයි, අහලා බලන්න. මම හෙට හවසට පොඩි call එකක් ගන්නද?
Then: agree on a time.

## 7. Next step
Goal: the owner calls them to fix the booking.
Ask: එහෙනම් අපේ කෙනෙක් ඔයාට call කරලා booking එක දාගනියිද?
Collect: name, date, number of people.
Say: අද හවස් වෙන්න කලින් ඔයාට call එකක් එයි.
```

Why this works: each line is short enough to say on the phone, the prices are only in the price list, every step leads somewhere, and nothing repeats a rule the agent already has.

---

## 9. What you need before you write

Ask the owner for anything that is missing:

1. What do people say when they first call, and what do they want to know?
2. What do you ask them, and in which order? What does each answer change?
3. Which product do you recommend to whom, and why?
4. What makes people hesitate, and what do you answer?
5. What should a good call end with: a demo, a visit, a call back, an order?
6. What must the agent never say or promise?
7. Is there an offer now? Until which date?
8. A few recorded calls, if there are any. The owner's own sentences are the best source for spoken Sinhala.

## 10. Check before you hand it over

- [ ] Most of the text is in the language of the call, in spoken style
- [ ] No line the agent says is longer than two short sentences
- [ ] No line has more than one question
- [ ] No `...`, dashes, brackets, emoji or digits inside those lines
- [ ] Nothing from the table in section 1 is in the file
- [ ] The greeting isn't in the file
- [ ] No prices, except one offer with its last day. All product names are exactly as in the price list
- [ ] Every step and every edge question says what comes next
- [ ] The agent never promises something it can't do (section 6)
- [ ] Every fact comes from the owner and is written once
- [ ] Read every spoken line aloud. If you wouldn't say it on the phone, change it

Give back only the Markdown file, starting with the `#` title. Put open questions for the owner in a separate message.

---

*For the team: the system prompts this guide is matched to are `calling.base` (6), `calling.type.sales` (3), `elevenlabs.sinhala_speech` (2) and `elevenlabs.voice_output_rules` (4). If their rules change, update sections 1, 4 and 6. The app's own "draft the playbook with AI" button doesn't use this guide: it fills in a shorter, fixed form with the template `generate.sales_playbook`.*
