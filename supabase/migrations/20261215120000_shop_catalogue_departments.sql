create table public.shop_catalogue_departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 120),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.shop_catalogue_categories (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.shop_catalogue_departments(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (department_id, name)
);

alter table public.shop_catalogue_products
  add column if not exists description text,
  add column if not exists external_id text,
  add column if not exists source_url text,
  add column if not exists department_id uuid references public.shop_catalogue_departments(id) on delete set null,
  add column if not exists category_id uuid references public.shop_catalogue_categories(id) on delete set null;

create unique index if not exists shop_catalogue_products_external_id_idx
  on public.shop_catalogue_products (external_id) where external_id is not null;
create index if not exists shop_catalogue_products_department_idx
  on public.shop_catalogue_products (department_id, category_id, is_active, name);
create index if not exists shop_catalogue_categories_department_idx
  on public.shop_catalogue_categories (department_id, sort_order, name);

create trigger shop_catalogue_departments_updated
  before update on public.shop_catalogue_departments
  for each row execute function public.set_updated_at();
create trigger shop_catalogue_categories_updated
  before update on public.shop_catalogue_categories
  for each row execute function public.set_updated_at();

insert into public.shop_catalogue_departments (name, sort_order)
values
  ('Bakery', 10),
  ('Beverages, Juices & Cordials', 20),
  ('Fresh Produce', 30),
  ('Meat & Seafood', 40),
  ('Dairy & Eggs', 50),
  ('Frozen Foods', 60),
  ('Pantry & Dry Goods', 70),
  ('Household & Cleaning', 80),
  ('Personal Care', 90),
  ('Snacks & Sweets', 100),
  ('Liquor, Beer & Wine', 110),
  ('Hubbly', 120),
  ('Live Poultry', 130),
  ('Baby', 140),
  ('Pets', 150),
  ('Other', 999)
on conflict (name) do nothing;

insert into public.shop_catalogue_categories (department_id, name, sort_order)
select d.id, category.name, category.sort_order
from public.shop_catalogue_departments d
join (
  values
    ('Bakery', 'Baked & Ready-Made Confectionery', 10),
    ('Bakery', 'Bread, Rolls, Wraps & Bagels', 20),
    ('Bakery', 'Cakes, Cupcakes & Tarts', 30),
    ('Bakery', 'Croissants, Scones & Muffins', 40),
    ('Bakery', 'Pies', 50),
    ('Beverages, Juices & Cordials', 'Cordials, Concentrates & Squashes', 10),
    ('Beverages, Juices & Cordials', 'Dairy Blends', 20),
    ('Beverages, Juices & Cordials', 'Energy & Sports Drinks', 30),
    ('Beverages, Juices & Cordials', 'Flavoured Milk', 40),
    ('Beverages, Juices & Cordials', 'Fresh Juice', 50),
    ('Beverages, Juices & Cordials', 'Health Drinks', 60),
    ('Beverages, Juices & Cordials', 'Juices', 70),
    ('Beverages, Juices & Cordials', 'Soda Mixers', 80),
    ('Beverages, Juices & Cordials', 'Soft Drinks', 90),
    ('Beverages, Juices & Cordials', 'Waters', 100),
    ('Liquor, Beer & Wine', 'Beer', 10),
    ('Liquor, Beer & Wine', 'Ciders & Coolers', 20),
    ('Liquor, Beer & Wine', 'Liqueur & Shooters', 30),
    ('Liquor, Beer & Wine', 'Liquor Gifts', 40),
    ('Liquor, Beer & Wine', 'Low Alcohol & Alcohol Free', 50),
    ('Liquor, Beer & Wine', 'Smokers Accessories', 60),
    ('Liquor, Beer & Wine', 'Spirits', 70),
    ('Liquor, Beer & Wine', 'Wines', 80),
    ('Hubbly', 'Flavours', 10),
    ('Hubbly', 'Coals', 20),
    ('Hubbly', 'Foils', 30),
    ('Hubbly', 'Hubbly Pipes', 40),
    ('Hubbly', 'Heads', 50),
    ('Live Poultry', 'White Chickens', 10),
    ('Live Poultry', 'Brown Chickens', 20),
    ('Live Poultry', 'Egg Trays', 30)
) as category(department_name, name, sort_order)
  on category.department_name = d.name
on conflict (department_id, name) do nothing;

alter table public.shop_catalogue_departments enable row level security;
alter table public.shop_catalogue_categories enable row level security;

create policy shop_catalogue_departments_read
  on public.shop_catalogue_departments for select to authenticated
  using (is_active);
create policy shop_catalogue_categories_read
  on public.shop_catalogue_categories for select to authenticated
  using (is_active);

grant select on public.shop_catalogue_departments to authenticated;
grant select on public.shop_catalogue_categories to authenticated;
