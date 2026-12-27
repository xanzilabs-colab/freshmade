begin;

insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
values ('electronics-accessories', 'Electronics & Accessories', null, 90, true, null, 'shop')
on conflict (slug) do update
set name = excluded.name,
    is_active = true,
    parent_id = null,
    department = 'shop',
    updated_at = now();

with group_rows(slug, name, sort_order) as (
  values
    ('charging-power', 'Charging & Power', 10),
    ('audio-speakers', 'Audio & Speakers', 20),
    ('phone-protection-mounts', 'Phone Protection & Mounts', 30),
    ('storage-gaming-pc', 'Storage, Gaming & PC', 40),
    ('small-appliances-lighting', 'Small Appliances & Lighting', 50)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
select group_row.slug, group_row.name, null, group_row.sort_order, true, parent.id, 'shop'
from group_rows group_row
join public.categories parent on parent.slug = 'electronics-accessories' and parent.parent_id is null
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = 'shop',
    updated_at = now();

insert into public.shop_catalogue_departments (name, slug, sort_order, is_active)
values ('Electronics & Accessories', 'electronics-accessories', 160, true)
on conflict (name) do update
set slug = excluded.slug,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with group_rows(name, slug, sort_order) as (
  values
    ('Charging & Power', 'charging-power', 10),
    ('Audio & Speakers', 'audio-speakers', 20),
    ('Phone Protection & Mounts', 'phone-protection-mounts', 30),
    ('Storage, Gaming & PC', 'storage-gaming-pc', 40),
    ('Small Appliances & Lighting', 'small-appliances-lighting', 50)
)
insert into public.shop_catalogue_categories (department_id, name, slug, sort_order, is_active)
select department.id, group_row.name, group_row.slug, group_row.sort_order, true
from public.shop_catalogue_departments department
cross join group_rows group_row
where department.name = 'Electronics & Accessories'
on conflict (department_id, name) do update
set slug = excluded.slug,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with type_rows(group_name, name, slug, sort_order) as (
  values
    ('Charging & Power', 'Wall Adapter', 'wall-adapter', 10),
    ('Charging & Power', 'USB-C Cable', 'usb-c-cable', 20),
    ('Charging & Power', 'Lightning Cable', 'lightning-cable', 30),
    ('Charging & Power', 'Micro-USB Cable', 'micro-usb-cable', 40),
    ('Charging & Power', 'Power Bank', 'power-bank', 50),
    ('Charging & Power', 'Car Charger', 'car-charger', 60),
    ('Charging & Power', 'Extension Cord', 'extension-cord', 70),
    ('Charging & Power', 'Multi-Plug', 'multi-plug', 80),
    ('Audio & Speakers', 'Bluetooth Speaker', 'bluetooth-speaker', 10),
    ('Audio & Speakers', 'Wired Earphones', 'wired-earphones', 20),
    ('Audio & Speakers', 'Wireless Earbuds', 'wireless-earbuds', 30),
    ('Audio & Speakers', 'Over-Ear Headphones', 'over-ear-headphones', 40),
    ('Audio & Speakers', 'AUX Cable', 'aux-cable', 50),
    ('Phone Protection & Mounts', 'Phone Case', 'phone-case', 10),
    ('Phone Protection & Mounts', 'Screen Protector', 'screen-protector', 20),
    ('Phone Protection & Mounts', 'Ring Light', 'ring-light', 30),
    ('Phone Protection & Mounts', 'Tripod', 'tripod', 40),
    ('Phone Protection & Mounts', 'Car Phone Holder', 'car-phone-holder', 50),
    ('Storage, Gaming & PC', 'Memory Card (SD)', 'memory-card-sd', 10),
    ('Storage, Gaming & PC', 'Flash Drive', 'flash-drive', 20),
    ('Storage, Gaming & PC', 'OTG Adapter', 'otg-adapter', 30),
    ('Storage, Gaming & PC', 'Gaming Controller', 'gaming-controller', 40),
    ('Storage, Gaming & PC', 'Computer Mouse', 'computer-mouse', 50),
    ('Storage, Gaming & PC', 'Keyboard', 'keyboard', 60),
    ('Small Appliances & Lighting', 'Rechargeable LED Bulb', 'rechargeable-led-bulb', 10),
    ('Small Appliances & Lighting', 'Emergency Lantern', 'emergency-lantern', 20),
    ('Small Appliances & Lighting', 'Hair Clipper / Trimmer', 'hair-clipper-trimmer', 30),
    ('Small Appliances & Lighting', 'Electric Kettle', 'electric-kettle', 40),
    ('Small Appliances & Lighting', 'Iron', 'iron', 50)
)
insert into public.shop_catalogue_subcategories (category_id, name, slug, sort_order, is_active)
select category.id, type_row.name, type_row.slug, type_row.sort_order, true
from public.shop_catalogue_categories category
join public.shop_catalogue_departments department on department.id = category.department_id
join type_rows type_row on type_row.group_name = category.name
where department.name = 'Electronics & Accessories'
on conflict (category_id, slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

alter table public.products add column if not exists barcode text;
create index if not exists products_electronics_barcode_idx
  on public.products (barcode) where barcode is not null;

create table if not exists public.barcode_cache (
  barcode text primary key check (barcode ~ '^[0-9]{8,14}$'),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  brand text,
  description text,
  image_url text,
  source text not null check (source in ('upcitemdb', 'open-products-facts')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.barcode_cache enable row level security;
revoke all on public.barcode_cache from public, anon, authenticated;
grant all on public.barcode_cache to service_role;

drop trigger if exists barcode_cache_updated on public.barcode_cache;
create trigger barcode_cache_updated
  before update on public.barcode_cache
  for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';
commit;
