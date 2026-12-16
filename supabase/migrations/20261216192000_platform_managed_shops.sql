alter table public.vendors
  add column if not exists platform_managed boolean not null default false;

create index if not exists vendors_platform_managed_idx
  on public.vendors (id)
  where platform_managed;
