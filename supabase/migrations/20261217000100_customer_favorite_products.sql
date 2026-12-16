create table public.customer_favorite_products (
  customer_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (customer_id, product_id)
);

create index customer_favorite_products_product_idx
  on public.customer_favorite_products(product_id, created_at desc);

alter table public.customer_favorite_products enable row level security;
revoke all on public.customer_favorite_products from public, anon, authenticated;
grant select, insert, delete on public.customer_favorite_products to service_role;
