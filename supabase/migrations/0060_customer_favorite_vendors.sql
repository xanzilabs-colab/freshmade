create table public.customer_favorite_vendors (
  customer_id uuid not null references public.profiles(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (customer_id, vendor_id)
);

create index customer_favorite_vendors_vendor_idx
  on public.customer_favorite_vendors(vendor_id, created_at desc);

alter table public.customer_favorite_vendors enable row level security;
revoke all on public.customer_favorite_vendors from public, anon, authenticated;
grant select, insert, delete on public.customer_favorite_vendors to service_role;
