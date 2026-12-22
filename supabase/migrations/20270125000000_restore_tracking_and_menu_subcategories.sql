begin;

create table if not exists public.order_tracking_locations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  updated_at timestamptz not null default now()
);

create index if not exists order_tracking_locations_customer_idx
  on public.order_tracking_locations (customer_id);

alter table public.order_tracking_locations enable row level security;
revoke all on public.order_tracking_locations from public, anon, authenticated;
grant select on public.order_tracking_locations to authenticated;
grant all on public.order_tracking_locations to service_role;

drop policy if exists order_tracking_locations_customer_read on public.order_tracking_locations;
create policy order_tracking_locations_customer_read
  on public.order_tracking_locations for select to authenticated
  using (customer_id = auth.uid());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'order_tracking_locations'
    ) then
    alter publication supabase_realtime add table public.order_tracking_locations;
  end if;
end;
$$;

create or replace function public.clear_inactive_order_tracking_location()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.status <> 'out_for_delivery' then
    delete from public.order_tracking_locations where order_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.clear_inactive_order_tracking_location() from public, anon, authenticated;
drop trigger if exists orders_clear_inactive_tracking_location on public.orders;
create trigger orders_clear_inactive_tracking_location
  after update of status on public.orders
  for each row
  when (new.status is distinct from old.status)
  execute function public.clear_inactive_order_tracking_location();

create table if not exists public.shop_catalogue_subcategories (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.shop_catalogue_categories(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  slug text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category_id, name),
  unique (category_id, slug)
);

create index if not exists shop_catalogue_subcategories_category_idx
  on public.shop_catalogue_subcategories(category_id, sort_order, name);

alter table public.shop_catalogue_products
  add column if not exists subcategory_id uuid
    references public.shop_catalogue_subcategories(id) on delete set null;

alter table public.products
  add column if not exists subcategory_id uuid
    references public.shop_catalogue_subcategories(id) on delete set null;

create index if not exists shop_catalogue_products_subcategory_idx
  on public.shop_catalogue_products(subcategory_id, is_active, name);
create index if not exists products_subcategory_idx
  on public.products(subcategory_id, is_available, deleted_at);

drop trigger if exists shop_catalogue_subcategories_updated on public.shop_catalogue_subcategories;
create trigger shop_catalogue_subcategories_updated
  before update on public.shop_catalogue_subcategories
  for each row execute function public.set_updated_at();

alter table public.shop_catalogue_subcategories enable row level security;
revoke all on public.shop_catalogue_subcategories from public, anon, authenticated;
grant select on public.shop_catalogue_subcategories to anon, authenticated;
grant all on public.shop_catalogue_subcategories to service_role;

drop policy if exists shop_catalogue_subcategories_public_read on public.shop_catalogue_subcategories;
create policy shop_catalogue_subcategories_public_read
  on public.shop_catalogue_subcategories for select to anon, authenticated
  using (is_active);

drop policy if exists shop_catalogue_subcategories_admin_write on public.shop_catalogue_subcategories;
create policy shop_catalogue_subcategories_admin_write
  on public.shop_catalogue_subcategories for all to authenticated
  using (public.auth_role() = 'admin')
  with check (public.auth_role() = 'admin');

notify pgrst, 'reload schema';
commit;
