// JSON action protocol for the Orchestrator (the ai-generate transport has no native function calling).

export type Envelope = {
  reply?: string;
  actions?: Array<{ tool: string; args?: Record<string, unknown> }>;
  question?: { text?: string; suggestions?: string[]; topic?: string; why?: string } | null;
  /** The owner agreed (true) or not (false) to replace the values they were just asked about. */
  confirm_locked?: boolean | null;
  /** For every open question "playbook or new": the owner's answer, null when they didn't say. */
  playbook_choices?: Array<"new" | "playbook" | null> | null;
  finish?: { summary?: string; defaults_applied?: string[]; recommended_next?: string[] } | null;
  off_topic?: boolean;
};

export const PROTOCOL = (actions: string, allowQuestion: boolean, allowFinish: boolean, pending: string[] = [], choices: string[] = []) => `
OUTPUT FORMAT (MANDATORY)
Reply with ONE JSON object and nothing else:
{"actions": [{"tool": string, "args": object}], "reply": string, "question": {"text": string, "suggestions": [string], "topic": string, "why": string} | null, "finish": {"summary": string, "defaults_applied": [string], "recommended_next": [string]} | null, "off_topic": boolean${pending.length ? ', "confirm_locked": true | false | null' : ""}${choices.length ? ', "playbook_choices": ["new" | "playbook" | null] | null' : ""}}
- "actions": FIRST. The actions that save everything from the owner's last message (empty only when there is nothing to save). Nothing is saved without an action. Available actions:
${actions}
- "reply": your short message to the owner. Only say that something is saved, added or changed when its action is above. Do NOT put your question here.
- "question": ${allowQuestion ? "this is how you ask_question — exactly one question with 2–4 short suggestions, or null. \"why\": in one short sentence, how the answer helps the agent with customers, in the owner's language." : "must be null (no questions allowed now)."}
- "finish": ${allowFinish ? "this is finish_onboarding — fill it when setup is complete or no questions remain, else null." : "must be null."}
- "off_topic": true is decline_off_topic — set it when the request is unrelated (then reply, actions, question and finish are ignored).
${pending.length ? `- "confirm_locked": the owner was just asked whether to replace values they set themselves: ${pending.join(" · ")}. true if their last message says yes, false if it says no, null if it is about something else. Don't send an action for these values.\n` : ""}${choices.length ? `- "playbook_choices": the owner was asked whether she should use the new detail or what the sales playbook says: ${choices.map((c, i) => `${i + 1}) ${c}`).join(" · ")}. One value for each, in this order: "new", "playbook", or null when their last message doesn't answer it. Don't send an action for these: the system saves them, also in the playbook.\n` : ""}Use plain text in strings (no markdown). Never include anything outside the JSON object.`;

