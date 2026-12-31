begin;

insert into public.shop_catalogue_subcategories (category_id, name, slug, sort_order, is_active)
select category.id, 'Hubbly', 'hubbly', 5, true
from public.shop_catalogue_departments department
join public.shop_catalogue_categories category
  on category.department_id = department.id
where department.name = 'Vapes & Nicotine (18+)'
  and category.slug = 'hubbly-smoking-accessories'
on conflict (category_id, slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with hubbly_subcategory as (
  select subcategory.id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  join public.shop_catalogue_subcategories subcategory
    on subcategory.category_id = category.id
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
    and subcategory.slug = 'hubbly'
)
update public.shop_catalogue_products product
set subcategory_id = hubbly_subcategory.id
from hubbly_subcategory
where product.category_id = (
  select category.id
  from public.shop_catalogue_categories category
  where category.slug = 'hubbly-smoking-accessories'
)
  and product.subcategory_id is distinct from hubbly_subcategory.id
  and concat(
    ' ',
    regexp_replace(lower(concat_ws(' ', product.brand, product.name, product.description)), '[^a-z0-9]+', ' ', 'g'),
    ' '
  ) like any (array['% hubbly %', '% shisha %', '% hookah %', '% hookah pipe %', '% water pipe %']);

update public.products vendor_product
set subcategory_id = catalogue_product.subcategory_id
from public.shop_catalogue_products catalogue_product
where vendor_product.catalogue_product_id = catalogue_product.id
  and vendor_product.deleted_at is null
  and catalogue_product.category_id = (
    select category.id
    from public.shop_catalogue_categories category
    where category.slug = 'hubbly-smoking-accessories'
  );

notify pgrst, 'reload schema';
commit;
