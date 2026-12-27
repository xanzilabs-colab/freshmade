-- Read-only preflight for the Butchery signup and Shop migration.
-- Run this in the Supabase SQL editor before applying the migration.
select
  table_name,
  column_name,
  data_type,
  is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'categories',
    'vendors',
    'vendor_category_assignments',
    'products',
    'shop_catalogue_departments',
    'shop_catalogue_categories',
    'shop_catalogue_subcategories',
    'shop_catalogue_products'
  )
order by table_name, ordinal_position;

select
  id,
  slug,
  name,
  parent_id,
  department,
  is_active
from public.categories
where slug in ('butcheries', 'butchery', 'red-meat', 'poultry', 'braai-wors', 'offal')
order by slug, id;

do $$
declare
  vendor_row record;
begin
  if to_regclass('public.vendors') is null or to_regclass('public.categories') is null then
    raise notice 'Vendor/category rows unavailable: run the base schema migrations first.';
    return;
  end if;

  if to_regclass('public.vendor_category_assignments') is null then
    raise notice 'vendor_category_assignments is absent; reporting Butchery root vendors only.';
    for vendor_row in execute $query$
      select vendor.id as vendor_id, vendor.business_name, vendor.category_id,
        category.slug as category_slug, null::uuid as assigned_category_id,
        null::text as assigned_category_slug
      from public.vendors vendor
      join public.categories category on category.id = vendor.category_id
      where category.slug in ('butcheries', 'butchery')
      order by vendor.business_name
    $query$
    loop
      raise notice 'Vendor: %', row_to_json(vendor_row);
    end loop;
    return;
  end if;

  for vendor_row in execute $query$
    select vendor.id as vendor_id, vendor.business_name, vendor.category_id,
      category.slug as category_slug, assignment.category_id as assigned_category_id,
      assigned.slug as assigned_category_slug
    from public.vendors vendor
    left join public.categories category on category.id = vendor.category_id
    left join public.vendor_category_assignments assignment on assignment.vendor_id = vendor.id
    left join public.categories assigned on assigned.id = assignment.category_id
    where category.slug in ('butcheries', 'butchery')
       or assigned.slug in ('butcheries', 'butchery', 'red-meat', 'poultry', 'braai-wors', 'offal')
    order by vendor.business_name, assigned.slug
  $query$
  loop
    raise notice 'Vendor: %', row_to_json(vendor_row);
  end loop;
end;
$$;
