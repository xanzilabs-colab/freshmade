alter table public.payouts
  add column if not exists paystack_status text,
  add column if not exists paystack_checked_at timestamptz,
  add column if not exists processed_at timestamptz;

alter table public.driver_payouts
  add column if not exists paystack_status text,
  add column if not exists paystack_checked_at timestamptz,
  add column if not exists processed_at timestamptz;
