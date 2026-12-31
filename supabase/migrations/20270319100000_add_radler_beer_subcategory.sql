begin;

insert into public.shop_catalogue_subcategories (category_id, name, slug, sort_order, is_active)
select category.id, 'Radler', 'radler', 50, true
from public.shop_catalogue_departments department
join public.shop_catalogue_categories category
  on category.department_id = department.id
where department.name = 'Wine, Beer & Spirits (18+)'
  and category.slug = 'beer'
on conflict (category_id, slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with radler_subcategory as (
  select subcategory.id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  join public.shop_catalogue_subcategories subcategory
    on subcategory.category_id = category.id
  where department.name = 'Wine, Beer & Spirits (18+)'
    and category.slug = 'beer'
    and subcategory.slug = 'radler'
)
update public.shop_catalogue_products product
set subcategory_id = radler_subcategory.id
from radler_subcategory
where product.category_id = (
  select category.id
  from public.shop_catalogue_categories category
  join public.shop_catalogue_departments department
    on department.id = category.department_id
  where department.name = 'Wine, Beer & Spirits (18+)'
    and category.slug = 'beer'
  limit 1
)
  and concat(
    ' ',
    regexp_replace(lower(concat_ws(' ', product.brand, product.name, product.description)), '[^a-z0-9]+', ' ', 'g'),
    ' '
  ) like '% radler %';

update public.products vendor_product
set subcategory_id = catalogue_product.subcategory_id
from public.shop_catalogue_products catalogue_product
where vendor_product.catalogue_product_id = catalogue_product.id
  and vendor_product.deleted_at is null
  and catalogue_product.category_id = (
    select category.id
    from public.shop_catalogue_categories category
    join public.shop_catalogue_departments department
      on department.id = category.department_id
    where department.name = 'Wine, Beer & Spirits (18+)'
      and category.slug = 'beer'
    limit 1
  );

notify pgrst, 'reload schema';
commit;
