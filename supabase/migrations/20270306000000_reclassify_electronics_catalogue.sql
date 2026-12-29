begin;

with type_rows(group_name, name, slug, sort_order) as (
  values
    ('Charging & Power', 'Multi-Connector USB Cable', 'multi-connector-usb-cable', 90),
    ('Audio & Speakers', 'AUX Adapter', 'aux-adapter', 60)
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
    is_active = true;

create temporary table electronics_product_classification (
  product_name text primary key,
  category_name text not null,
  subcategory_name text not null
) on commit drop;

insert into electronics_product_classification (product_name, category_name, subcategory_name)
values
  ('Xceed Black Type-C To Type-C Cable 1.2m', 'Charging & Power', 'USB-C Cable'),
  ('Xceed Black USB Type-C to Lightning Cable 1.2m', 'Charging & Power', 'Lightning Cable'),
  ('Xceed Talk Black AUX Cable 1m', 'Audio & Speakers', 'AUX Cable'),
  ('Xceed Talk Power Bank 5000mAh', 'Charging & Power', 'Power Bank'),
  ('Xceed Talk White Quick Charge 3.0 Single Port USB Charger', 'Charging & Power', 'Wall Adapter'),
  ('Xceed White Travel Charger PD20W + QC3.0', 'Charging & Power', 'Wall Adapter'),
  ('Xceed Black Dual USB Car Charger', 'Charging & Power', 'Car Charger'),
  ('Xceed Talk Black 3-in-1 USB Data Cable 1.2m', 'Charging & Power', 'Multi-Connector USB Cable'),
  ('Xceed Talk Black Micro USB Data Cable 1.2m', 'Charging & Power', 'Micro-USB Cable'),
  ('Xceed Talk Black USB 2.0 To Type-C Data Cable 1.2m', 'Charging & Power', 'USB-C Cable'),
  ('Xceed Type C To AUX Adaptor 13cm', 'Audio & Speakers', 'AUX Adapter');

do $$
begin
  if exists (
    select 1
    from electronics_product_classification mapping
    left join public.shop_catalogue_departments department
      on department.name = 'Electronics & Accessories'
    left join public.shop_catalogue_categories category
      on category.department_id = department.id
     and category.name = mapping.category_name
    left join public.shop_catalogue_subcategories subcategory
      on subcategory.category_id = category.id
     and subcategory.name = mapping.subcategory_name
     and subcategory.is_active
    where department.id is null or category.id is null or subcategory.id is null
  ) then
    raise exception 'Electronics catalogue hierarchy is missing a target category.';
  end if;
end;
$$;

update public.shop_catalogue_products product
set department_id = department.id,
    category_id = category.id,
    subcategory_id = subcategory.id
from electronics_product_classification mapping
join public.shop_catalogue_departments department
  on department.name = 'Electronics & Accessories'
join public.shop_catalogue_categories category
  on category.department_id = department.id
 and category.name = mapping.category_name
join public.shop_catalogue_subcategories subcategory
  on subcategory.category_id = category.id
 and subcategory.name = mapping.subcategory_name
where product.name = mapping.product_name
  and product.brand = 'Xceed';

update public.products vendor_product
set subcategory_id = catalogue_product.subcategory_id
from public.shop_catalogue_products catalogue_product
join electronics_product_classification mapping
  on mapping.product_name = catalogue_product.name
 and catalogue_product.brand = 'Xceed'
where vendor_product.catalogue_product_id = catalogue_product.id
  and vendor_product.subcategory_id is distinct from catalogue_product.subcategory_id;

commit;
