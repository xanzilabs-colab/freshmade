alter table public.shop_run_receipts
  add column if not exists file_name text;
