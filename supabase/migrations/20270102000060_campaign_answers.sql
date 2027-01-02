-- Campaign results as a table: every campaign has its own columns (script.collect_fields: [{ key, label, type }]), suggested by
-- the script writer and confirmed by the owner. The customer's answers are saved per contact as { key: value }.
-- To go back: deploy the previous functions and activate calling.outbound 3 and campaign.script_writer 2 again.
alter table public.campaign_targets add column if not exists collected jsonb not null default '{}'::jsonb;

do $$
declare b text; anchor text;
begin
  -- The calling agent: what to find out gets its own block, and the note says what they answered.
  select body into b from public.prompt_templates where key = 'calling.outbound' and active;
  anchor := '{{#collect}} Collect: {{collect}}.{{/collect}}';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'calling.outbound: the details to collect were not found exactly once'; end if;
  b := replace(b, anchor, '');
  anchor := '{{/contact_vars}}';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'calling.outbound: the customer line was not found exactly once'; end if;
  b := replace(b, anchor, anchor || $t$
{{#collect}}FIND OUT ON THIS CALL (the owner needs an answer to each):
{{collect}}
Ask for these naturally, one at a time. Skip any they already told you, or that no longer applies (if they don't want a meeting, don't ask when). For a date and time get the exact day and time: if they only say "next week" or "in the evening", ask which day and what time. If they don't want to say, don't push.{{/collect}}$t$);
  anchor := '{{campaign_outcomes}}.';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'calling.outbound: the list of results was not found exactly once'; end if;
  b := replace(b, anchor, anchor || '{{#collect}} In its summary say what they answered to each point under FIND OUT ON THIS CALL.{{/collect}}');
  update public.prompt_templates set active = false where key = 'calling.outbound';
  insert into public.prompt_templates (key, version, body, active, notes)
    select 'calling.outbound', max(version) + 1, b, true, 'What to find out on the call has its own block' from public.prompt_templates where key = 'calling.outbound';

  -- The script writer: suggests the columns of the results table.
  select body into b from public.prompt_templates where key = 'campaign.script_writer' and active;
  anchor := '"collect_fields": ["details to collect"]';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'campaign.script_writer: the details to collect were not found exactly once'; end if;
  b := replace(b, anchor, '"collect_fields": [{ "label": "short column title, max 4 words", "type": "yes_no, date_time, date, number or text" }]');
  anchor := 'Never invent discounts, prices, dates or deadlines that the owner did not state.';
  if (length(b) - length(replace(b, anchor, ''))) <> length(anchor) then raise exception 'campaign.script_writer: the last rule was not found exactly once'; end if;
  b := replace(b, anchor, $t$collect_fields are the columns of the owner's results table, which has one row per customer. Choose only the answers the owner needs after each call to act on this campaign, 1 to 5 of them. If customers are asked to agree to or confirm something (a meeting, booking, order, delivery, pickup), the first column is a yes_no for that, followed by the details that matter when they say yes, such as the date and time or the product. Use date_time when both the day and the time are needed. Write the labels in the language of the owner's request. Leave out the phone number (the table already has it), and the customer's name unless the owner asked for it. questions_to_ask should cover these answers. Use [] only when there is nothing to find out.
$t$ || anchor);
  update public.prompt_templates set active = false where key = 'campaign.script_writer';
  insert into public.prompt_templates (key, version, body, active, notes)
    select 'campaign.script_writer', max(version) + 1, b, true, 'Suggests the columns of the results table, with their type' from public.prompt_templates where key = 'campaign.script_writer';
end $$;
