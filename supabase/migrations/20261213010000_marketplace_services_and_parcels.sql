insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
values
  ('spaza-shops', 'Spaza Shops', null, 12, true, null),
  ('hubbly-products', 'Hubbly Products', null, 13, true, null)
on conflict (slug) do update
set name = excluded.name,
    emoji = excluded.emoji,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id;

with service_categories(parent_slug, slug, name, sort_order) as (
  values
    ('spaza-shops', 'spaza-pantry', 'Pantry & Groceries', 1),
    ('spaza-shops', 'spaza-drinks-snacks', 'Drinks & Snacks', 2),
    ('spaza-shops', 'spaza-household', 'Household Essentials', 3),
    ('hubbly-products', 'hubbly-devices', 'Hubbly Devices', 1),
    ('hubbly-products', 'hubbly-accessories', 'Hubbly Accessories', 2)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
select child.slug, child.name, null, child.sort_order, true, parent.id
from service_categories child
join public.categories parent on parent.slug = child.parent_slug
on conflict (slug) do update
set name = excluded.name,
    emoji = excluded.emoji,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id;

create table public.parcel_deliveries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id),
  driver_id uuid references public.profiles(id),
  status text not null default 'requested'
    check (status in ('requested', 'assigned', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled')),
  parcel_size text not null check (parcel_size in ('small', 'medium', 'large')),
  description text not null check (length(description) between 3 and 240),
  pickup_address text not null check (length(pickup_address) between 5 and 240),
  pickup_landmark text,
  sender_name text not null check (length(sender_name) between 2 and 100),
  sender_phone_e164 text not null,
  dropoff_address text not null check (length(dropoff_address) between 5 and 240),
  dropoff_landmark text,
  recipient_name text not null check (length(recipient_name) between 2 and 100),
  recipient_phone_e164 text not null,
  payer text not null check (payer in ('sender', 'recipient')),
  parcel_price_cents integer not null check (parcel_price_cents > 0),
  fare_cents integer not null check (fare_cents > 0),
  service_fee_cents integer not null default 600 check (service_fee_cents >= 0),
  cash_collected_at timestamptz,
  pickup_pin_hash text not null,
  dropoff_pin_hash text not null,
  failed_pin_attempts integer not null default 0 check (failed_pin_attempts between 0 and 10),
  requested_at timestamptz not null default now(),
  assigned_at timestamptz,
  picked_up_at timestamptz,
  out_for_delivery_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now()
);

create index parcel_deliveries_board_idx on public.parcel_deliveries (requested_at)
  where status = 'requested' and driver_id is null;
create index parcel_deliveries_customer_idx on public.parcel_deliveries (customer_id, requested_at desc);
create index parcel_deliveries_driver_idx on public.parcel_deliveries (driver_id, requested_at desc)
  where driver_id is not null;
create trigger parcel_deliveries_updated before update on public.parcel_deliveries
  for each row execute function public.set_updated_at();

alter table public.parcel_deliveries enable row level security;
revoke all on public.parcel_deliveries from public, anon, authenticated;
grant select, insert, update on public.parcel_deliveries to service_role;

create or replace function public.claim_parcel_delivery(p_parcel_id uuid, p_driver_id uuid)
returns public.parcel_deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  driver_row public.driver_profiles%rowtype;
  parcel public.parcel_deliveries%rowtype;
begin
  select * into driver_row
  from public.driver_profiles
  where user_id = p_driver_id
  for update;
  if not found or driver_row.is_demo then
    raise exception 'parcel_driver_required';
  end if;
  if not driver_row.is_cod_enabled or driver_row.unremitted_cash_debt >= 500 then
    raise exception 'cod_unavailable';
  end if;

  update public.parcel_deliveries
  set driver_id = p_driver_id,
      status = 'assigned',
      assigned_at = now()
  where id = p_parcel_id
    and driver_id is null
    and status = 'requested'
  returning * into parcel;
  if not found then
    raise exception 'parcel_unavailable';
  end if;
  return parcel;
end;
$$;
revoke all on function public.claim_parcel_delivery(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_parcel_delivery(uuid, uuid) to service_role;

create or replace function public.transition_parcel_delivery(
  p_parcel_id uuid,
  p_driver_id uuid,
  p_action text,
  p_pin text default null
)
returns public.parcel_deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  parcel public.parcel_deliveries%rowtype;
begin
  select * into parcel
  from public.parcel_deliveries
  where id = p_parcel_id and driver_id = p_driver_id
  for update;
  if not found then
    raise exception 'parcel_driver_mismatch';
  end if;
  if parcel.failed_pin_attempts >= 10 then
    raise exception 'parcel_pin_locked';
  end if;

  if p_action = 'collect_cash' then
    if not (
      (parcel.payer = 'sender' and parcel.status = 'assigned')
      or (parcel.payer = 'recipient' and parcel.status = 'out_for_delivery')
    ) or parcel.cash_collected_at is not null then
      raise exception 'parcel_transition_invalid';
    end if;
    update public.parcel_deliveries
    set cash_collected_at = now()
    where id = p_parcel_id returning * into parcel;
  elsif p_action = 'picked_up' then
    if parcel.status <> 'assigned' then
      raise exception 'parcel_transition_invalid';
    end if;
    if parcel.payer = 'sender' and parcel.cash_collected_at is null then
      raise exception 'parcel_payment_required';
    end if;
    if p_pin is null or length(p_pin) <> 6 or encode(digest(p_pin, 'sha256'), 'hex') <> parcel.pickup_pin_hash then
      update public.parcel_deliveries
      set failed_pin_attempts = failed_pin_attempts + 1
      where id = p_parcel_id
      returning * into parcel;
      return parcel;
    end if;
    update public.parcel_deliveries
    set status = 'picked_up', picked_up_at = now()
    where id = p_parcel_id returning * into parcel;
  elsif p_action = 'on_the_way' then
    if parcel.status <> 'picked_up' then
      raise exception 'parcel_transition_invalid';
    end if;
    update public.parcel_deliveries
    set status = 'out_for_delivery', out_for_delivery_at = now()
    where id = p_parcel_id returning * into parcel;
  elsif p_action = 'delivered' then
    if parcel.status <> 'out_for_delivery' then
      raise exception 'parcel_transition_invalid';
    end if;
    if parcel.cash_collected_at is null then
      raise exception 'parcel_payment_required';
    end if;
    if p_pin is null or length(p_pin) <> 6 or encode(digest(p_pin, 'sha256'), 'hex') <> parcel.dropoff_pin_hash then
      update public.parcel_deliveries
      set failed_pin_attempts = failed_pin_attempts + 1
      where id = p_parcel_id
      returning * into parcel;
      return parcel;
    end if;
    update public.parcel_deliveries
    set status = 'delivered', delivered_at = now()
    where id = p_parcel_id returning * into parcel;
  else
    raise exception 'parcel_action_invalid';
  end if;
  return parcel;
end;
$$;
revoke all on function public.transition_parcel_delivery(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.transition_parcel_delivery(uuid, uuid, text, text) to service_role;

alter table public.driver_ledger_entries
  add column parcel_id uuid references public.parcel_deliveries(id) on delete cascade;
alter table public.driver_ledger_entries
  drop constraint if exists driver_ledger_entries_check;
alter table public.driver_ledger_entries
  add constraint driver_ledger_entries_source_check
  check (num_nonnulls(order_id, payout_id, parcel_id) <= 1);
create unique index driver_ledger_parcel_earning_idx
  on public.driver_ledger_entries(parcel_id)
  where parcel_id is not null and amount_cents > 0;

alter table public.driver_cash_ledger
  add column parcel_id uuid references public.parcel_deliveries(id) on delete cascade;
alter table public.driver_cash_ledger
  drop constraint if exists driver_cash_ledger_check;
alter table public.driver_cash_ledger
  add constraint driver_cash_ledger_source_check
  check (num_nonnulls(order_id, settlement_id, parcel_id) = 1);
create unique index driver_cash_ledger_parcel_idx
  on public.driver_cash_ledger(parcel_id)
  where parcel_id is not null;

create or replace function public.record_parcel_delivery_earnings()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  debt numeric(10,2);
begin
  if new.status <> 'delivered'
    or old.status is not distinct from new.status
    or new.driver_id is null
    or new.cash_collected_at is null then
    return new;
  end if;

  insert into public.driver_ledger_entries(driver_id, parcel_id, amount_cents, available_at, memo)
  values (
    new.driver_id, new.id, new.parcel_price_cents, now(),
    'Parcel fare · ' || new.id
  ) on conflict do nothing;
  insert into public.driver_cash_ledger(driver_id, parcel_id, amount, kind, reference)
  values (
    new.driver_id, new.id, new.service_fee_cents::numeric / 100, 'cod_debt',
    'Parcel service fee · ' || new.id
  ) on conflict do nothing;

  select coalesce(sum(amount), 0) into debt
  from public.driver_cash_ledger
  where driver_id = new.driver_id;
  update public.driver_profiles
  set unremitted_cash_debt = greatest(0, debt),
      is_cod_enabled = greatest(0, debt) < 500
  where user_id = new.driver_id;
  return new;
end;
$$;

create trigger parcel_deliveries_record_earnings
  after update of status on public.parcel_deliveries
  for each row execute function public.record_parcel_delivery_earnings();
