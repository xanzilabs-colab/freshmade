-- Vendor trials, wallet-first subscriptions, and admin sales/revenue reporting.

alter table public.vendors
  alter column subscription_ends_at set default (now() + interval '7 days');

create or replace function public.initialize_vendor_trial()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.subscription_plan = 'trial' then
    new.trial_ends_at := coalesce(new.trial_ends_at, new.created_at + interval '7 days');
    new.subscription_ends_at := new.trial_ends_at;
    new.is_store_active := new.status::text in ('active', 'proxy_approved')
      and new.trial_ends_at > now();
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_initialize_trial on public.vendors;
create trigger vendors_initialize_trial
  before insert on public.vendors
  for each row execute function public.initialize_vendor_trial();

create or replace function public.grant_vendor_trial_on_approval()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.status::text in ('active', 'proxy_approved')
    and old.status::text not in ('active', 'proxy_approved') then
    new.approved_at := coalesce(new.approved_at, now());
    if new.subscription_plan = 'trial' then
      new.trial_ends_at := coalesce(new.trial_ends_at, new.created_at + interval '7 days');
      new.subscription_ends_at := new.trial_ends_at;
      new.is_store_active := new.trial_ends_at > now();
    end if;
  end if;
  return new;
end;
$$;

alter table public.merchant_subscriptions
  add column if not exists status text not null default 'paid',
  add column if not exists wallet_contribution_cents integer not null default 0,
  add column if not exists paystack_amount_cents integer not null default 0,
  add column if not exists expires_at timestamptz,
  add column if not exists provider_reference text;

alter table public.merchant_subscriptions
  drop constraint if exists merchant_subscriptions_payment_method_check,
  add constraint merchant_subscriptions_payment_method_check
    check (payment_method in ('paystack', 'cash', 'eft', 'wallet', 'wallet_paystack')),
  drop constraint if exists merchant_subscriptions_status_check,
  add constraint merchant_subscriptions_status_check
    check (status in ('pending', 'paid', 'failed', 'expired', 'refunded'));

update public.merchant_subscriptions
set paystack_amount_cents = case
  when payment_method = 'paystack' then round(amount * 100)::integer
  else 0
end
where paystack_amount_cents = 0 and payment_method = 'paystack';

create index if not exists merchant_subscriptions_pending_vendor_idx
  on public.merchant_subscriptions(merchant_id, expires_at)
  where status = 'pending';

alter table public.refunds
  add column if not exists merchant_subscription_id uuid
    references public.merchant_subscriptions(id) on delete set null;

create unique index if not exists refunds_merchant_subscription_unique
  on public.refunds(merchant_subscription_id)
  where merchant_subscription_id is not null;

create or replace function public.vendor_wallet(p_vendor uuid)
returns table (available_cents bigint, pending_cents bigint, paid_out_cents bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(sum(entry.amount_cents) filter (
      where entry.voided_at is null
        and entry.available_at is not null
        and entry.available_at <= now()
    ), 0) - coalesce((
      select sum(subscription.wallet_contribution_cents)
      from public.merchant_subscriptions subscription
      where subscription.merchant_id = p_vendor
        and subscription.status = 'pending'
        and subscription.expires_at > now()
    ), 0),
    coalesce(sum(entry.amount_cents) filter (
      where entry.voided_at is null
        and entry.amount_cents > 0
        and (entry.available_at is null or entry.available_at > now())
    ), 0),
    -coalesce(sum(entry.amount_cents) filter (
      where entry.voided_at is null and entry.type = 'payout'
    ), 0)
  from public.ledger_entries entry
  where entry.vendor_id = p_vendor;
$$;

revoke all on function public.vendor_wallet(uuid) from public, anon, authenticated;
grant execute on function public.vendor_wallet(uuid) to service_role;

create or replace function public.payout_available_for_request(p_user_id uuid, p_user_role text)
returns numeric(10,2)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_earnings numeric(10,2);
  v_reserved numeric(10,2);
  v_debt numeric(10,2) := 0;
  v_vendor uuid;
begin
  if p_user_role not in ('vendor', 'driver') then
    raise exception 'invalid_user_role';
  end if;

  if p_user_role = 'vendor' then
    select id into v_vendor
    from public.vendors
    where owner_id = p_user_id;
    if not found then raise exception 'user_not_found'; end if;

    select coalesce(wallet.available_cents, 0)::numeric / 100
      into v_earnings
    from public.vendor_wallet(v_vendor) wallet;
  else
    select coalesce(sum(order_row.delivery_fee), 0)
      into v_earnings
    from public.orders order_row
    where order_row.driver_id = p_user_id
      and order_row.status::text = 'delivered'
      and exists (
        select 1
        from public.checkout_groups group_row
        where group_row.id = order_row.group_id
          and group_row.payment_status::text in ('paid', 'partially_refunded')
      );

    select coalesce(driver.unremitted_cash_debt, 0)
      into v_debt
    from public.driver_profiles driver
    where driver.user_id = p_user_id;
  end if;

  select coalesce(sum(request.amount), 0)
    into v_reserved
  from public.payout_requests request
  where request.user_id = p_user_id
    and request.user_role = p_user_role
    and request.status in ('pending', 'approved', 'completed');

  return greatest(0, coalesce(v_earnings, 0) - coalesce(v_reserved, 0) - coalesce(v_debt, 0));
end;
$$;

create or replace function public.begin_vendor_subscription_checkout(
  p_vendor uuid,
  p_plan text,
  p_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_ends_at timestamptz;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_amount_cents integer;
  v_wallet_cents integer;
  v_paystack_cents integer;
  v_plan_interval interval;
  v_existing_pending boolean;
begin
  if p_plan not in ('daily', 'weekly') then raise exception 'invalid_plan'; end if;
  if nullif(trim(p_reference), '') is null then raise exception 'invalid_reference'; end if;

  select owner_id, subscription_ends_at
    into v_owner, v_ends_at
  from public.vendors
  where id = p_vendor
  for update;
  if not found or v_owner is null then raise exception 'vendor_not_found'; end if;

  update public.merchant_subscriptions
  set status = 'expired'
  where merchant_id = p_vendor
    and status = 'pending'
    and expires_at <= now();

  select exists (
    select 1
    from public.merchant_subscriptions
    where merchant_id = p_vendor and status = 'pending'
  ) into v_existing_pending;
  if v_existing_pending then raise exception 'subscription_checkout_pending'; end if;

  v_amount_cents := case p_plan when 'daily' then 3500 else 18000 end;
  v_plan_interval := case p_plan when 'daily' then interval '1 day' else interval '7 days' end;
  v_period_start := greatest(now(), coalesce(v_ends_at, now()));
  v_period_end := v_period_start + v_plan_interval;
  v_wallet_cents := least(
    v_amount_cents,
    greatest(0, round(public.payout_available_for_request(v_owner, 'vendor') * 100)::integer)
  );
  v_paystack_cents := v_amount_cents - v_wallet_cents;

  if v_paystack_cents = 0 then
    insert into public.merchant_subscriptions (
      merchant_id, plan, amount, payment_method, reference, period_start, period_end,
      status, wallet_contribution_cents, paystack_amount_cents
    ) values (
      p_vendor, p_plan, v_amount_cents::numeric / 100, 'wallet', p_reference,
      v_period_start, v_period_end, 'paid', v_wallet_cents, 0
    );

    insert into public.ledger_entries (
      vendor_id, type, amount_cents, available_at, memo
    ) values (
      p_vendor, 'fee', -v_wallet_cents, now(), initcap(p_plan) || ' subscription · ' || p_reference
    );

    update public.vendors
    set subscription_plan = p_plan,
        subscription_ends_at = v_period_end,
        is_store_active = true
    where id = p_vendor;

    return jsonb_build_object(
      'status', 'paid',
      'paymentMethod', 'wallet',
      'walletContributionCents', v_wallet_cents,
      'paystackAmountCents', 0,
      'periodEnd', v_period_end
    );
  end if;

  insert into public.merchant_subscriptions (
    merchant_id, plan, amount, payment_method, reference, period_start, period_end,
    status, wallet_contribution_cents, paystack_amount_cents, expires_at
  ) values (
    p_vendor, p_plan, v_amount_cents::numeric / 100, 'wallet_paystack', p_reference,
    v_period_start, v_period_end, 'pending', v_wallet_cents, v_paystack_cents,
    now() + interval '30 minutes'
  );

  return jsonb_build_object(
    'status', 'pending',
    'paymentMethod', 'wallet_paystack',
    'walletContributionCents', v_wallet_cents,
    'paystackAmountCents', v_paystack_cents,
    'periodEnd', v_period_end
  );
end;
$$;

create or replace function public.settle_vendor_subscription_payment(
  p_reference text,
  p_paid boolean,
  p_provider_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_subscription public.merchant_subscriptions;
  v_ends_at timestamptz;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_interval interval;
begin
  select * into v_subscription
  from public.merchant_subscriptions
  where reference = p_reference
  for update;
  if not found then raise exception 'subscription_not_found'; end if;
  if v_subscription.status = 'paid' then
    return jsonb_build_object('status', 'paid', 'periodEnd', v_subscription.period_end);
  end if;
  if v_subscription.status <> 'pending' then
    return jsonb_build_object('status', v_subscription.status);
  end if;

  if not p_paid then
    update public.merchant_subscriptions
    set status = 'failed'
    where id = v_subscription.id;
    return jsonb_build_object('status', 'failed');
  end if;

  if v_subscription.expires_at <= now() then
    update public.merchant_subscriptions
    set status = 'expired'
    where id = v_subscription.id;
    return jsonb_build_object(
      'status', 'expired',
      'paystackAmountCents', v_subscription.paystack_amount_cents
    );
  end if;

  select subscription_ends_at into v_ends_at
  from public.vendors
  where id = v_subscription.merchant_id
  for update;
  if not found then raise exception 'vendor_not_found'; end if;

  v_period_start := greatest(now(), coalesce(v_ends_at, now()));
  v_interval := case v_subscription.plan when 'daily' then interval '1 day' else interval '7 days' end;
  v_period_end := v_period_start + v_interval;

  if v_subscription.wallet_contribution_cents > 0 then
    insert into public.ledger_entries (
      vendor_id, type, amount_cents, available_at, memo
    ) values (
      v_subscription.merchant_id,
      'fee',
      -v_subscription.wallet_contribution_cents,
      now(),
      initcap(v_subscription.plan) || ' subscription · ' || p_reference
    );
  end if;

  update public.merchant_subscriptions
  set status = 'paid',
      provider_reference = p_provider_reference,
      period_start = v_period_start,
      period_end = v_period_end
  where id = v_subscription.id;

  update public.vendors
  set subscription_plan = v_subscription.plan,
      subscription_ends_at = v_period_end,
      is_store_active = true
  where id = v_subscription.merchant_id;

  return jsonb_build_object('status', 'paid', 'periodEnd', v_period_end);
end;
$$;

create or replace function public.expire_pending_vendor_subscriptions()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_expired integer;
begin
  update public.merchant_subscriptions
  set status = 'expired'
  where status = 'pending' and expires_at <= now();
  get diagnostics v_expired = row_count;
  return v_expired;
end;
$$;

revoke all on function public.begin_vendor_subscription_checkout(uuid, text, text) from public, anon, authenticated;
grant execute on function public.begin_vendor_subscription_checkout(uuid, text, text) to service_role;
revoke all on function public.settle_vendor_subscription_payment(text, boolean, text) from public, anon, authenticated;
grant execute on function public.settle_vendor_subscription_payment(text, boolean, text) to service_role;
revoke all on function public.expire_pending_vendor_subscriptions() from public, anon, authenticated;
grant execute on function public.expire_pending_vendor_subscriptions() to service_role;

create or replace function public.admin_sales_report(
  p_from timestamptz,
  p_to timestamptz,
  p_limit integer,
  p_offset integer
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with matched as (
    select
      order_row.id,
      order_row.number,
      order_row.created_at,
      order_row.status::text as status,
      order_row.fulfilment::text as fulfilment,
      order_row.payment_option,
      order_row.payment_status::text as payment_status,
      order_row.food_subtotal,
      order_row.discount_cents,
      order_row.total_customer_payable,
      order_row.service_fee,
      order_row.delivery_fee,
      order_row.merchant_payout,
      order_row.driver_payout,
      order_row.platform_revenue,
      vendor.business_name as vendor_name,
      customer.full_name as customer_name,
      checkout.payment_method::text as payment_method,
      checkout.provider
    from public.orders order_row
    left join public.vendors vendor on vendor.id = order_row.vendor_id
    left join public.profiles customer on customer.id = order_row.customer_id
    left join public.checkout_groups checkout on checkout.id = order_row.group_id
    where not coalesce(order_row.is_demo, false)
      and coalesce(checkout.provider, '') not in ('paystack_test', 'mock')
      and (p_from is null or order_row.created_at >= p_from)
      and (p_to is null or order_row.created_at < p_to)
  ),
  summary as (
    select
      count(*)::integer as order_count,
      count(*) filter (
        where status in ('delivered', 'collected')
          and payment_status in ('paid', 'partially_paid')
      )::integer as completed_paid_orders,
      coalesce(sum(round(total_customer_payable * 100)::bigint) filter (
        where status in ('delivered', 'collected')
          and payment_status in ('paid', 'partially_paid')
      ), 0)::bigint as completed_sales_cents,
      coalesce(sum(round(service_fee * 100)::bigint) filter (
        where status in ('delivered', 'collected')
          and payment_status in ('paid', 'partially_paid')
      ), 0)::bigint as service_fee_cents,
      coalesce(sum(round(merchant_payout * 100)::bigint) filter (
        where status in ('delivered', 'collected')
          and payment_status in ('paid', 'partially_paid')
      ), 0)::bigint as vendor_allocated_cents,
      coalesce(sum(round(driver_payout * 100)::bigint) filter (
        where status = 'delivered'
          and payment_status in ('paid', 'partially_paid')
      ), 0)::bigint as driver_allocated_cents,
      coalesce(sum(round(platform_revenue * 100)::bigint) filter (
        where status in ('delivered', 'collected')
          and payment_status in ('paid', 'partially_paid', 'partially_refunded')
      ), 0)::bigint as platform_revenue_cents
    from matched
  ),
  page as (
    select *
    from matched
    order by created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 200))
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'summary', (select to_jsonb(summary) from summary),
    'orders', coalesce(
      (select jsonb_agg(to_jsonb(page) order by page.created_at desc) from page),
      '[]'::jsonb
    )
  );
$$;

create or replace function public.admin_revenue_report(
  p_from timestamptz,
  p_to timestamptz
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with order_totals as (
    select
      coalesce(sum(round(order_row.total_customer_payable * 100)::bigint), 0)::bigint as gross_sales_cents,
      coalesce(sum(round(order_row.platform_revenue * 100)::bigint), 0)::bigint as order_revenue_cents,
      coalesce(sum(round(order_row.merchant_payout * 100)::bigint), 0)::bigint as vendor_allocated_cents,
      coalesce(sum(round(order_row.driver_payout * 100)::bigint), 0)::bigint as driver_allocated_cents
    from public.orders order_row
    left join public.checkout_groups checkout on checkout.id = order_row.group_id
    where order_row.status::text in ('delivered', 'collected')
      and order_row.payment_status in ('paid', 'partially_paid')
      and not coalesce(order_row.is_demo, false)
      and coalesce(checkout.provider, '') not in ('paystack_test', 'mock')
      and (p_from is null or order_row.created_at >= p_from)
      and (p_to is null or order_row.created_at < p_to)
  ),
  subscription_totals as (
    select
      coalesce(sum(round(amount * 100)::bigint) filter (where status = 'paid'), 0)::bigint as paid_cents,
      coalesce(sum(paystack_amount_cents) filter (where status = 'pending'), 0)::bigint as pending_cents
    from public.merchant_subscriptions
    where (p_from is null or created_at >= p_from)
      and (p_to is null or created_at < p_to)
  ),
  refund_totals as (
    select
      coalesce(sum(amount_cents) filter (where status in ('processed', 'done')), 0)::bigint as resolved_cents,
      coalesce(sum(amount_cents) filter (where status in ('pending', 'processing')), 0)::bigint as allocated_cents
    from public.refunds
    where (p_from is null or created_at >= p_from)
      and (p_to is null or created_at < p_to)
  ),
  current_vendor_due as (
    select coalesce(sum(greatest(
      0,
      wallet.available_cents + wallet.pending_cents
        - coalesce(reserved.amount_cents, 0)
        - coalesce(settled.amount_cents, 0)
    )), 0)::bigint as amount_cents
    from public.vendors vendor
    cross join lateral public.vendor_wallet(vendor.id) wallet
    left join lateral (
      select round(coalesce(sum(request.amount), 0) * 100)::bigint as amount_cents
      from public.payout_requests request
      where request.user_id = vendor.owner_id
        and request.user_role = 'vendor'
        and request.status in ('pending', 'approved', 'completed')
    ) reserved on true
    left join lateral (
      select round(coalesce(sum(settlement.amount), 0) * 100)::bigint as amount_cents
      from public.merchant_payout_settlements settlement
      where settlement.merchant_id = vendor.id
    ) settled on true
  ),
  current_driver_due as (
    select coalesce(sum(greatest(
      0,
      wallet.available_cents + wallet.pending_cents - coalesce(reserved.amount_cents, 0)
    )), 0)::bigint as amount_cents
    from public.driver_profiles driver
    cross join lateral public.driver_wallet_totals(driver.user_id) wallet
    left join lateral (
      select round(coalesce(sum(request.amount), 0) * 100)::bigint as amount_cents
      from public.payout_requests request
      where request.user_id = driver.user_id
        and request.user_role = 'driver'
        and request.status in ('pending', 'approved', 'completed')
    ) reserved on true
  ),
  current_subscription_arrears as (
    select
      coalesce(sum(subscription.paystack_amount_cents), 0)::bigint as amount_cents,
      count(*)::integer as count
    from public.merchant_subscriptions subscription
    where subscription.status = 'pending'
  )
  select jsonb_build_object(
    'grossSalesCents', order_totals.gross_sales_cents,
    'orderRevenueCents', order_totals.order_revenue_cents,
    'subscriptionRevenueCents', subscription_totals.paid_cents,
    'platformRevenueCents', order_totals.order_revenue_cents + subscription_totals.paid_cents,
    'resolvedRefundCents', refund_totals.resolved_cents,
    'allocatedRefundCents', refund_totals.allocated_cents,
    'netPlatformRevenueCents',
      order_totals.order_revenue_cents + subscription_totals.paid_cents - refund_totals.resolved_cents,
    'vendorAllocatedCents', order_totals.vendor_allocated_cents,
    'driverAllocatedCents', order_totals.driver_allocated_cents,
    'vendorWalletOwedCents', current_vendor_due.amount_cents,
    'driverWalletOwedCents', current_driver_due.amount_cents,
    'vendorSubscriptionArrearsCents', current_subscription_arrears.amount_cents,
    'pendingSubscriptionCount', current_subscription_arrears.count
  )
  from order_totals, subscription_totals, refund_totals,
    current_vendor_due, current_driver_due, current_subscription_arrears;
$$;

revoke all on function public.admin_sales_report(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_sales_report(timestamptz, timestamptz, integer, integer) to service_role;
revoke all on function public.admin_revenue_report(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_revenue_report(timestamptz, timestamptz) to service_role;
