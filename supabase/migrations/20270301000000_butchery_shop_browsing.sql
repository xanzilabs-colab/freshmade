begin;

create table if not exists public.vendor_category_assignments (
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (vendor_id, category_id)
);

create index if not exists vendor_category_assignments_category_idx
  on public.vendor_category_assignments (category_id, vendor_id);

do $$
begin
  if not exists (select 1 from pg_type where typname = 'department') then
    create type public.department as enum ('food', 'shop', 'gardens_local_market');
  end if;
end;
$$;

alter table public.categories
  add column if not exists parent_id uuid references public.categories(id) on delete set null,
  add column if not exists department public.department,
  add column if not exists updated_at timestamptz not null default now();

-- Preserve the existing Butcheries category row and migrate any Phase 1 duplicate
-- root into it without deleting category or vendor data.
do $$
declare
  canonical_id uuid;
  legacy_id uuid;
begin
  select id into canonical_id
  from public.categories
  where slug = 'butcheries'
  order by id
  limit 1;

  if canonical_id is null then
    select id into canonical_id
    from public.categories
    where slug = 'butchery'
    order by id
    limit 1;
  end if;

  if canonical_id is null then
    raise exception 'Butchery migration stopped: run the preflight SQL and identify the existing Butcheries category first.';
  end if;

  select id into legacy_id
  from public.categories
  where slug = 'butchery' and id <> canonical_id
  order by id
  limit 1;

  update public.categories
  set name = 'Butchery',
      parent_id = null,
      department = 'shop',
      is_active = true,
      updated_at = now()
  where id = canonical_id;

  if legacy_id is not null then
    insert into public.vendor_category_assignments (vendor_id, category_id)
    select assignment.vendor_id, canonical_id
    from public.vendor_category_assignments assignment
    where assignment.category_id = legacy_id
    on conflict do nothing;

    update public.vendors
    set category_id = canonical_id
    where category_id = legacy_id;

    update public.categories
    set parent_id = canonical_id,
        department = 'shop',
        updated_at = now()
    where parent_id = legacy_id;

    delete from public.vendor_category_assignments
    where category_id = legacy_id;

    update public.categories
    set name = 'Legacy Butchery (inactive)',
        parent_id = canonical_id,
        department = 'shop',
        is_active = false,
        updated_at = now()
    where id = legacy_id;
  end if;
end;
$$;

with source_subcategories(slug, name, sort_order) as (
  values
    ('red-meat', 'Red Meat', 10),
    ('poultry', 'Chicken & Poultry', 20),
    ('braai-wors', 'Braai, Wors & Biltong', 30),
    ('offal', 'Offal & Traditional', 40)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
select source.slug, source.name, null, source.sort_order, true, parent.id, 'shop'
from source_subcategories source
cross join public.categories parent
where parent.slug in ('butcheries', 'butchery')
  and parent.parent_id is null
  and parent.is_active
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = 'shop',
    updated_at = now();

insert into public.vendor_category_assignments (vendor_id, category_id)
select vendor.id, vendor.category_id
from public.vendors vendor
join public.categories category on category.id = vendor.category_id
where category.slug in ('butcheries', 'butchery')
on conflict do nothing;

create table if not exists public.shop_catalogue_departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 120),
  slug text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.shop_catalogue_departments
  add column if not exists slug text;

create table if not exists public.shop_catalogue_categories (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.shop_catalogue_departments(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (department_id, name)
);

alter table public.shop_catalogue_categories
  add column if not exists slug text;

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

alter table public.shop_catalogue_subcategories
  add column if not exists slug text;

create table if not exists public.shop_catalogue_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  brand text check (brand is null or char_length(btrim(brand)) between 1 and 100),
  size_label text check (size_label is null or char_length(btrim(size_label)) between 1 and 80),
  barcode text,
  price_cents integer not null check (price_cents > 0),
  image_path text,
  category text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.shop_catalogue_products
  add column if not exists description text,
  add column if not exists external_id text,
  add column if not exists source_url text,
  add column if not exists department_id uuid
    references public.shop_catalogue_departments(id) on delete set null,
  add column if not exists category_id uuid
    references public.shop_catalogue_categories(id) on delete set null,
  add column if not exists subcategory_id uuid
    references public.shop_catalogue_subcategories(id) on delete set null,
  add column if not exists attributes jsonb not null default '{}'::jsonb;

update public.shop_catalogue_departments
set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
  || '-' || substr(id::text, 1, 8)
where slug is null or btrim(slug) = '';

with missing_slugs as (
  select id, trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')) as generated_slug
  from public.shop_catalogue_categories
  where slug is null or btrim(slug) = ''
)
update public.shop_catalogue_categories category
set slug = missing_slugs.generated_slug || '-' || substr(category.id::text, 1, 8)
from missing_slugs
where category.id = missing_slugs.id;

update public.shop_catalogue_subcategories
set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
  || '-' || substr(id::text, 1, 8)
where slug is null or btrim(slug) = '';

alter table public.shop_catalogue_departments alter column slug set not null;
alter table public.shop_catalogue_categories alter column slug set not null;
alter table public.shop_catalogue_subcategories alter column slug set not null;

create unique index if not exists shop_catalogue_departments_slug_uniq
  on public.shop_catalogue_departments (slug);
create unique index if not exists shop_catalogue_categories_slug_uniq
  on public.shop_catalogue_categories (department_id, slug);
create unique index if not exists shop_catalogue_subcategories_slug_uniq
  on public.shop_catalogue_subcategories (category_id, slug);

alter table public.shop_catalogue_products
  add column if not exists attributes jsonb not null default '{}'::jsonb,
  add column if not exists subcategory_id uuid
    references public.shop_catalogue_subcategories(id) on delete set null;

alter table public.products
  add column if not exists department_id uuid
    references public.shop_catalogue_departments(id) on delete set null,
  add column if not exists category_id uuid
    references public.shop_catalogue_categories(id) on delete set null,
  add column if not exists subcategory_id uuid
    references public.shop_catalogue_subcategories(id) on delete set null,
  add column if not exists attributes jsonb not null default '{}'::jsonb;

update public.shop_catalogue_products set attributes = '{}'::jsonb where attributes is null;
update public.products set attributes = '{}'::jsonb where attributes is null;
alter table public.shop_catalogue_products alter column attributes set default '{}'::jsonb;
alter table public.shop_catalogue_products alter column attributes set not null;
alter table public.products alter column attributes set default '{}'::jsonb;
alter table public.products alter column attributes set not null;

create index if not exists shop_catalogue_products_attributes_idx
  on public.shop_catalogue_products using gin (attributes);
create index if not exists products_attributes_idx
  on public.products using gin (attributes);
create index if not exists products_butchery_taxonomy_idx
  on public.products (department_id, category_id, subcategory_id, is_available, deleted_at);

insert into public.shop_catalogue_departments (name, slug, sort_order, is_active)
values ('Butchery', 'butchery', 25, true)
on conflict (name) do update
set slug = excluded.slug, sort_order = excluded.sort_order, is_active = true, updated_at = now();

with source_categories(name, slug, sort_order) as (
  values
    ('Braai Packs', 'braai-packs', 10),
    ('Beef', 'beef', 20),
    ('Chicken', 'chicken', 30),
    ('Pork', 'pork', 40),
    ('Lamb & Mutton', 'lamb-mutton', 50),
    ('Boerewors & Sausages', 'boerewors-sausages', 60),
    ('Mince & Patties', 'mince-patties', 70),
    ('Offal', 'offal', 80),
    ('Biltong & Droewors', 'biltong-droewors', 90)
)
insert into public.shop_catalogue_categories (department_id, name, slug, sort_order, is_active)
select department.id, source.name, source.slug, source.sort_order, true
from source_categories source
cross join public.shop_catalogue_departments department
where department.slug = 'butchery'
on conflict (department_id, name) do update
set slug = excluded.slug, sort_order = excluded.sort_order, is_active = true, updated_at = now();

with source_subcategories(category_name, name, slug, sort_order) as (
  values
    ('Beef', 'Steak', 'steak', 10),
    ('Beef', 'Stew Cuts', 'stew-cuts', 20),
    ('Beef', 'Ribs & Short Rib', 'ribs-short-rib', 30),
    ('Beef', 'Roasts', 'roasts', 40),
    ('Chicken', 'Whole', 'whole', 10),
    ('Chicken', 'Portions', 'portions', 20),
    ('Chicken', 'Wings', 'wings', 30),
    ('Chicken', 'Gizzards & Feet', 'gizzards-feet', 40),
    ('Pork', 'Chops', 'chops', 10),
    ('Pork', 'Ribs', 'ribs', 20),
    ('Pork', 'Belly', 'belly', 30),
    ('Lamb & Mutton', 'Chops', 'chops', 10),
    ('Lamb & Mutton', 'Stew Cuts', 'stew-cuts', 20),
    ('Lamb & Mutton', 'Leg & Shoulder', 'leg-shoulder', 30),
    ('Boerewors & Sausages', 'Boerewors', 'boerewors', 10),
    ('Boerewors & Sausages', 'Sausages & Russians', 'sausages-russians', 20),
    ('Mince & Patties', 'Mince', 'mince', 10),
    ('Mince & Patties', 'Patties', 'patties', 20),
    ('Offal', 'Mogodu', 'mogodu', 10),
    ('Offal', 'Liver', 'liver', 20),
    ('Offal', 'Maotwana & Heads', 'maotwana-heads', 30),
    ('Biltong & Droewors', 'Biltong', 'biltong', 10),
    ('Biltong & Droewors', 'Droewors', 'droewors', 20)
)
insert into public.shop_catalogue_subcategories (category_id, name, slug, sort_order, is_active)
select category.id, source.name, source.slug, source.sort_order, true
from source_subcategories source
join public.shop_catalogue_categories category on category.name = source.category_name
join public.shop_catalogue_departments department on department.id = category.department_id
where department.slug = 'butchery'
on conflict (category_id, name) do update
set slug = excluded.slug, sort_order = excluded.sort_order, is_active = true, updated_at = now();

alter table public.shop_catalogue_departments enable row level security;
alter table public.shop_catalogue_categories enable row level security;
alter table public.shop_catalogue_subcategories enable row level security;
alter table public.shop_catalogue_products enable row level security;
alter table public.vendor_category_assignments enable row level security;
drop policy if exists shop_catalogue_departments_read on public.shop_catalogue_departments;
create policy shop_catalogue_departments_read
  on public.shop_catalogue_departments for select to anon, authenticated using (is_active);
drop policy if exists shop_catalogue_categories_read on public.shop_catalogue_categories;
create policy shop_catalogue_categories_read
  on public.shop_catalogue_categories for select to anon, authenticated using (is_active);
drop policy if exists shop_catalogue_subcategories_public_read on public.shop_catalogue_subcategories;
create policy shop_catalogue_subcategories_public_read
  on public.shop_catalogue_subcategories for select to anon, authenticated using (is_active);
drop policy if exists shop_catalogue_products_read on public.shop_catalogue_products;
create policy shop_catalogue_products_read
  on public.shop_catalogue_products for select to authenticated using (is_active);
drop policy if exists vendor_category_assignments_read on public.vendor_category_assignments;
create policy vendor_category_assignments_read
  on public.vendor_category_assignments for select to authenticated using (true);

grant select on public.shop_catalogue_departments, public.shop_catalogue_categories,
  public.shop_catalogue_subcategories to anon, authenticated;
grant select on public.shop_catalogue_products to authenticated;
grant select on public.vendor_category_assignments to authenticated;
grant all on public.shop_catalogue_departments, public.shop_catalogue_categories,
  public.shop_catalogue_subcategories, public.shop_catalogue_products,
  public.vendor_category_assignments to service_role;

commit;
