begin;

do $$
begin
  if not exists (
    select 1
    from public.shop_catalogue_departments department
    join public.shop_catalogue_categories category
      on category.department_id = department.id
    join public.shop_catalogue_subcategories subcategory
      on subcategory.category_id = category.id
    where department.slug = 'drinks-juices'
      and category.slug = 'fizzy-drinks'
      and subcategory.slug in ('cola', 'lemon-lime-citrus', 'cream-soda-other-flavours')
  ) then
    raise exception 'Required Drinks & Juices catalogue taxonomy is missing.';
  end if;
end;
$$;

with drink_taxonomy as (
  select
    department.id as department_id,
    category.id as category_id,
    cola.id as cola_id,
    citrus.id as citrus_id,
    other_fizzy.id as other_fizzy_id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  join public.shop_catalogue_subcategories cola
    on cola.category_id = category.id and cola.slug = 'cola'
  join public.shop_catalogue_subcategories citrus
    on citrus.category_id = category.id and citrus.slug = 'lemon-lime-citrus'
  join public.shop_catalogue_subcategories other_fizzy
    on other_fizzy.category_id = category.id and other_fizzy.slug = 'cream-soda-other-flavours'
  where department.slug = 'drinks-juices'
    and category.slug = 'fizzy-drinks'
),
catalogue_drinks as (
  select
    product.id,
    concat(
      ' ',
      regexp_replace(lower(concat_ws(' ', product.brand, product.name)), '[^a-z0-9]+', ' ', 'g'),
      ' '
    ) as normalized_name
  from public.shop_catalogue_products product
  where product.is_active
)
update public.shop_catalogue_products product
set
  department_id = taxonomy.department_id,
  category_id = taxonomy.category_id,
  subcategory_id = case
    when drink.normalized_name like any (array['% coca cola %', '% coke %', '% pepsi %']) then taxonomy.cola_id
    when drink.normalized_name like '% sprite %' then taxonomy.citrus_id
    when drink.normalized_name like '% fanta %' then taxonomy.other_fizzy_id
  end
from catalogue_drinks drink
cross join drink_taxonomy taxonomy
where product.id = drink.id
  and drink.normalized_name like any (array['% coca cola %', '% coke %', '% pepsi %', '% sprite %', '% fanta %'])
  and not (drink.normalized_name like any (array[
    '% glass %', '% mug %', '% cup %', '% opener %', '% coaster %', '% sign %', '% shirt %', '% toy %'
  ]));

update public.products vendor_product
set
  menu_category = left(
    coalesce(
      nullif(btrim(category.name), ''),
      nullif(btrim(department.name), ''),
      'Other'
    ),
    40
  ),
  subcategory_id = null
from public.shop_catalogue_products catalogue_product
left join public.shop_catalogue_categories category
  on category.id = catalogue_product.category_id
left join public.shop_catalogue_departments department
  on department.id = catalogue_product.department_id
where vendor_product.catalogue_product_id = catalogue_product.id
  and (
    vendor_product.subcategory_id is not null
    or vendor_product.menu_category is distinct from left(
      coalesce(
        nullif(btrim(category.name), ''),
        nullif(btrim(department.name), ''),
        'Other'
      ),
      40
    )
  );

commit;
