alter table public.checkout_groups
  add column if not exists tip_amount numeric(12, 2) not null default 0;
alter table public.orders
  add column if not exists tip_amount numeric(12, 2) not null default 0;
alter table public.parcel_deliveries
  add column if not exists tip_amount numeric(12, 2) not null default 0;
alter table public.shop_lists
  add column if not exists tip_amount numeric(12, 2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'checkout_groups_tip_amount_check') then
    alter table public.checkout_groups
      add constraint checkout_groups_tip_amount_check check (tip_amount >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_tip_amount_check') then
    alter table public.orders
      add constraint orders_tip_amount_check check (tip_amount >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'parcel_deliveries_tip_amount_check') then
    alter table public.parcel_deliveries
      add constraint parcel_deliveries_tip_amount_check check (tip_amount >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'shop_lists_tip_amount_check') then
    alter table public.shop_lists
      add constraint shop_lists_tip_amount_check check (tip_amount >= 0);
  end if;
end;
$$;

alter table public.driver_ledger_entries
  add column if not exists shop_run_id uuid references public.shop_runs(id) on delete cascade,
  add column if not exists entry_type text not null default 'earning';

alter table public.driver_ledger_entries
  drop constraint if exists driver_ledger_entries_source_check;
alter table public.driver_ledger_entries
  add constraint driver_ledger_entries_source_check
  check (num_nonnulls(order_id, payout_id, parcel_id, shop_run_id) <= 1);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'driver_ledger_entries_entry_type_check') then
    alter table public.driver_ledger_entries
      add constraint driver_ledger_entries_entry_type_check check (entry_type in ('earning', 'tip'));
  end if;
end;
$$;

drop index if exists public.driver_ledger_order_earning_idx;
create unique index driver_ledger_order_earning_idx
  on public.driver_ledger_entries(order_id, entry_type)
  where order_id is not null and amount_cents > 0;

drop index if exists public.driver_ledger_parcel_earning_idx;
create unique index driver_ledger_parcel_earning_idx
  on public.driver_ledger_entries(parcel_id, entry_type)
  where parcel_id is not null and amount_cents > 0;

create unique index if not exists driver_ledger_shop_run_earning_idx
  on public.driver_ledger_entries(shop_run_id, entry_type)
  where shop_run_id is not null and amount_cents > 0;

create or replace function public.set_checkout_tip(
  p_group_id uuid,
  p_customer_id uuid,
  p_tip_amount numeric
)
returns public.checkout_groups
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_group public.checkout_groups%rowtype;
  v_tip_cents integer;
  v_old_tip_cents integer;
  v_order_count integer;
  v_share integer;
begin
  if p_tip_amount is null or p_tip_amount < 0 or p_tip_amount > 21474836
    or p_tip_amount <> trunc(p_tip_amount) then
    raise exception 'invalid_driver_tip';
  end if;

  select * into v_group
  from public.checkout_groups
  where id = p_group_id and customer_id = p_customer_id
  for update;
  if not found then
    raise exception 'checkout_not_payable';
  end if;
  if v_group.payment_status not in ('unpaid', 'not_applicable') then
    if v_group.payment_status in ('paid', 'partially_refunded')
      and v_group.tip_amount = p_tip_amount then
      return v_group;
    end if;
    raise exception 'checkout_not_payable';
  end if;
  if v_group.payment_status = 'unpaid' and v_group.expires_at <= now() then
    raise exception 'checkout_not_payable';
  end if;

  if p_tip_amount > 0 and v_group.fulfilment <> 'delivery' then
    raise exception 'tip_requires_delivery';
  end if;

  v_tip_cents := (p_tip_amount * 100)::integer;
  v_old_tip_cents := round(v_group.tip_amount * 100)::integer;
  if v_group.total_cents + v_tip_cents - v_old_tip_cents > 2147483647 then
    raise exception 'checkout_total_exceeds_payment_limit';
  end if;

  select count(*) into v_order_count
  from public.orders
  where group_id = p_group_id and fulfilment = 'delivery';
  if v_tip_cents > 0 and v_order_count = 0 then
    raise exception 'tip_order_missing';
  end if;

  update public.checkout_groups
  set tip_amount = p_tip_amount,
      total_cents = total_cents + v_tip_cents - v_old_tip_cents
  where id = p_group_id
  returning * into v_group;

  if v_order_count > 0 then
    v_share := v_tip_cents / v_order_count;
    with ranked_orders as (
      select id,
        row_number() over (order by id) as position,
        count(*) over () as order_count
      from public.orders
      where group_id = p_group_id and fulfilment = 'delivery'
    ),
    allocations as (
      select id,
        case when position = order_count
          then v_tip_cents - v_share * (order_count - 1)
          else v_share
        end as allocated_cents
      from ranked_orders
    )
    update public.orders as o
    set tip_amount = allocations.allocated_cents::numeric / 100,
        total_cents = o.total_cents + allocations.allocated_cents - round(o.tip_amount * 100)::integer
    from allocations
    where o.id = allocations.id;
  end if;

  return v_group;
end;
$$;

revoke all on function public.set_checkout_tip(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.set_checkout_tip(uuid, uuid, numeric) to service_role;

create or replace function public.set_shop_list_tip(
  p_list_id uuid,
  p_customer_id uuid,
  p_tip_amount numeric
)
returns public.shop_lists
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_list public.shop_lists%rowtype;
  v_tip_cents bigint;
begin
  if p_tip_amount is null or p_tip_amount < 0 or p_tip_amount > 21474836
    or p_tip_amount <> trunc(p_tip_amount) then
    raise exception 'invalid_driver_tip';
  end if;

  select * into v_list
  from public.shop_lists
  where id = p_list_id and owner_id = p_customer_id
  for update;
  if not found or v_list.status <> 'claimed' or v_list.payment_status not in ('unpaid', 'failed')
    or not exists (
      select 1 from public.shop_runs
      where list_id = p_list_id and status = 'claimed' and driver_id is not null
        and claim_expires_at > now()
    ) then
    raise exception 'shop_list_not_payable';
  end if;

  v_tip_cents := (p_tip_amount * 100)::bigint;
  if v_list.subtotal_cents + v_list.holding_cents + v_list.fee_cents + v_tip_cents > 2147483647 then
    raise exception 'shop_list_total_exceeds_payment_limit';
  end if;

  update public.shop_lists
  set tip_amount = p_tip_amount,
      total_cents = subtotal_cents + holding_cents + fee_cents + v_tip_cents
  where id = p_list_id
  returning * into v_list;
  return v_list;
end;
$$;

revoke all on function public.set_shop_list_tip(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.set_shop_list_tip(uuid, uuid, numeric) to service_role;

create or replace function public.credit_driver_order_tip()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_tip_cents integer;
  v_payment_method public.payment_method;
begin
  if new.status <> 'delivered'
    or old.status is not distinct from new.status
    or new.fulfilment <> 'delivery'
    or new.driver_id is null
    or coalesce(new.is_demo, false)
    or new.tip_amount <= 0 then
    return new;
  end if;

  select payment_method into v_payment_method
  from public.checkout_groups
  where id = new.group_id
    and (payment_status in ('paid', 'partially_refunded') or payment_method = 'cash')
    and provider is distinct from 'paystack_test';
  if not found then return new; end if;

  v_tip_cents := round(new.tip_amount * 100)::integer;
  if v_tip_cents <= 0 then return new; end if;

  insert into public.driver_ledger_entries(
    driver_id, order_id, amount_cents, available_at, memo, entry_type
  ) values (
    new.driver_id, new.id, v_tip_cents, now(),
    'Customer tip · order #' || new.number, 'tip'
  ) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists orders_credit_driver_tip on public.orders;
create trigger orders_credit_driver_tip
  after update of status on public.orders
  for each row execute function public.credit_driver_order_tip();
revoke all on function public.credit_driver_order_tip() from public, anon, authenticated;

create or replace function public.credit_driver_parcel_tip()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_tip_cents integer;
begin
  if new.status <> 'delivered'
    or old.status is not distinct from new.status
    or new.driver_id is null
    or new.payment_status <> 'paid'
    or new.tip_amount <= 0 then
    return new;
  end if;

  v_tip_cents := round(new.tip_amount * 100)::integer;
  if v_tip_cents <= 0 then return new; end if;

  insert into public.driver_ledger_entries(
    driver_id, parcel_id, amount_cents, available_at, memo, entry_type
  ) values (
    new.driver_id, new.id, v_tip_cents, now(),
    'Customer tip · parcel ' || coalesce(new.service_number, new.id::text), 'tip'
  ) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists parcel_deliveries_credit_driver_tip on public.parcel_deliveries;
create trigger parcel_deliveries_credit_driver_tip
  after update of status on public.parcel_deliveries
  for each row execute function public.credit_driver_parcel_tip();
revoke all on function public.credit_driver_parcel_tip() from public, anon, authenticated;

create or replace function public.credit_driver_shop_run_tip()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_tip_cents integer;
begin
  if new.status <> 'delivered'
    or old.status is not distinct from new.status
    or new.driver_id is null then
    return new;
  end if;

  select round(l.tip_amount * 100)::integer into v_tip_cents
  from public.shop_lists l
  join public.driver_profiles d on d.user_id = new.driver_id and not d.is_demo
  where l.id = new.list_id and l.payment_status = 'paid';
  if not found or v_tip_cents <= 0 then return new; end if;

  insert into public.driver_ledger_entries(
    driver_id, shop_run_id, amount_cents, available_at, memo, entry_type
  ) values (
    new.driver_id, new.id, v_tip_cents, now(),
    'Customer tip · Shop Run ' || new.id::text, 'tip'
  ) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists shop_runs_credit_driver_tip on public.shop_runs;
create trigger shop_runs_credit_driver_tip
  after update of status on public.shop_runs
  for each row execute function public.credit_driver_shop_run_tip();
revoke all on function public.credit_driver_shop_run_tip() from public, anon, authenticated;
