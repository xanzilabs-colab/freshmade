alter type public.order_status add value if not exists 'awaiting_payment_confirmation';

alter table public.vendors
  add column if not exists shap_id text;

create unique index if not exists vendors_shap_id_unique
  on public.vendors(lower(btrim(shap_id)))
  where shap_id is not null;

alter table public.checkout_groups
  add column if not exists payshap_recipient_name text,
  add column if not exists payshap_recipient_shap_id text,
  add column if not exists payshap_reference text,
  add column if not exists payshap_confirmed_by uuid references public.profiles(id),
  add column if not exists payshap_confirmed_at timestamptz,
  add column if not exists payshap_expires_at timestamptz;

alter table public.orders
  add column if not exists payshap_recipient_name text,
  add column if not exists payshap_recipient_shap_id text,
  add column if not exists payshap_reference text,
  add column if not exists payshap_confirmed_by uuid references public.profiles(id),
  add column if not exists payshap_confirmed_at timestamptz,
  add column if not exists payshap_expires_at timestamptz;

create table if not exists public.payshap_settings (
  id boolean primary key default true check (id),
  recipient_name text,
  shap_id text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

alter table public.payshap_settings enable row level security;
revoke all on public.payshap_settings from public, anon, authenticated;
grant select, insert, update, delete on public.payshap_settings to service_role;

create table if not exists public.payshap_vendor_fee_ledger (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  amount_cents integer not null check (amount_cents >= 0),
  reason text not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  settled_by uuid references public.profiles(id),
  unique (order_id)
);

alter table public.parcel_deliveries
  add column if not exists payshap_recipient_name text,
  add column if not exists payshap_recipient_shap_id text,
  add column if not exists payshap_reference text,
  add column if not exists payshap_confirmed_by uuid references public.profiles(id),
  add column if not exists payshap_confirmed_at timestamptz,
  add column if not exists payshap_expires_at timestamptz;

alter table public.shop_lists
  add column if not exists payshap_recipient_name text,
  add column if not exists payshap_recipient_shap_id text,
  add column if not exists payshap_reference text,
  add column if not exists payshap_confirmed_by uuid references public.profiles(id),
  add column if not exists payshap_confirmed_at timestamptz,
  add column if not exists payshap_expires_at timestamptz;

alter table public.payshap_vendor_fee_ledger enable row level security;
revoke all on public.payshap_vendor_fee_ledger from public, anon, authenticated;
grant select, insert, update, delete on public.payshap_vendor_fee_ledger to service_role;

create unique index if not exists checkout_groups_payshap_reference_unique
  on public.checkout_groups(payshap_reference)
  where payshap_reference is not null;

create unique index if not exists orders_payshap_reference_unique
  on public.orders(payshap_reference)
  where payshap_reference is not null;

alter table public.checkout_groups
  drop constraint if exists checkout_groups_payment_option_check,
  add constraint checkout_groups_payment_option_check
    check (payment_option in (
      'apple_pay','google_pay','card','saved_card','pay_online','wallet',
      'payshap','cash_delivery','card_delivery','cash_collection','card_collection'
    ));

alter table public.orders
  drop constraint if exists orders_payment_option_check,
  add constraint orders_payment_option_check
    check (payment_option in (
      'apple_pay','google_pay','card','saved_card','pay_online','wallet',
      'payshap','cash_delivery','card_delivery','cash_collection','card_collection'
    ));

alter table public.shop_lists
  drop constraint if exists shop_lists_payment_option_check,
  add constraint shop_lists_payment_option_check
    check (payment_option is null or payment_option in (
      'wallet','card','pay_online','payshap','cash_delivery'
    ));

notify pgrst, 'reload schema';
