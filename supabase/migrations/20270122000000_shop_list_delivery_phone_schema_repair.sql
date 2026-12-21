alter table public.shop_lists
  add column if not exists delivery_phone_e164 text;

create index if not exists shop_lists_delivery_phone_idx
  on public.shop_lists(delivery_phone_e164)
  where delivery_phone_e164 is not null;

notify pgrst, 'reload schema';
