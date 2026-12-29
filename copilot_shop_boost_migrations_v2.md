# Copilot Companion v2: Revised Migrations for the Shop Rebuild and Boost

This replaces the migrations in **copilot shop boost migrations and snippets**. The React card and routing function in that file are still valid. Use this file for every SQL step.

Matched to the schema you sent:
- `vendors.category_id` references `categories(id)`. The department is set on `categories`, and vendors inherit it.
- `vendors.is_store_active` and `vendors.orders_paused` define "open". There is no `is_open` column.
- `vendors` has no `lat`, `lng`, or `zone_id`. These are added below as additive columns. If onboarding already stores location in another table, point the migration at that table instead, and do not duplicate it.
- `vendors.minimum_order_cents` (default 4000) is deprecated. Minimums now come from `pricing_settings` only.

Still to confirm before running: the product listing table name (assumed `vendor_product_listings`), its stock column (assumed `stock_on_hand`), and the catalogue product table name (assumed `catalogue_products`). Check them against the schema first.

---

## 1. Migrations (run in order)

### 1.1 Department on categories

`20270106000001_department_on_categories.sql`

```sql
create type department as enum ('food', 'shop', 'gardens_local_market');

alter table categories
  add column if not exists department department;

-- Set one department per category. Copilot must read the categories table first,
-- then fill in the mapping below using the real category names, and stop if any
-- category is left without a department.
--   food:                 shisanyama and braai, street food, quarters, traditional plates,
--                         offal, walkways, kotas, burgers, wings, chicken meals,
--                         desserts and ice cream (ready to eat), cafe and bakery items (ready to eat)
--   shop:                 groceries, bakery (packaged), sealed drinks, liquor, hubbly,
--                         household, toiletries, live chickens
--   gardens_local_market: fresh produce sold loose
--
-- Template (replace the names with the real ones):
-- update categories set department = 'food' where name in ('Kotas', 'Wings', ...);
-- update categories set department = 'shop' where name in ('Groceries', 'Liquor', ...);
-- update categories set department = 'gardens_local_market' where name in ('Gardens', ...);

do $$
begin
  if exists (select 1 from categories where department is null) then
    raise exception 'Every category needs a department before this migration completes';
  end if;
end $$;

alter table categories alter column department set not null;

-- Vendors inherit the department from their category. Keep it as a derived value.
alter table vendors
  add column if not exists department department;

update vendors v set department = c.department
from categories c
where v.category_id = c.id;

-- Keep the vendor's department in step with its category when either changes.
create or replace function sync_vendor_department()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.category_id is not null then
    select department into new.department from categories where id = new.category_id;
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_sync_department on vendors;
create trigger vendors_sync_department
before insert or update of category_id on vendors
for each row execute function sync_vendor_department();

-- Product-level department, for the Gardens and local market split and for admin overrides.
alter table catalogue_products
  add column if not exists department department,
  add column if not exists department_override boolean not null default false,
  add column if not exists department_override_reason text;

update catalogue_products p set department = c.department
from categories c
where p.category_id = c.id and p.department is null;
```

Note: `catalogue_products.category_id` is assumed. If products link to categories another way, adjust the last update.

### 1.2 Routing settings, store status, and location

`20270106000002_routing_settings_and_vendor_location.sql`

```sql
-- Additive location and zone columns. Skip any that already exist with a different name.
alter table vendors
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists zone_id uuid references zones(id);

-- Routing settings, one row, admin editable.
create table if not exists routing_settings (
  id int primary key default 1 check (id = 1),
  stop_penalty_minutes numeric(5,2) not null default 6,
  cost_per_km_minutes numeric(5,2) not null default 2,
  max_stops int not null default 3 check (max_stops between 1 and 3),
  max_detour_km numeric(5,2) not null default 12,
  road_factor numeric(3,2) not null default 1.3,
  boost_bonus_cap_percent numeric(4,2) not null default 10,
  boost_radius_km numeric(5,2) not null default 5,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

insert into routing_settings (id) values (1) on conflict do nothing;

alter table routing_settings enable row level security;

drop policy if exists "everyone reads routing settings" on routing_settings;
create policy "everyone reads routing settings"
on routing_settings for select using (true);

-- Boost radius is never entered by the vendor. It is the platform setting, and it is
-- centred on the vendor's own location, so moving the shop moves the radius automatically.
create or replace function vendor_boost_radius_km(v_id uuid)
returns numeric
language sql stable security definer set search_path = public
as $$
  select case
    when exists (select 1 from vendors v where v.id = v_id and v.lat is not null and v.lng is not null)
    then (select boost_radius_km from routing_settings where id = 1)
    else 0
  end;
$$;

-- Deprecate the per-vendor minimum. Keep the column so nothing breaks, stop reading it.
comment on column vendors.minimum_order_cents is
  'DEPRECATED. Minimums are platform-level in pricing_settings. Do not read this column.';

-- Platform minimums, in pricing_settings, read by the cart and the routing engine.
alter table pricing_settings
  add column if not exists food_minimum_cents bigint not null default 10000,
  add column if not exists shop_minimum_cents bigint not null default 10000,
  add column if not exists liquor_minimum_cents bigint not null default 15000;
```

### 1.3 Boost pricing

`20270106000003_boost_pricing.sql`

```sql
create type boost_option_type as enum ('hours', 'days', 'bundle', 'custom_per_day');

create table if not exists boost_pricing (
  id uuid primary key default gen_random_uuid(),
  option_type boost_option_type not null,
  label text not null,
  duration_hours int check (duration_hours is null or duration_hours > 0),
  duration_days int check (duration_days is null or duration_days > 0),
  price_cents bigint not null default 0 check (price_cents >= 0),
  discount_from_days int,
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  is_active boolean not null default false,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

-- Seed inactive with zero prices. Admin sets the real figures and switches each option on.
insert into boost_pricing (option_type, label, duration_hours, duration_days, is_active)
select * from (values
  ('hours'::boost_option_type, '24 hours', 24, null::int, false),
  ('days'::boost_option_type,  '2 days',   null::int, 2, false),
  ('bundle'::boost_option_type,'3 days',   null::int, 3, false),
  ('bundle'::boost_option_type,'5 days',   null::int, 5, false),
  ('bundle'::boost_option_type,'7 days',   null::int, 7, false),
  ('custom_per_day'::boost_option_type,'Custom days', null::int, null::int, false)
) v(option_type, label, duration_hours, duration_days, is_active)
where not exists (select 1 from boost_pricing);

alter table boost_pricing enable row level security;

drop policy if exists "vendors read active boost pricing" on boost_pricing;
create policy "vendors read active boost pricing"
on boost_pricing for select using (
  is_active and exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'vendor')
);

drop policy if exists "admins manage boost pricing" on boost_pricing;
create policy "admins manage boost pricing"
on boost_pricing for all using (
  exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
) with check (
  exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
);
```

### 1.4 Vendor boosts (shop-only, enforced in the database)

`20270106000004_vendor_boosts.sql`

```sql
create type boost_status as enum ('active', 'ended', 'cancelled');
create type boost_payment_method as enum ('earnings', 'paystack');

create table if not exists vendor_boosts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  duration_days int,
  duration_hours int,
  price_cents bigint not null check (price_cents >= 0),
  payment_method boost_payment_method not null,
  payment_reference text,
  status boost_status not null default 'active',
  created_at timestamptz not null default now(),
  constraint boost_dates check (ends_at > starts_at)
);

create index if not exists vendor_boosts_active_idx
  on vendor_boosts (vendor_id, ends_at) where status = 'active';

alter table vendor_boosts enable row level security;

drop policy if exists "vendor reads own boosts" on vendor_boosts;
create policy "vendor reads own boosts"
on vendor_boosts for select using (
  exists (select 1 from vendors v where v.id = vendor_id and v.owner_id = auth.uid())
);

drop policy if exists "admins read boosts" on vendor_boosts;
create policy "admins read boosts"
on vendor_boosts for select using (
  exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
);
-- No policy for customers, so boosts are never visible to customers.

create or replace function vendor_is_boosted(v_id uuid, at_time timestamptz default now())
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from vendor_boosts b
    where b.vendor_id = v_id and b.status = 'active'
      and at_time >= b.starts_at and at_time < b.ends_at
  );
$$;

create or replace function extend_or_start_boost(
  v_id uuid, add_interval interval, p_price bigint, p_method boost_payment_method, p_ref text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare current_end timestamptz; new_id uuid; start_at timestamptz; v_dept department;
begin
  -- Shop-department vendors only. Checked in the database, not in the app.
  select department into v_dept from vendors where id = v_id;
  if v_dept is distinct from 'shop' then
    raise exception 'Only shop-department vendors can buy a boost';
  end if;

  select max(ends_at) into current_end from vendor_boosts
  where vendor_id = v_id and status = 'active';

  start_at := greatest(now(), coalesce(current_end, now()));

  insert into vendor_boosts (vendor_id, starts_at, ends_at, price_cents, payment_method, payment_reference)
  values (v_id, start_at, start_at + add_interval, p_price, p_method, p_ref)
  returning id into new_id;

  return new_id;
end;
$$;
```

Boost payment flow: on earnings, insert a `wallet_entries` row of type `boost_purchase` with a negative amount, then call `extend_or_start_boost`. On Paystack, call it only from the verified webhook, never from the client.

### 1.5 Unified shop stock per zone

`20270106000005_shop_unified_stock.sql`

```sql
-- One row per product, with combined stock from eligible shop vendors in a zone.
-- Eligible: shop department, store active, not orders paused, stocks it, stock above the buffer of 2.
-- Exposes no vendor identity.
create or replace view shop_products_in_zone as
select
  p.id as product_id,
  p.name,
  p.brand,
  p.size_label,
  p.image_path,
  z.id as zone_id,
  count(distinct l.vendor_id) as partner_count,
  sum(l.stock_on_hand) as combined_stock
from catalogue_products p
join vendor_product_listings l on l.product_id = p.id
join vendors v on v.id = l.vendor_id
join zones z on z.id = v.zone_id
where p.department = 'shop'
  and p.is_active
  and v.department = 'shop'
  and v.is_store_active
  and not v.orders_paused
  and l.is_available
  and l.stock_on_hand > 2
group by p.id, p.name, p.brand, p.size_label, p.image_path, z.id
having sum(l.stock_on_hand) > 0;

grant select on shop_products_in_zone to authenticated;
```

Check the column names `brand`, `size_label`, `image_path` against `catalogue_products` before running.

### 1.6 Department rule on listings

`20270106000006_listing_department_rule.sql`

```sql
-- A vendor can only list products in its own department, unless admin has approved an override.
create or replace function enforce_listing_department()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_dept department; p_dept department; p_override boolean;
begin
  select department into v_dept from vendors where id = new.vendor_id;
  select department, department_override into p_dept, p_override
  from catalogue_products where id = new.product_id;

  if p_override is not true and v_dept is distinct from p_dept then
    raise exception 'Vendor department % cannot list a % product', v_dept, p_dept;
  end if;
  return new;
end;
$$;

drop trigger if exists vendor_listing_department on vendor_product_listings;
create trigger vendor_listing_department
before insert or update on vendor_product_listings
for each row execute function enforce_listing_department();
```

---

## 2. What changed from v1

- Departments live on `categories`, and vendors inherit them. The v1 backfill that read `vendor_type` is removed, because that column doesn't exist.
- "Open" uses `is_store_active` and `orders_paused`. The v1 `is_open` column is removed.
- `lat`, `lng`, and `zone_id` are added to `vendors` as additive columns, with a note to reuse an existing location table if one exists.
- `minimum_order_cents` is deprecated. Minimums come from `pricing_settings`, at R100 for food and shop and R150 for liquor. Confirm these match what you want, since the seeds above use the cents values.
- The boost department check now runs inside `extend_or_start_boost`, so a food vendor cannot buy a boost even by calling the function directly.

## 3. Still to confirm

1. The location and zone source. If onboarding stores the shop's location in another table, tell me its name and I'll point the migration at it.
2. The product listing table and stock column names.
3. The category names, so the department mapping in 1.1 can be filled in.
