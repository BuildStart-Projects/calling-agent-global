-- Top-up credits can only be bought on a paid plan (Pro, Enterprise or any future paid plan), never on Free.
-- One rule, enforced in three places: billing checkout (Edge Function), stripe-webhook (refunds if it fails at
-- payment time) and apply_topup itself (last line of defence: no credits are ever granted to an ineligible workspace).

create or replace function public.can_buy_topup(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.workspaces w
    join public.plans p on p.id = w.plan_id
    join public.subscriptions s on s.workspace_id = w.id
    where w.id = ws
      and w.status = 'active'
      and p.key <> 'free' and p.price_minor > 0
      and s.plan_id = w.plan_id
      and s.status in ('active', 'trialing')
      and s.stripe_subscription_id is not null
      and not s.cancel_at_period_end
      and (s.current_period_end is null or s.current_period_end > now())
  )
  -- Signed-in users may only ask about their own workspace; the service role (Edge Functions) can ask about any.
  and (coalesce(auth.role(), 'service_role') = 'service_role' or public.is_member(ws));
$$;
revoke execute on function public.can_buy_topup(uuid) from public, anon;
grant execute on function public.can_buy_topup(uuid) to authenticated, service_role;

create or replace function public.apply_topup(
  ws uuid, p_pack uuid, p_session text, p_payment_intent text, p_amount bigint, p_currency text
) returns boolean language plpgsql security definer set search_path = public as $$
declare pk public.topup_packs; pid uuid;
begin
  if not public.can_buy_topup(ws) then raise exception 'topup_not_allowed: workspace % is not on an active paid plan', ws; end if;
  select * into pk from public.topup_packs where id = p_pack;
  if pk.id is null then raise exception 'unknown pack'; end if;
  insert into public.payments (workspace_id, kind, topup_pack_id, stripe_checkout_session_id, stripe_payment_intent_id, amount_minor, currency, status, credits_granted)
  values (ws, 'topup', p_pack, p_session, p_payment_intent, p_amount, lower(p_currency), 'paid', pk.credits)
  on conflict (stripe_checkout_session_id) do nothing returning id into pid;
  if pid is null then return false; end if;
  perform public.grant_credits(ws, 'topup', pk.credits, now() + make_interval(days => pk.validity_days), 'topup', p_session, pk.name || ' top-up');
  return true;
end $$;
revoke execute on function public.apply_topup from public, anon, authenticated;
