-- No emojis anywhere in the app: low-credit / expiry reminders without emoji, and existing notification titles cleaned.
create or replace function public.credit_reminders()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n_exp int := 0; n_low int := 0; pct numeric;
begin
  for r in
    select l.workspace_id, sum(l.remaining) as amount, min(l.expires_at) as expires_at, array_agg(l.id) as ids
    from public.credit_lots l join public.workspaces w on w.id = l.workspace_id and w.status = 'active'
    where l.kind = 'topup' and l.remaining >= 1 and l.expiry_reminded_at is null
      and l.expires_at > now() and l.expires_at <= now() + interval '14 days'
    group by l.workspace_id
  loop
    insert into public.notifications (workspace_id, type, title, body, link)
    values (r.workspace_id, 'billing', floor(r.amount)::text || ' top-up credits expire soon',
            'They expire on ' || to_char(r.expires_at at time zone 'UTC', 'Mon DD, YYYY') || '. Use them before then. Unused top-up credits can''t be refunded.', '/app/usage');
    update public.credit_lots set expiry_reminded_at = now() where id = any(r.ids);
    n_exp := n_exp + 1;
  end loop;

  select coalesce((value #>> '{}')::numeric, 20) into pct from public.platform_settings where key = 'low_credit_threshold_pct';
  pct := coalesce(pct, 20);
  for r in
    select w.id, b.total, p.monthly_credits
    from public.workspaces w
    join public.wallet_balance b on b.workspace_id = w.id
    left join public.plans p on p.id = w.plan_id
    where w.status = 'active'
      and (w.low_balance_notified_at is null or w.low_balance_notified_at < coalesce(w.plan_period_start, now() - interval '30 days'))
      and b.total < greatest(5, coalesce(p.monthly_credits, 15) * pct / 100)
      and exists (select 1 from public.agents a where a.workspace_id = w.id and a.status in ('live','paused'))
  loop
    insert into public.notifications (workspace_id, type, title, body, link)
    values (r.id, 'billing',
            case when r.total <= 0 then 'You''re out of credits' else 'Credits running low' end,
            case when r.total <= 0 then 'Your agents pause when credits run out. Top up or upgrade to keep them answering.'
                 else 'You have ' || round(r.total, 1)::text || ' credits left. Top up or upgrade so your agents keep answering.' end,
            '/app/billing');
    update public.workspaces set low_balance_notified_at = now() where id = r.id;
    n_low := n_low + 1;
  end loop;
  return jsonb_build_object('expiry', n_exp, 'low', n_low);
end $$;

-- Strip leading emoji (and the space after it) from notifications already sent.
update public.notifications
set title = btrim(regexp_replace(title, '^[\U0001F000-\U0001FAFF\u2600-\u27BF\u2300-\u23FF\uFE0F\s]+', ''))
where title ~ '^[\U0001F000-\U0001FAFF\u2600-\u27BF\u2300-\u23FF\uFE0F]';
