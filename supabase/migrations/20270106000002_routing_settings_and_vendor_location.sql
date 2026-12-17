create table if not exists public.zones (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.vendors
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists zone_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'vendors_zone_id_fkey'
      and conrelid = 'public.vendors'::regclass
  ) then
    alter table public.vendors
      add constraint vendors_zone_id_fkey
      foreign key (zone_id) references public.zones(id);
  end if;
end
$$;

update public.vendors v
set lat = pin.lat,
    lng = pin.lng
from public.vendor_pin_v pin
where pin.vendor_id = v.id
  and (v.lat is null or v.lng is null);

create table if not exists public.routing_settings (
  id int primary key default 1 check (id = 1),
  stop_penalty_minutes numeric(5,2) not null default 6,
  cost_per_km_minutes numeric(5,2) not null default 2,
  max_stops int not null default 3 check (max_stops between 1 and 3),
  max_detour_km numeric(5,2) not null default 12,
  road_factor numeric(3,2) not null default 1.3,
  boost_bonus_cap_percent numeric(4,2) not null default 10,
  boost_radius_km numeric(5,2) not null default 5,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

insert into public.routing_settings (id) values (1) on conflict do nothing;

alter table public.routing_settings enable row level security;
drop policy if exists "everyone reads routing settings" on public.routing_settings;
create policy "everyone reads routing settings"
on public.routing_settings for select using (true);

create or replace function public.vendor_boost_radius_km(v_id uuid)
returns numeric
language sql stable security definer set search_path = public
as $$
  select case
    when exists (
      select 1 from public.vendors v
      where v.id = v_id and v.lat is not null and v.lng is not null
    ) then (select boost_radius_km from public.routing_settings where id = 1)
    else 0
  end;
$$;

comment on column public.vendors.minimum_order_cents is
  'DEPRECATED. Minimums are platform-level in pricing_settings. Do not read this column.';

create table if not exists public.pricing_settings (
  id int primary key default 1 check (id = 1),
  food_minimum_cents bigint not null default 10000,
  shop_minimum_cents bigint not null default 10000,
  liquor_minimum_cents bigint not null default 15000,
  updated_at timestamptz not null default now()
);

insert into public.pricing_settings (id) values (1) on conflict do nothing;
