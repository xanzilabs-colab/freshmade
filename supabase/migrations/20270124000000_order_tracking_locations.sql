create table public.order_tracking_locations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  updated_at timestamptz not null default now()
);

create index order_tracking_locations_customer_idx
  on public.order_tracking_locations (customer_id);

alter table public.order_tracking_locations enable row level security;
revoke all on public.order_tracking_locations from public, anon, authenticated;
grant select on public.order_tracking_locations to authenticated;
grant all on public.order_tracking_locations to service_role;

create policy order_tracking_locations_customer_read
  on public.order_tracking_locations for select to authenticated
  using (customer_id = auth.uid());

do $$
begin
  if not exists (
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

create trigger orders_clear_inactive_tracking_location
  after update of status on public.orders
  for each row
  when (new.status is distinct from old.status)
  execute function public.clear_inactive_order_tracking_location();
