alter table public.vendors
  add column if not exists subscription_plan text not null default 'trial',
  add column if not exists subscription_ends_at timestamptz not null default (now() + interval '14 days'),
  add column if not exists is_store_active boolean not null default true,
  add column if not exists bank_name text,
  add column if not exists account_holder_name text,
  add column if not exists account_number text,
  add column if not exists branch_code text;

alter table public.vendors
  drop constraint if exists vendors_subscription_plan_check,
  add constraint vendors_subscription_plan_check
    check (subscription_plan in ('trial', 'daily', 'weekly'));

alter table public.driver_profiles
  add column if not exists unremitted_cash_debt numeric(10,2) not null default 0,
  add column if not exists is_cod_enabled boolean not null default true,
  add column if not exists bank_name text,
  add column if not exists account_holder_name text,
  add column if not exists account_number text,
  add column if not exists branch_code text;

alter table public.driver_profiles
  drop constraint if exists driver_profiles_unremitted_cash_debt_check,
  add constraint driver_profiles_unremitted_cash_debt_check
    check (unremitted_cash_debt >= 0);

create table if not exists public.merchant_subscriptions (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.vendors(id) on delete cascade,
  plan text not null check (plan in ('daily', 'weekly')),
  amount numeric(10,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('paystack', 'cash', 'eft')),
  reference text,
  period_start timestamptz not null,
  period_end timestamptz not null,
  created_at timestamptz not null default now(),
  check (period_end > period_start)
);

create unique index if not exists merchant_subscriptions_reference_idx
  on public.merchant_subscriptions(reference)
  where reference is not null;
create index if not exists merchant_subscriptions_merchant_created_idx
  on public.merchant_subscriptions(merchant_id, created_at desc);

alter table public.orders
  add column if not exists food_subtotal numeric(10,2),
  add column if not exists service_fee numeric(10,2),
  add column if not exists delivery_fee numeric(10,2),
  add column if not exists total_customer_payable numeric(10,2),
  add column if not exists merchant_payout numeric(10,2),
  add column if not exists driver_payout numeric(10,2),
  add column if not exists platform_revenue numeric(10,2),
  add column if not exists distance_km numeric(6,2);

update public.orders
set
  food_subtotal = coalesce(food_subtotal, greatest(0, subtotal_cents - discount_cents)::numeric / 100),
  service_fee = coalesce(service_fee, least(round(greatest(0, subtotal_cents - discount_cents)::numeric * 0.08 / 100, 2), 15)),
  delivery_fee = coalesce(delivery_fee, greatest(0, delivery_fee_cents)::numeric / 100),
  total_customer_payable = coalesce(total_customer_payable, (
    coalesce(food_subtotal, greatest(0, subtotal_cents - discount_cents)::numeric / 100)
    + coalesce(service_fee, least(round(greatest(0, subtotal_cents - discount_cents)::numeric * 0.08 / 100, 2), 15))
    + coalesce(delivery_fee, greatest(0, delivery_fee_cents)::numeric / 100)
  )),
  merchant_payout = coalesce(merchant_payout, coalesce(food_subtotal, greatest(0, subtotal_cents - discount_cents)::numeric / 100)),
  driver_payout = coalesce(driver_payout, coalesce(delivery_fee, greatest(0, delivery_fee_cents)::numeric / 100)),
  platform_revenue = coalesce(platform_revenue, coalesce(service_fee, least(round(greatest(0, subtotal_cents - discount_cents)::numeric * 0.08 / 100, 2), 15))),
  distance_km = coalesce(distance_km, 0);

alter table public.orders
  alter column food_subtotal set not null,
  alter column service_fee set not null,
  alter column delivery_fee set not null,
  alter column distance_km set not null,
  alter column distance_km set default 0;

create or replace function public.sync_order_pricing_allocations()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.food_subtotal := greatest(0, new.subtotal_cents - new.discount_cents)::numeric / 100;
  new.service_fee := least(round(new.food_subtotal * 0.08, 2), 15);
  new.delivery_fee := greatest(0, new.delivery_fee_cents)::numeric / 100;
  new.total_customer_payable := new.food_subtotal + new.service_fee + new.delivery_fee;
  new.merchant_payout := new.food_subtotal;
  new.driver_payout := new.delivery_fee;
  new.platform_revenue := new.service_fee;
  return new;
end;
$$;

drop trigger if exists orders_sync_pricing_allocations on public.orders;
create trigger orders_sync_pricing_allocations
  before insert or update of subtotal_cents, discount_cents, delivery_fee_cents
  on public.orders
  for each row execute function public.sync_order_pricing_allocations();

update public.orders
set food_subtotal = food_subtotal
where id is not null;

alter table public.orders
  drop constraint if exists orders_pricing_allocations_check,
  add constraint orders_pricing_allocations_check
    check (
      service_fee = least(round(food_subtotal * 0.08, 2), 15)
      and total_customer_payable = food_subtotal + service_fee + delivery_fee
      and merchant_payout = food_subtotal
      and driver_payout = delivery_fee
      and platform_revenue = service_fee
    );

create table if not exists public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  user_role text not null check (user_role in ('vendor', 'driver')),
  amount numeric(10,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'completed')),
  bank_name text not null,
  account_holder_name text not null,
  account_number text not null,
  branch_code text,
  eft_reference text,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  completed_at timestamptz,
  check (
    (status = 'pending' and approved_at is null and completed_at is null)
    or (status = 'approved' and approved_at is not null and completed_at is null)
    or (status = 'completed' and approved_at is not null and completed_at is not null)
  )
);

create index if not exists payout_requests_user_status_idx
  on public.payout_requests(user_id, user_role, status, created_at desc);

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
begin
  if p_user_role not in ('vendor', 'driver') then
    raise exception 'invalid_user_role';
  end if;

  if p_user_role = 'vendor' then
    select coalesce(sum(o.food_subtotal), 0)
      into v_earnings
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
    where v.owner_id = p_user_id
      and o.status::text in ('delivered', 'collected')
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id
          and g.payment_status::text in ('paid', 'partially_refunded')
      );
  else
    select coalesce(sum(o.delivery_fee), 0)
      into v_earnings
    from public.orders o
    where o.driver_id = p_user_id
      and o.status::text = 'delivered'
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id
          and g.payment_status::text in ('paid', 'partially_refunded')
      );

    select coalesce(unremitted_cash_debt, 0)
      into v_debt
    from public.driver_profiles
    where user_id = p_user_id;
  end if;

  select coalesce(sum(pr.amount), 0)
    into v_reserved
  from public.payout_requests pr
  where pr.user_id = p_user_id
    and pr.user_role = p_user_role
    and pr.status in ('pending', 'approved', 'completed');

  return greatest(0, v_earnings - v_reserved - v_debt);
end;
$$;

revoke all on function public.payout_available_for_request(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_available_for_request(uuid, text) to service_role;

create or replace function public.payout_summary(p_user_id uuid, p_user_role text)
returns table(total_earned numeric(10,2), total_paid_out numeric(10,2), available_for_request numeric(10,2))
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user_role = 'vendor' then
    select coalesce(sum(o.food_subtotal), 0)
      into total_earned
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
    where v.owner_id = p_user_id
      and o.status::text in ('delivered', 'collected')
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id and g.payment_status::text in ('paid', 'partially_refunded')
      );
  elsif p_user_role = 'driver' then
    select coalesce(sum(o.delivery_fee), 0)
      into total_earned
    from public.orders o
    where o.driver_id = p_user_id
      and o.status::text = 'delivered'
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id and g.payment_status::text in ('paid', 'partially_refunded')
      );
  else
    raise exception 'invalid_user_role';
  end if;

  select coalesce(sum(pr.amount), 0)
    into total_paid_out
  from public.payout_requests pr
  where pr.user_id = p_user_id
    and pr.user_role = p_user_role
    and pr.status = 'completed';

  available_for_request := public.payout_available_for_request(p_user_id, p_user_role);
  return next;
end;
$$;

revoke all on function public.payout_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_summary(uuid, text) to service_role;

create or replace function public.request_payout(p_user_id uuid, p_user_role text, p_amount numeric)
returns public.payout_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_available numeric(10,2);
  v_bank_name text;
  v_account_holder_name text;
  v_account_number text;
  v_branch_code text;
  v_request public.payout_requests;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount';
  end if;
  if p_user_role not in ('vendor', 'driver') then
    raise exception 'invalid_user_role';
  end if;

  if p_user_role = 'vendor' then
    select v.bank_name, v.account_holder_name, v.account_number, v.branch_code
      into v_bank_name, v_account_holder_name, v_account_number, v_branch_code
    from public.vendors v
    where v.owner_id = p_user_id
    for update;
  else
    select dp.bank_name, dp.account_holder_name, dp.account_number, dp.branch_code
      into v_bank_name, v_account_holder_name, v_account_number, v_branch_code
    from public.driver_profiles dp
    where dp.user_id = p_user_id
    for update;
  end if;

  if not found then
    raise exception 'user_not_found';
  end if;
  if coalesce(v_bank_name, '') = '' or coalesce(v_account_holder_name, '') = ''
    or coalesce(v_account_number, '') = '' then
    raise exception 'bank_details_required';
  end if;

  v_available := public.payout_available_for_request(p_user_id, p_user_role);
  if p_amount > v_available then
    raise exception 'insufficient_balance';
  end if;

  insert into public.payout_requests(
    user_id, user_role, amount, status, bank_name, account_holder_name,
    account_number, branch_code
  ) values (
    p_user_id, p_user_role, p_amount, 'pending', v_bank_name,
    v_account_holder_name, v_account_number, v_branch_code
  ) returning * into v_request;

  return v_request;
end;
$$;

revoke all on function public.request_payout(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.request_payout(uuid, text, numeric) to service_role;

create or replace function public.deactivate_expired_stores()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer;
begin
  update public.vendors
  set is_store_active = false
  where is_store_active
    and subscription_ends_at < now();
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.deactivate_expired_stores() from public, anon, authenticated;
grant execute on function public.deactivate_expired_stores() to service_role;

create or replace function public.enforce_store_subscription_status()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.subscription_ends_at < now() then
    new.is_store_active := false;
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_enforce_subscription_status on public.vendors;
create trigger vendors_enforce_subscription_status
  before insert or update of subscription_ends_at, is_store_active
  on public.vendors
  for each row execute function public.enforce_store_subscription_status();

alter table public.merchant_subscriptions enable row level security;
alter table public.payout_requests enable row level security;

drop policy if exists merchant_subscriptions_vendor_select on public.merchant_subscriptions;
create policy merchant_subscriptions_vendor_select
  on public.merchant_subscriptions for select
  to authenticated
  using (
    merchant_id in (
      select v.id from public.vendors v where v.owner_id = auth.uid()
    )
  );

drop policy if exists merchant_subscriptions_admin_all on public.merchant_subscriptions;
create policy merchant_subscriptions_admin_all
  on public.merchant_subscriptions for all
  to authenticated
  using (public.auth_role() = 'admin')
  with check (public.auth_role() = 'admin');

drop policy if exists payout_requests_owner_select on public.payout_requests;
create policy payout_requests_owner_select
  on public.payout_requests for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists payout_requests_admin_all on public.payout_requests;
create policy payout_requests_admin_all
  on public.payout_requests for all
  to authenticated
  using (public.auth_role() = 'admin')
  with check (public.auth_role() = 'admin');

revoke all on public.merchant_subscriptions from public, anon, authenticated;
revoke all on public.payout_requests from public, anon, authenticated;
grant select on public.merchant_subscriptions to authenticated;
grant select on public.payout_requests to authenticated;
grant select, insert, update on public.merchant_subscriptions to service_role;
grant select, insert, update on public.payout_requests to service_role;
