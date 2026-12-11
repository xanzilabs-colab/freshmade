alter table public.vendors
  add column if not exists approved_at timestamptz,
  add column if not exists trial_ends_at timestamptz;

alter table public.orders
  add column if not exists platform_commission_percent numeric(5,2) not null default 0;

alter table public.orders
  drop constraint if exists orders_platform_commission_percent_check,
  add constraint orders_platform_commission_percent_check
    check (platform_commission_percent = 0);

alter table public.products
  add column if not exists base_price_cents integer,
  add column if not exists display_price_cents integer;

update public.products
set
  base_price_cents = coalesce(base_price_cents, price_cents),
  display_price_cents = coalesce(display_price_cents, price_cents);

alter table public.products
  alter column base_price_cents set not null,
  alter column display_price_cents set not null,
  drop constraint if exists products_price_guarantee_check,
  add constraint products_price_guarantee_check
    check (
      base_price_cents = price_cents
      and display_price_cents = price_cents
      and base_price_cents > 0
    );

create or replace function public.sync_product_price_guarantee()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.base_price_cents := new.price_cents;
  new.display_price_cents := new.price_cents;
  return new;
end;
$$;

drop trigger if exists products_sync_price_guarantee on public.products;
create trigger products_sync_price_guarantee
  before insert or update of price_cents
  on public.products
  for each row execute function public.sync_product_price_guarantee();

update public.orders
set
  food_subtotal = greatest(0, subtotal_cents - discount_cents)::numeric / 100,
  service_fee = least(round(greatest(0, subtotal_cents - discount_cents)::numeric / 100 * 0.08, 2), 15),
  delivery_fee = greatest(0, delivery_fee_cents)::numeric / 100,
  total_customer_payable = greatest(0, subtotal_cents - discount_cents)::numeric / 100
    + least(round(greatest(0, subtotal_cents - discount_cents)::numeric / 100 * 0.08, 2), 15)
    + greatest(0, delivery_fee_cents)::numeric / 100,
  merchant_payout = greatest(0, subtotal_cents - discount_cents)::numeric / 100,
  driver_payout = greatest(0, delivery_fee_cents)::numeric / 100,
  platform_revenue = least(round(greatest(0, subtotal_cents - discount_cents)::numeric / 100 * 0.08, 2), 15),
  platform_commission_percent = 0;

alter table public.orders
  drop constraint if exists orders_pricing_allocations_check,
  add constraint orders_pricing_allocations_check
    check (
      service_fee = least(round(food_subtotal * 0.08, 2), 15)
      and total_customer_payable = food_subtotal + service_fee + delivery_fee
      and merchant_payout = food_subtotal
      and driver_payout = delivery_fee
      and platform_revenue = service_fee
      and platform_commission_percent = 0
    );

create or replace function public.sync_checkout_pricing()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.service_fee_cents := least(round(greatest(0, new.subtotal_cents - new.discount_cents) * 0.08), 1500);
  new.total_cents := greatest(0, new.subtotal_cents - new.discount_cents)
    + new.delivery_fee_cents + new.service_fee_cents;
  return new;
end;
$$;

drop trigger if exists checkout_groups_sync_pricing on public.checkout_groups;
create trigger checkout_groups_sync_pricing
  before insert or update of subtotal_cents, discount_cents, delivery_fee_cents, service_fee_cents
  on public.checkout_groups
  for each row execute function public.sync_checkout_pricing();

update public.checkout_groups
set subtotal_cents = subtotal_cents
where id is not null;

create or replace function public.grant_vendor_trial_on_approval()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.status::text in ('active', 'proxy_approved')
    and old.status::text not in ('active', 'proxy_approved')
    and new.approved_at is null then
    new.approved_at := now();
    new.subscription_plan := 'trial';
    new.trial_ends_at := now() + interval '14 days';
    new.subscription_ends_at := new.trial_ends_at;
    new.is_store_active := true;
  end if;
  return new;
end;
$$;

create or replace function public.vendor_is_open_now(p_vendor uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors v
    where v.id = p_vendor
      and v.is_store_active
      and v.subscription_ends_at >= now()
      and v.status::text in ('active', 'proxy_approved')
      and v.is_checked_in
      and (
        not exists (select 1 from public.vendor_hours h where h.vendor_id = v.id)
        or exists (
          select 1
          from public.vendor_hours h
          where h.vendor_id = v.id
            and h.dow = extract(dow from (now() at time zone 'Africa/Johannesburg'))::int
            and (now() at time zone 'Africa/Johannesburg')::time between h.open_time and h.close_time
        )
      )
  );
$$;

drop trigger if exists vendors_grant_trial_on_approval on public.vendors;
create trigger vendors_grant_trial_on_approval
  before update of status
  on public.vendors
  for each row execute function public.grant_vendor_trial_on_approval();

create table if not exists public.driver_cash_ledger (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles(user_id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  settlement_id uuid,
  amount numeric(10,2) not null check (amount <> 0),
  kind text not null check (kind in ('cod_debt', 'online_offset', 'settlement')),
  reference text,
  created_at timestamptz not null default now(),
  check ((order_id is null) <> (settlement_id is null))
);

insert into public.driver_cash_ledger(driver_id, order_id, amount, kind, reference)
select
  o.driver_id,
  o.id,
  o.food_subtotal + o.service_fee,
  'cod_debt',
  'COD collection · order #' || o.number
from public.orders o
where o.status = 'delivered'
  and o.fulfilment = 'delivery'
  and o.payment_option = 'cash_delivery'
  and o.payment_status = 'paid'
  and o.driver_id is not null
  and not coalesce(o.is_demo, false)
on conflict do nothing;

update public.driver_profiles dp
set
  unremitted_cash_debt = greatest(0, coalesce(ledger.debt, 0)),
  is_cod_enabled = greatest(0, coalesce(ledger.debt, 0)) < 500
from (
  select driver_id, sum(amount) debt
  from public.driver_cash_ledger
  group by driver_id
) ledger
where dp.user_id = ledger.driver_id;

create unique index if not exists driver_cash_ledger_order_idx
  on public.driver_cash_ledger(order_id)
  where order_id is not null;
create unique index if not exists driver_cash_ledger_settlement_idx
  on public.driver_cash_ledger(settlement_id)
  where settlement_id is not null;

create table if not exists public.driver_cash_settlements (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles(user_id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  reference text,
  received_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.driver_cash_ledger
  drop constraint if exists driver_cash_ledger_settlement_fk,
  add constraint driver_cash_ledger_settlement_fk
    foreign key (settlement_id) references public.driver_cash_settlements(id) on delete cascade;

create table if not exists public.merchant_payout_settlements (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.vendors(id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  reference text,
  settled_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists merchant_payout_settlements_merchant_idx
  on public.merchant_payout_settlements(merchant_id, created_at desc);

create or replace function public.credit_driver_delivery_and_cod()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_debt numeric(10,2);
  v_cod_debt numeric(10,2);
  v_offset numeric(10,2);
begin
  if new.status <> 'delivered'
    or old.status is not distinct from new.status
    or new.fulfilment <> 'delivery'
    or new.driver_id is null
    or coalesce(new.is_demo, false) then
    return new;
  end if;

  if new.payment_option = 'cash_delivery' and new.payment_status = 'paid' then
    v_cod_debt := new.food_subtotal + new.service_fee;
    insert into public.driver_ledger_entries(
      driver_id, order_id, amount_cents, available_at, memo
    ) values (
      new.driver_id, new.id, round(new.driver_payout * 100)::int, now(),
      'Delivery fee · order #' || new.number
    ) on conflict do nothing;

    insert into public.driver_cash_ledger(
      driver_id, order_id, amount, kind, reference
    ) values (
      new.driver_id, new.id, v_cod_debt, 'cod_debt',
      'COD collection · order #' || new.number
    ) on conflict do nothing;
  elsif exists (
    select 1
    from public.checkout_groups g
    where g.id = new.group_id
      and g.payment_status in ('paid', 'partially_refunded')
      and g.provider is distinct from 'paystack_test'
  ) then
    insert into public.driver_ledger_entries(
      driver_id, order_id, amount_cents, available_at, memo
    ) values (
      new.driver_id, new.id, round(new.driver_payout * 100)::int, now(),
      'Delivery fee · order #' || new.number
    ) on conflict do nothing;

    select coalesce(unremitted_cash_debt, 0)
      into v_debt
    from public.driver_profiles
    where user_id = new.driver_id
    for update;
    v_offset := least(v_debt, new.driver_payout);
    if v_offset > 0 then
      insert into public.driver_cash_ledger(
        driver_id, order_id, amount, kind, reference
      ) values (
        new.driver_id, new.id, -v_offset, 'online_offset',
        'Digital delivery offset · order #' || new.number
      ) on conflict do nothing;
    end if;
  else
    return new;
  end if;

  select coalesce(sum(amount), 0)
    into v_debt
  from public.driver_cash_ledger
  where driver_id = new.driver_id;

  update public.driver_profiles
  set
    unremitted_cash_debt = greatest(0, v_debt),
    is_cod_enabled = greatest(0, v_debt) < 500
  where user_id = new.driver_id;
  return new;
end;
$$;

drop trigger if exists orders_credit_driver_delivery on public.orders;
create trigger orders_credit_driver_delivery
  after update of status on public.orders
  for each row execute function public.credit_driver_delivery_and_cod();

create or replace function public.settle_driver_cash(
  p_driver uuid,
  p_amount numeric,
  p_reference text,
  p_actor uuid
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_debt numeric(10,2);
  v_settlement public.driver_cash_settlements;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  select unremitted_cash_debt into v_debt
  from public.driver_profiles
  where user_id = p_driver
  for update;
  if not found then raise exception 'driver_not_found'; end if;
  if p_amount > v_debt then raise exception 'settlement_exceeds_debt'; end if;

  insert into public.driver_cash_settlements(
    driver_id, amount, reference, received_by
  ) values (
    p_driver, p_amount, nullif(trim(p_reference), ''), p_actor
  ) returning * into v_settlement;

  insert into public.driver_cash_ledger(
    driver_id, settlement_id, amount, kind, reference
  ) values (
    p_driver, v_settlement.id, -p_amount, 'settlement', v_settlement.reference
  );

  update public.driver_profiles
  set
    unremitted_cash_debt = greatest(0, v_debt - p_amount),
    is_cod_enabled = greatest(0, v_debt - p_amount) < 500
  where user_id = p_driver;

  return greatest(0, v_debt - p_amount);
end;
$$;

revoke all on function public.settle_driver_cash(uuid, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.settle_driver_cash(uuid, numeric, text, uuid) to service_role;

create or replace function public.settle_merchant_payout(
  p_merchant uuid,
  p_amount numeric,
  p_reference text,
  p_actor uuid
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owed numeric(10,2);
  v_settled numeric(10,2);
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  perform 1 from public.vendors where id = p_merchant for update;
  if not found then raise exception 'merchant_not_found'; end if;

  select coalesce(sum(o.merchant_payout), 0)
    into v_owed
  from public.orders o
  join public.checkout_groups g on g.id = o.group_id
  where o.vendor_id = p_merchant
    and o.status::text in ('delivered', 'collected')
    and g.payment_status::text in ('paid', 'partially_refunded')
    and g.payment_method::text in ('card', 'eft')
    and o.payment_option::text <> 'card_delivery';

  select coalesce(sum(amount), 0)
    into v_settled
  from public.merchant_payout_settlements
  where merchant_id = p_merchant;

  v_owed := greatest(0, v_owed - v_settled);
  if p_amount > v_owed then raise exception 'settlement_exceeds_balance'; end if;

  insert into public.merchant_payout_settlements(
    merchant_id, amount, reference, settled_by
  ) values (
    p_merchant, p_amount, nullif(trim(p_reference), ''), p_actor
  );
  return v_owed - p_amount;
end;
$$;

revoke all on function public.settle_merchant_payout(uuid, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.settle_merchant_payout(uuid, numeric, text, uuid) to service_role;

create or replace function public.activate_merchant_subscription(
  p_merchant uuid,
  p_plan text,
  p_payment_method text,
  p_reference text,
  p_actor uuid
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period_end timestamptz;
  v_amount numeric(10,2);
begin
  if p_plan not in ('daily', 'weekly') then raise exception 'invalid_plan'; end if;
  if p_payment_method not in ('cash', 'eft') then raise exception 'invalid_payment_method'; end if;
  perform 1 from public.vendors where id = p_merchant for update;
  if not found then raise exception 'merchant_not_found'; end if;
  v_amount := case p_plan when 'daily' then 35 else 180 end;
  v_period_end := now() + case p_plan when 'daily' then interval '1 day' else interval '7 days' end;

  insert into public.merchant_subscriptions(
    merchant_id, plan, amount, payment_method, reference, period_start, period_end
  ) values (
    p_merchant, p_plan, v_amount, p_payment_method, nullif(trim(p_reference), ''),
    now(), v_period_end
  );

  update public.vendors
  set
    subscription_plan = p_plan,
    subscription_ends_at = v_period_end,
    is_store_active = true
  where id = p_merchant;

  insert into public.admin_audit(actor_id, action, target, details)
  values (
    p_actor, 'merchant_subscription_activated', p_merchant::text,
    jsonb_build_object('plan', p_plan, 'payment_method', p_payment_method, 'period_end', v_period_end)
  );
  return v_period_end;
end;
$$;

revoke all on function public.activate_merchant_subscription(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.activate_merchant_subscription(uuid, text, text, text, uuid) to service_role;

create or replace function public.claim_delivery_order(
  p_order_id uuid,
  p_driver_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  driver_row public.driver_profiles%rowtype;
  order_row public.orders%rowtype;
  active_order_exists boolean;
begin
  select * into driver_row
  from public.driver_profiles
  where user_id = p_driver_id
  for update;
  if not found then raise exception 'driver_not_found'; end if;

  select * into order_row
  from public.orders
  where id = p_order_id
  for update;
  if not found
    or order_row.driver_id is not null
    or order_row.fulfilment <> 'delivery'
    or order_row.status not in ('preparing', 'ready')
    or order_row.is_demo is distinct from driver_row.is_demo then
    raise exception 'delivery_unavailable';
  end if;

  if order_row.payment_option = 'cash_delivery'
    and (not driver_row.is_cod_enabled or driver_row.unremitted_cash_debt >= 500) then
    raise exception 'cod_unavailable';
  end if;

  if order_row.is_livestock_order
    and (not driver_row.is_livestock_courier or driver_row.vehicle_type <> 'van') then
    raise exception 'livestock_van_required';
  end if;

  select exists (
    select 1
    from public.orders active_order
    where active_order.driver_id = p_driver_id
      and active_order.id <> p_order_id
      and active_order.status in ('preparing', 'ready', 'picked_up', 'out_for_delivery')
      and (active_order.is_livestock_order or order_row.is_livestock_order)
  ) into active_order_exists;
  if active_order_exists then raise exception 'livestock_direct_delivery_only'; end if;

  update public.orders
  set driver_id = p_driver_id,
      driver_claimed_at = now()
  where id = p_order_id
  returning * into order_row;
  return to_jsonb(order_row);
end;
$$;

revoke all on function public.claim_delivery_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_delivery_order(uuid, uuid) to service_role;

alter table public.driver_cash_ledger enable row level security;
alter table public.driver_cash_settlements enable row level security;
alter table public.merchant_payout_settlements enable row level security;

revoke all on public.driver_cash_ledger from public, anon, authenticated;
revoke all on public.driver_cash_settlements from public, anon, authenticated;
revoke all on public.merchant_payout_settlements from public, anon, authenticated;
grant select on public.driver_cash_ledger to authenticated;
grant select on public.driver_cash_settlements to authenticated;
grant select on public.merchant_payout_settlements to authenticated;

drop policy if exists driver_cash_ledger_owner_select on public.driver_cash_ledger;
create policy driver_cash_ledger_owner_select
  on public.driver_cash_ledger for select
  to authenticated
  using (driver_id = auth.uid() or public.auth_role() = 'admin');

drop policy if exists driver_cash_settlements_owner_select on public.driver_cash_settlements;
create policy driver_cash_settlements_owner_select
  on public.driver_cash_settlements for select
  to authenticated
  using (driver_id = auth.uid() or public.auth_role() = 'admin');

drop policy if exists merchant_payout_settlements_owner_select on public.merchant_payout_settlements;
create policy merchant_payout_settlements_owner_select
  on public.merchant_payout_settlements for select
  to authenticated
  using (
    merchant_id in (select id from public.vendors where owner_id = auth.uid())
    or public.auth_role() = 'admin'
  );

grant select, insert, update on public.driver_cash_ledger to service_role;
grant select, insert, update on public.driver_cash_settlements to service_role;
grant select, insert, update on public.merchant_payout_settlements to service_role;
