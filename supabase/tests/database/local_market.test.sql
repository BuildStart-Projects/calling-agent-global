begin;
select plan(45);

-- ───────── Global sign-up is unchanged ─────────
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values ('21111111-1111-1111-1111-111111111111', 'global@test.dev', '{"full_name":"Grace Hopper"}', 'authenticated', 'authenticated');
create temp table g as select id from public.workspaces where owner_id = '21111111-1111-1111-1111-111111111111';
select is((select market from public.workspaces where id = (select id from g)), 'global', 'self sign-up is global');
select is((select p.key from public.workspaces w join public.plans p on p.id = w.plan_id where w.id = (select id from g)), 'free', 'global sign-up still starts on Free');
select is(public.wallet_total((select id from g)), 15.0000::numeric, 'global sign-up still gets 15 credits');
-- user_metadata can NOT make an account local (clients only control user_metadata)
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values ('21111111-1111-1111-1111-111111111112', 'sneaky@test.dev', '{"full_name":"Sneaky","market":"local"}', 'authenticated', 'authenticated');
select is((select market from public.workspaces where owner_id = '21111111-1111-1111-1111-111111111112'), 'global', 'user_metadata.market=local is ignored');

-- ───────── Admin-created local account ─────────
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
values ('31111111-1111-1111-1111-111111111111', 'local@test.dev', '{"full_name":"Kamal Perera","business_name":"Kamal Salon"}',
        '{"market":"local"}', 'authenticated', 'authenticated');
create temp table l as select id from public.workspaces where owner_id = '31111111-1111-1111-1111-111111111111';
select is((select market from public.workspaces where id = (select id from l)), 'local', 'app_metadata.market=local makes a local workspace');
select is((select name from public.workspaces where id = (select id from l)), 'Kamal Salon', 'business name from metadata');
select is((select locale || '/' || timezone || '/' || currency from public.workspaces where id = (select id from l)), 'si-LK/Asia/Colombo/LKR', 'local defaults: Sinhala, Colombo, LKR');
select is((select count(*)::int from public.credit_lots where workspace_id = (select id from l)), 0, 'local account gets no credit lots');
select is((select count(*)::int from public.workspace_members where workspace_id = (select id from l) and role = 'owner'), 1, 'owner membership created');

-- A package with real numbers
update public.plans set limits = limits || '{"call_minutes":10,"wa_contacts":2,"landline":1,"cycle_days":30}'::jsonb, active = true where key = 'local_starter';
create temp table pk as select id from public.plans where key = 'local_starter';
select ok(public.local_start_cycle((select id from l), (select id from pk), '{"amount_minor":1500000,"currency":"LKR","method":"cash"}', null) is not null, 'first cycle starts');
select is((select status from public.local_cycles where workspace_id = (select id from l)), 'active', 'cycle is active');
select is((public.local_state((select id from l))->>'call_seconds_limit')::int, 600, '10 minutes = 600 s');
select is((public.local_state((select id from l))->>'contacts_limit')::int, 2, 'contacts limit');

-- Renewal day: 31 days after the start day, at 00:00 Colombo (D22/D27)
select is(public.local_cycle_end('2026-12-07 10:00+05:30', 'Asia/Colombo', 30), '2027-01-07 00:00+05:30'::timestamptz, '7 Dec → 7 Jan 00:00 SL');
select is(public.local_cycle_end('2027-04-01 09:00+05:30', 'Asia/Colombo', 30), '2027-05-02 00:00+05:30'::timestamptz, '1 Apr → 2 May 00:00 SL');
select is(public.local_cycle_end('2027-02-01 09:00+05:30', 'Asia/Colombo', 30), '2027-03-04 00:00+05:30'::timestamptz, '1 Feb → 4 Mar 00:00 SL');

-- ───────── Contacts ─────────
insert into public.contacts (id, workspace_id, phone_e164) values
  ('41111111-1111-1111-1111-111111111111', (select id from l), '+94770000001'),
  ('41111111-1111-1111-1111-111111111112', (select id from l), '+94770000002'),
  ('41111111-1111-1111-1111-111111111113', (select id from l), '+94770000003');
select ok(public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111111', 'ai_reply'), 'first contact counted');
select ok(public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111111', 'ai_reply'), 'same contact again: still allowed');
select is((public.local_state((select id from l))->>'contacts_used')::int, 1, 'repeat contact not double counted');
select ok(public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111112', 'ai_reply'), 'second contact counted');
select ok(not public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111113', 'ai_reply'), 'third contact refused at limit 2');
select ok(public.local_limit_notice_once((select id from l), '41111111-1111-1111-1111-111111111113'), 'limit message: first time yes');
select ok(not public.local_limit_notice_once((select id from l), '41111111-1111-1111-1111-111111111113'), 'limit message: only once per cycle');
select is((public.local_state((select id from l))->>'contacts_used')::int, 2, 'limit message is not counted');

-- Manual contacts (D14) lift the block
select public.local_add_allowance((select id from l), 'contacts', 5, 'extra contacts for promo', null, '31111111-1111-1111-1111-111111111111');
select ok(public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111113', 'ai_reply'), 'after adding contacts, new contact allowed');

-- ───────── Calls ─────────
select is((public.local_record_call((select id from l), 'call-1', 'whatsapp', 300)->>'call_seconds_remaining')::int, 300, 'WhatsApp 300 s counted by the second');
select is((public.local_record_call((select id from l), 'call-1', 'whatsapp', 300)->>'recorded')::boolean, false, 'same call id is not counted twice');
select is((public.local_record_call((select id from l), 'call-2', 'landline', 301)->>'call_seconds_remaining')::int, 0, 'landline shares the pool');
select ok((public.local_state((select id from l))->>'calling_blocked')::boolean, 'calling blocked at the limit');
select public.local_add_allowance((select id from l), 'minutes', 5, 'goodwill minutes', null, '31111111-1111-1111-1111-111111111111');
select is((public.local_state((select id from l))->>'call_seconds_remaining')::int, 299, '+5 min = 300 s, minus 1 s overrun');
select ok(not (public.local_state((select id from l))->>'calling_blocked')::boolean, 'added minutes lift the block');

-- Credits never touched for local
select public.consume_credits((select id from l), null, 'calling', 'call_minutes', 0, 0, 600);
select is((select count(*)::int from public.credit_lots where workspace_id = (select id from l)), 0, 'consume_credits creates no debt for local');
select is((select credits from public.usage_events where workspace_id = (select id from l) order by created_at desc limit 1), 0.0000::numeric, 'usage event recorded at 0 credits');
-- …and still debits for global
select is((public.consume_credits((select id from g), null, 'calling', 'call_minutes', 0, 0, 600)->>'credits')::numeric, 10.0000::numeric, 'global still pays 10 credits for 10 min');

-- ───────── Renewal resets counters and extras (D16/D24) ─────────
select public.local_start_cycle((select id from l), (select id from pk), null, null);
select is((select count(*)::int from public.local_cycles where workspace_id = (select id from l) and status = 'active'), 1, 'exactly one active cycle after renewal');
select is((public.local_state((select id from l))->>'contacts_used')::int, 0, 'contacts reset on renewal');
select is((public.local_state((select id from l))->>'extra_contacts')::int, 0, 'added contacts expire with the cycle');
select ok(public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111111', 'ai_reply'), 'returning person allowed in the new cycle');
select is((public.local_state((select id from l))->>'contacts_used')::int, 1, 'returning person counts again in the new cycle');

-- Cycle end
update public.local_cycles set ends_at = now() - interval '1 second' where workspace_id = (select id from l) and status = 'active';
select ok((select id from l) = any(public.local_roll_cycles()), 'roll_cycles ends the cycle on the renewal day');
select ok(not (public.local_state((select id from l))->>'active')::boolean, 'no active cycle after the renewal day');
select ok(not public.local_claim_contact((select id from l), '41111111-1111-1111-1111-111111111112', 'ai_reply'), 'no replies counted without an active cycle');

-- ───────── Market and plan protections ─────────
set local role authenticated;
set local request.jwt.claims = '{"sub":"21111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok($$ update public.workspaces set market = 'local' where owner_id = '21111111-1111-1111-1111-111111111111' $$, null, 'owner cannot change market');
select is((select count(*)::int from public.plans where market = 'local'), 0, 'local packages invisible to other accounts');
select throws_ok($$ select * from public.landline_lines $$, '42501', null, 'landline table not readable by clients');

select * from finish();
rollback;
