const fs = require("node:fs");
const path = require("node:path");

const sourcePath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(process.cwd(), "grocery_catalogue (2).json");
const outputPath = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.resolve(process.cwd(), "supabase/migrations/20270121000003_catalogue_hierarchy_rebuild.sql");

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function slugify(value) {
  return String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

const hierarchy = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
if (!Array.isArray(hierarchy)) throw new Error("The catalogue JSON must contain an array.");

const departmentRows = [];
const categoryRows = [];
const subcategoryRows = [];
const departmentNames = new Set();
const seenDepartments = new Set();
const seenCategories = new Set();
const seenSubcategories = new Set();

hierarchy.forEach((department, departmentIndex) => {
  const departmentName = String(department.department ?? "").trim();
  if (!departmentName || seenDepartments.has(departmentName)) throw new Error(`Invalid or duplicate department: ${departmentName}`);
  seenDepartments.add(departmentName);
  departmentNames.add(departmentName);
  departmentRows.push({ name: departmentName, slug: slugify(departmentName), sortOrder: (departmentIndex + 1) * 10 });
  (department.categories ?? []).forEach((category, categoryIndex) => {
    const categoryName = String(category.category ?? "").trim();
    if (!categoryName) throw new Error(`Missing category name in ${departmentName}`);
    const categoryKey = `${departmentName}\u0000${categoryName}`;
    if (seenCategories.has(categoryKey)) throw new Error(`Duplicate category: ${departmentName} > ${categoryName}`);
    seenCategories.add(categoryKey);
    categoryRows.push({
      departmentName,
      name: categoryName,
      slug: slugify(categoryName),
      sortOrder: (categoryIndex + 1) * 10,
    });
    (category.subcategories ?? []).forEach((subcategory, subcategoryIndex) => {
      const subcategoryName = String(subcategory.name ?? "").trim();
      if (!subcategoryName) throw new Error(`Missing subcategory in ${departmentName} > ${categoryName}`);
      const subcategoryKey = `${departmentName}\u0000${categoryName}\u0000${subcategoryName}`;
      if (seenSubcategories.has(subcategoryKey)) throw new Error(`Duplicate subcategory: ${subcategoryKey}`);
      seenSubcategories.add(subcategoryKey);
      subcategoryRows.push({
        departmentName,
        categoryName,
        name: subcategoryName,
        slug: slugify(subcategoryName),
        sortOrder: (subcategoryIndex + 1) * 10,
      });
    });
  });
});

const departmentValues = departmentRows.map((row) => `(${sqlString(row.name)}, ${sqlString(row.slug)}, ${row.sortOrder}, true)`).join(",\n  ");
const categoryValues = categoryRows.map((row) => `(${sqlString(row.departmentName)}, ${sqlString(row.name)}, ${sqlString(row.slug)}, ${row.sortOrder})`).join(",\n  ");
const subcategoryValues = subcategoryRows.map((row) => `(${sqlString(row.departmentName)}, ${sqlString(row.categoryName)}, ${sqlString(row.name)}, ${sqlString(row.slug)}, ${row.sortOrder})`).join(",\n  ");
const sourceDepartmentNames = [...departmentNames].map(sqlString).join(", ");
const sourceCategoryNames = categoryRows
  .map((row) => `(${sqlString(row.departmentName)}, ${sqlString(row.name)})`)
  .join(",\n  ");

const exactMappings = [];
for (const department of hierarchy) {
  for (const category of department.categories ?? []) {
    const subs = category.subcategories ?? [];
    const subcategoryName = subs.length === 1 ? subs[0].name : (subs.some((sub) => sub.name === category.category) ? category.category : null);
    exactMappings.push({
      departmentName: department.department,
      categoryName: category.category,
      subcategoryName,
    });
  }
}
const mappingValues = exactMappings.map((row) => (
  `(${sqlString(row.departmentName)}, ${sqlString(row.categoryName)}, ${row.subcategoryName ? sqlString(row.subcategoryName) : "null"})`
)).join(",\n  ");

const sql = `-- Generated from grocery_catalogue.json
-- One transaction; review before running in staging or production.
begin;

alter table public.shop_catalogue_departments
  add column if not exists slug text;
alter table public.shop_catalogue_categories
  add column if not exists slug text;

update public.shop_catalogue_departments
set slug = lower(regexp_replace(trim(name), '[^a-zA-Z0-9]+', '-', 'g')),
    updated_at = now()
where slug is null or btrim(slug) = '';

update public.shop_catalogue_categories
set slug = lower(regexp_replace(trim(name), '[^a-zA-Z0-9]+', '-', 'g')),
    updated_at = now()
where slug is null or btrim(slug) = '';

insert into public.shop_catalogue_departments (name, slug, sort_order, is_active)
values
  ${departmentValues}
on conflict (name) do update
set slug = excluded.slug,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

update public.shop_catalogue_departments
set is_active = false
where name not in (${sourceDepartmentNames});

update public.shop_catalogue_categories
set is_active = false;

with source_categories(department_name, name, slug, sort_order) as (
  values
  ${categoryValues}
)
insert into public.shop_catalogue_categories (department_id, name, slug, sort_order, is_active)
select department.id, source_categories.name, source_categories.slug, source_categories.sort_order, true
from source_categories
join public.shop_catalogue_departments department on department.name = source_categories.department_name
on conflict (department_id, name) do update
set slug = excluded.slug,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with source_department_names(name) as (
  values
  ${departmentRows.map((row) => `(${sqlString(row.name)})`).join(",\n  ")}
),
department_slug_conflicts as (
  select id,
         slug,
         row_number() over (
           partition by slug
           order by
             case when exists (select 1 from source_department_names s where s.name = shop_catalogue_departments.name) then 0 else 1 end,
             name,
             id
         ) duplicate_rank
  from public.shop_catalogue_departments
  where slug is not null
)
update public.shop_catalogue_departments department
set slug = department.slug || '-legacy-' || substr(department.id::text, 1, 8),
    updated_at = now()
from department_slug_conflicts conflict
where department.id = conflict.id
  and conflict.duplicate_rank > 1;

create unique index if not exists shop_catalogue_departments_slug_uniq
  on public.shop_catalogue_departments(slug);

with source_category_names(department_name, name) as (
  values
  ${sourceCategoryNames}
),
category_slug_conflicts as (
  select category.id,
         category.slug,
         row_number() over (
           partition by category.department_id, category.slug
           order by
             case
               when exists (
                 select 1
                 from source_category_names source
                 join public.shop_catalogue_departments department on department.name = source.department_name
                 where department.id = category.department_id
                   and source.name = category.name
               ) then 0
               else 1
             end,
             category.name,
             category.id
         ) duplicate_rank
  from public.shop_catalogue_categories category
  where category.slug is not null
)
update public.shop_catalogue_categories category
set slug = category.slug || '-legacy-' || substr(category.id::text, 1, 8),
    updated_at = now()
from category_slug_conflicts conflict
where category.id = conflict.id
  and conflict.duplicate_rank > 1;

create unique index if not exists shop_catalogue_categories_slug_uniq
  on public.shop_catalogue_categories(department_id, slug);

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

drop trigger if exists shop_catalogue_subcategories_updated on public.shop_catalogue_subcategories;
create trigger shop_catalogue_subcategories_updated
before update on public.shop_catalogue_subcategories
for each row execute function public.set_updated_at();

with source_subcategories(department_name, category_name, name, slug, sort_order) as (
  values
  ${subcategoryValues}
)
insert into public.shop_catalogue_subcategories(category_id, name, slug, sort_order, is_active)
select category.id, source_subcategories.name, source_subcategories.slug, source_subcategories.sort_order, true
from source_subcategories
join public.shop_catalogue_departments department on department.name = source_subcategories.department_name
join public.shop_catalogue_categories category
  on category.department_id = department.id
 and category.name = source_subcategories.category_name
on conflict (category_id, name) do update
set slug = excluded.slug,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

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

create table if not exists public.catalogue_legacy_category_map (
  legacy_category_id uuid not null,
  legacy_category_slug text,
  legacy_category_name text,
  department_id uuid references public.shop_catalogue_departments(id) on delete cascade,
  category_id uuid references public.shop_catalogue_categories(id) on delete cascade,
  subcategory_id uuid references public.shop_catalogue_subcategories(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (legacy_category_id)
);

create table if not exists public.shop_catalogue_category_review (
  id uuid primary key default gen_random_uuid(),
  product_kind text not null check (product_kind in ('catalogue', 'vendor')),
  product_id uuid not null,
  catalogue_product_id uuid references public.shop_catalogue_products(id) on delete cascade,
  current_department_id uuid references public.shop_catalogue_departments(id) on delete set null,
  current_category_id uuid references public.shop_catalogue_categories(id) on delete set null,
  proposed_subcategory_id uuid references public.shop_catalogue_subcategories(id) on delete set null,
  confidence numeric(3,2) check (confidence is null or confidence between 0 and 1),
  reason text,
  status text not null default 'needs_review' check (status in ('needs_review','approved','rejected','applied')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_kind, product_id)
);
create index if not exists shop_catalogue_category_review_status_idx
  on public.shop_catalogue_category_review(status, created_at);

drop trigger if exists shop_catalogue_category_review_updated on public.shop_catalogue_category_review;
create trigger shop_catalogue_category_review_updated
before update on public.shop_catalogue_category_review
for each row execute function public.set_updated_at();

with exact_categories(department_name, category_name, subcategory_name) as (
  values
  ${mappingValues}
)
insert into public.catalogue_legacy_category_map(
  legacy_category_id,
  legacy_category_slug,
  legacy_category_name,
  department_id,
  category_id,
  subcategory_id
)
select legacy.id,
       legacy.slug,
       legacy.name,
       department.id,
       category.id,
       subcategory.id
from exact_categories exact
join public.shop_catalogue_departments department on department.name = exact.department_name
join public.shop_catalogue_categories category
  on category.department_id = department.id
 and category.name = exact.category_name
left join public.shop_catalogue_subcategories subcategory
  on subcategory.category_id = category.id
 and subcategory.name = exact.subcategory_name
join public.shop_catalogue_categories legacy
  on lower(regexp_replace(legacy.name, '[^a-zA-Z0-9]+', '-', 'g')) =
     lower(regexp_replace(exact.category_name, '[^a-zA-Z0-9]+', '-', 'g'))
on conflict (legacy_category_id) do update
set legacy_category_slug = excluded.legacy_category_slug,
    legacy_category_name = excluded.legacy_category_name,
    department_id = excluded.department_id,
    category_id = excluded.category_id,
    subcategory_id = excluded.subcategory_id;

-- Legacy public.categories mapping
with exact_categories(department_name, category_name, subcategory_name) as (
  values
  ${mappingValues}
)
insert into public.catalogue_legacy_category_map(
  legacy_category_id,
  legacy_category_slug,
  legacy_category_name,
  department_id,
  category_id,
  subcategory_id
)
select legacy.id,
       legacy.slug,
       legacy.name,
       department.id,
       category.id,
       subcategory.id
from exact_categories exact
join public.shop_catalogue_departments department on department.name = exact.department_name
join public.shop_catalogue_categories category
  on category.department_id = department.id
 and category.name = exact.category_name
left join public.shop_catalogue_subcategories subcategory
  on subcategory.category_id = category.id
 and subcategory.name = exact.subcategory_name
join public.categories legacy
  on lower(regexp_replace(legacy.name, '[^a-zA-Z0-9]+', '-', 'g')) =
     lower(regexp_replace(exact.category_name, '[^a-zA-Z0-9]+', '-', 'g'))
on conflict (legacy_category_id) do update
set legacy_category_slug = excluded.legacy_category_slug,
    legacy_category_name = excluded.legacy_category_name,
    department_id = excluded.department_id,
    category_id = excluded.category_id,
    subcategory_id = excluded.subcategory_id;

-- Re-home exact catalogue category matches. Broad/no exact categories remain nullable for AI review.
update public.shop_catalogue_products product
set department_id = mapping.department_id,
    category_id = mapping.category_id,
    subcategory_id = mapping.subcategory_id
from public.catalogue_legacy_category_map mapping
where mapping.legacy_category_id = product.category_id;

-- Catalogue products assigned directly to a category with one subcategory can be assigned safely.
update public.shop_catalogue_products product
set subcategory_id = only_subcategory.id
from (
  select category_id, min(id) id, count(*) subcategory_count
  from public.shop_catalogue_subcategories
  group by category_id
  having count(*) = 1
) only_category
join public.shop_catalogue_subcategories only_subcategory
  on only_subcategory.category_id = only_category.category_id
where product.category_id = only_category.category_id
  and product.subcategory_id is null;

-- Link vendor menu products to their catalogue product hierarchy.
update public.products vendor_product
set subcategory_id = catalogue_product.subcategory_id
from public.shop_catalogue_products catalogue_product
where vendor_product.catalogue_product_id = catalogue_product.id
  and vendor_product.subcategory_id is null;

create or replace function public.sync_vendor_product_catalogue_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  if new.catalogue_product_id is not null then
    select subcategory_id into new.subcategory_id
    from public.shop_catalogue_products
    where id = new.catalogue_product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists products_sync_catalogue_hierarchy on public.products;
create trigger products_sync_catalogue_hierarchy
before insert or update of catalogue_product_id on public.products
for each row execute function public.sync_vendor_product_catalogue_hierarchy();

alter table public.shop_catalogue_subcategories enable row level security;
alter table public.shop_catalogue_category_review enable row level security;

drop policy if exists shop_catalogue_subcategories_public_read on public.shop_catalogue_subcategories;
create policy shop_catalogue_subcategories_public_read
on public.shop_catalogue_subcategories
for select
to anon, authenticated
using (is_active);

drop policy if exists shop_catalogue_subcategories_admin_write on public.shop_catalogue_subcategories;
create policy shop_catalogue_subcategories_admin_write
on public.shop_catalogue_subcategories
for all
to authenticated
using (public.auth_role() = 'admin')
with check (public.auth_role() = 'admin');

drop policy if exists shop_catalogue_category_review_admin on public.shop_catalogue_category_review;
create policy shop_catalogue_category_review_admin
on public.shop_catalogue_category_review
for all
to authenticated
using (public.auth_role() = 'admin')
with check (public.auth_role() = 'admin');

grant select on public.shop_catalogue_subcategories to anon, authenticated;
grant select on public.shop_catalogue_category_review to authenticated;
grant all on public.shop_catalogue_subcategories to service_role;
grant all on public.shop_catalogue_category_review to service_role;

-- NOT NULL / DESTRUCTIVE VERIFICATION STEP - DO NOT RUN UNTIL EVERY PRODUCT IS ASSIGNED
-- alter table public.shop_catalogue_products alter column subcategory_id set not null;
-- alter table public.products alter column subcategory_id set not null;
-- alter table public.shop_catalogue_products drop column department_id;
-- alter table public.shop_catalogue_products drop column category_id;
-- drop table public.catalogue_legacy_category_map;

commit;
`;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeSync(fs.openSync(outputPath, "w"), sql, 0, "utf8");
console.log(JSON.stringify({
  departments: departmentRows.length,
  categories: categoryRows.length,
  subcategories: subcategoryRows.length,
  output: outputPath,
}, null, 2));
