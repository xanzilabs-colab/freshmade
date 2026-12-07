alter table public.vendor_private
  add column if not exists bank_code text,
  add column if not exists paystack_recipient_code text,
  add column if not exists paystack_recipient_mode text;

create table public.driver_private (
  driver_id uuid primary key references public.driver_profiles(user_id) on delete cascade,
  bank_name text not null,
  account_type text not null check (account_type in (
    'Cheque/Current','Savings','Transmission',
    'Business Cheque/Current','Business Savings','Business Transmission'
  )),
  account_holder text not null,
  account_number_enc text not null,
  branch_code text not null,
  bank_code text not null,
  paystack_recipient_code text,
  paystack_recipient_mode text,
  updated_at timestamptz not null default now()
);
create trigger driver_private_updated before update on public.driver_private
  for each row execute function public.set_updated_at();
alter table public.driver_private enable row level security;
revoke all on public.driver_private from public, anon, authenticated;
grant select, insert, update on public.driver_private to service_role;

alter table public.payouts add column if not exists transfer_code text;

create table public.driver_payouts (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles(user_id),
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'requested' check (status in ('requested','processing','paid','failed')),
  method text not null default 'paystack',
  reference text unique,
  transfer_code text,
  requested_at timestamptz not null default now(),
  paid_at timestamptz,
  processed_by uuid references public.profiles(id),
  note text
);
create index driver_payouts_queue_idx on public.driver_payouts(status, requested_at);
alter table public.driver_payouts enable row level security;
revoke all on public.driver_payouts from public, anon, authenticated;
grant select, insert, update on public.driver_payouts to service_role;

create table public.driver_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles(user_id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  payout_id uuid references public.driver_payouts(id) on delete cascade,
  amount_cents int not null check (amount_cents <> 0),
  available_at timestamptz,
  voided_at timestamptz,
  memo text not null,
  created_at timestamptz not null default now(),
  check (order_id is null or payout_id is null)
);
create unique index driver_ledger_order_earning_idx
  on public.driver_ledger_entries(order_id) where order_id is not null and amount_cents > 0;
create unique index driver_ledger_payout_idx
  on public.driver_ledger_entries(payout_id) where payout_id is not null;
create index driver_ledger_wallet_idx on public.driver_ledger_entries(driver_id, available_at);
alter table public.driver_ledger_entries enable row level security;
revoke all on public.driver_ledger_entries from public, anon, authenticated;
grant select, insert, update on public.driver_ledger_entries to service_role;

create or replace function public.driver_wallet_totals(p_driver uuid)
returns table (available_cents bigint, pending_cents bigint)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(sum(entry.amount_cents) filter (where entry.available_at is not null and entry.available_at <= now()), 0),
    coalesce(sum(entry.amount_cents) filter (where entry.amount_cents > 0 and (entry.available_at is null or entry.available_at > now())), 0)
  from public.driver_ledger_entries entry
  where entry.driver_id = p_driver and entry.voided_at is null;
$$;
revoke all on function public.driver_wallet_totals(uuid) from public, anon, authenticated;
grant execute on function public.driver_wallet_totals(uuid) to service_role;

create or replace function public.credit_driver_delivery_earning()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'delivered'
     and old.status is distinct from new.status
     and new.fulfilment = 'delivery'
     and new.driver_id is not null
     and not coalesce(new.is_demo, false)
     and new.delivery_fee_cents > 0
     and exists (
       select 1 from public.checkout_groups
       where id = new.group_id and payment_status = 'paid'
     ) then
    insert into public.driver_ledger_entries(
      driver_id, order_id, amount_cents, available_at, memo
    ) values (
      new.driver_id, new.id, new.delivery_fee_cents, now(),
      'Delivery fee · order #' || new.number
    ) on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger orders_credit_driver_delivery
  after update of status on public.orders
  for each row execute function public.credit_driver_delivery_earning();

create or replace function public.request_driver_payout(p_driver uuid, p_amount int)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payout uuid;
  v_available bigint;
  v_minimum int;
begin
  if p_amount <= 0 then raise exception 'invalid_amount'; end if;
  perform 1 from public.driver_profiles
  where user_id = p_driver and not coalesce(is_demo, false)
  for update;
  if not found then raise exception 'driver_not_found'; end if;
  if not exists (
    select 1 from public.driver_private
    where driver_id = p_driver and account_number_enc is not null
      and bank_name is not null and account_holder is not null and bank_code is not null
  ) then raise exception 'bank_details_required'; end if;
  select coalesce((value #>> '{}')::int, 5000) into v_minimum
  from public.platform_settings where key = 'payout_min_cents';
  select coalesce(sum(amount_cents), 0) into v_available
  from public.driver_ledger_entries
  where driver_id = p_driver and voided_at is null
    and available_at is not null and available_at <= now();
  if p_amount < coalesce(v_minimum, 5000) then raise exception 'payout_below_minimum'; end if;
  if p_amount > v_available then raise exception 'insufficient_balance'; end if;
  insert into public.driver_payouts(driver_id, amount_cents)
  values (p_driver, p_amount) returning id into v_payout;
  insert into public.driver_ledger_entries(driver_id, payout_id, amount_cents, available_at, memo)
  values (p_driver, v_payout, -p_amount, now(), 'Payout requested');
  return v_payout;
end;
$$;
revoke all on function public.request_driver_payout(uuid, int) from public, anon, authenticated;
grant execute on function public.request_driver_payout(uuid, int) to service_role;

create table public.vendor_subscriptions (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  interval text not null check (interval in ('daily','weekly')),
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'pending_payment'
    check (status in ('pending_payment','active','past_due','cancelled','activation_failed')),
  provider text not null default 'paystack',
  provider_mode text not null check (provider_mode in ('test','live')),
  payment_reference text not null unique,
  customer_code text,
  plan_code text,
  subscription_code text,
  authorization_code_enc text,
  starts_at timestamptz,
  next_payment_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vendor_one_active_subscription_idx
  on public.vendor_subscriptions(vendor_id) where status = 'active';
create index vendor_subscriptions_reference_idx on public.vendor_subscriptions(payment_reference);
create trigger vendor_subscriptions_updated before update on public.vendor_subscriptions
  for each row execute function public.set_updated_at();
alter table public.vendor_subscriptions enable row level security;
revoke all on public.vendor_subscriptions from public, anon, authenticated;
grant select, insert, update on public.vendor_subscriptions to service_role;

create table public.vendor_campaigns (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  duration_hours int not null check (duration_hours in (24,48)),
  amount_cents int not null check (
    (duration_hours = 24 and amount_cents = 2200)
    or (duration_hours = 48 and amount_cents = 4000)
  ),
  status text not null default 'pending_payment'
    check (status in ('pending_payment','active','expired','failed','cancelled')),
  payment_reference text not null unique,
  provider text not null default 'paystack',
  paid_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);
create index vendor_campaigns_active_idx on public.vendor_campaigns(status, starts_at, ends_at);
alter table public.vendor_campaigns enable row level security;
revoke all on public.vendor_campaigns from public, anon, authenticated;
grant select, insert, update on public.vendor_campaigns to service_role;

alter table public.payment_events
  add column if not exists reference_key text,
  add column if not exists campaign_id uuid references public.vendor_campaigns(id) on delete set null;

comment on table public.driver_ledger_entries is
  'Driver payout accounting. Completed paid delivery fees are credited as driver earnings.';
comment on table public.vendor_subscriptions is
  'Paystack recurring vendor plans; reusable authorization codes are encrypted at rest.';
comment on table public.vendor_campaigns is
  'Paid sponsored placements; discounts remain in promotions and are not advertising campaigns.';
