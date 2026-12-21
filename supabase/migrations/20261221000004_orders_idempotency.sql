alter table public.orders
  add column if not exists idempotency_key text;

create unique index if not exists orders_customer_idempotency_key_uniq
  on public.orders (customer_id, idempotency_key)
  where idempotency_key is not null;
