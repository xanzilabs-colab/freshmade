begin;

insert into public.shop_catalogue_departments (name, slug, sort_order, is_active)
values ('Vapes & Nicotine (18+)', 'vapes-nicotine-18', 110, true)
on conflict (name) do update
set slug = excluded.slug,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with hubbly_department as (
  select id
  from public.shop_catalogue_departments
  where name = 'Vapes & Nicotine (18+)'
)
insert into public.shop_catalogue_categories (department_id, name, slug, sort_order, is_active)
select id, 'Hubbly & Smoking Accessories', 'hubbly-smoking-accessories', 30, true
from hubbly_department
on conflict (department_id, name) do update
set slug = 'hubbly-smoking-accessories',
    sort_order = 30,
    is_active = true,
    updated_at = now();

with hubbly_taxonomy as (
  select department.id as department_id, category.id as category_id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
),
subcategory_rows(name, slug, sort_order) as (
  values
    ('Hubbly', 'hubbly', 5),
    ('Coals', 'coals', 10),
    ('Flavours', 'flavours', 20),
    ('Strings', 'strings', 30),
    ('Heat Management', 'heat-management', 40),
    ('Bowls', 'bowls', 50),
    ('Tongs', 'tongs', 60),
    ('Vases', 'vases', 70),
    ('Foils', 'foils', 80),
    ('Mouth Pieces', 'mouth-pieces', 55),
    ('Starter Devices', 'starter-devices', 90)
)
insert into public.shop_catalogue_subcategories (category_id, name, slug, sort_order, is_active)
select hubbly_taxonomy.category_id, subcategory_rows.name, subcategory_rows.slug,
       subcategory_rows.sort_order, true
from hubbly_taxonomy
cross join subcategory_rows
on conflict (category_id, slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with hubbly_taxonomy as (
  select department.id as department_id, category.id as category_id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
)
update public.shop_catalogue_subcategories subcategory
set is_active = false,
    updated_at = now()
from hubbly_taxonomy
where subcategory.category_id = hubbly_taxonomy.category_id
  and subcategory.slug not in (
    'hubbly',
    'coals',
    'flavours',
    'strings',
    'heat-management',
    'bowls',
    'tongs',
    'vases',
    'foils',
    'mouth-pieces',
    'starter-devices'
  );

with hubbly_taxonomy as (
  select
    department.id as department_id,
    category.id as category_id,
    coals.id as coals_id,
    flavours.id as flavours_id,
    strings.id as strings_id,
    heat_management.id as heat_management_id,
    bowls.id as bowls_id,
    tongs.id as tongs_id,
    vases.id as vases_id,
    foils.id as foils_id,
    starter_devices.id as starter_devices_id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  left join public.shop_catalogue_subcategories coals
    on coals.category_id = category.id and coals.slug = 'coals'
  left join public.shop_catalogue_subcategories flavours
    on flavours.category_id = category.id and flavours.slug = 'flavours'
  left join public.shop_catalogue_subcategories strings
    on strings.category_id = category.id and strings.slug = 'strings'
  left join public.shop_catalogue_subcategories heat_management
    on heat_management.category_id = category.id and heat_management.slug = 'heat-management'
  left join public.shop_catalogue_subcategories bowls
    on bowls.category_id = category.id and bowls.slug = 'bowls'
  left join public.shop_catalogue_subcategories tongs
    on tongs.category_id = category.id and tongs.slug = 'tongs'
  left join public.shop_catalogue_subcategories vases
    on vases.category_id = category.id and vases.slug = 'vases'
  left join public.shop_catalogue_subcategories foils
    on foils.category_id = category.id and foils.slug = 'foils'
  left join public.shop_catalogue_subcategories starter_devices
    on starter_devices.category_id = category.id and starter_devices.slug = 'starter-devices'
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
),
catalogue_hubbly as (
  select
    product.id,
    concat(
      ' ',
      regexp_replace(lower(concat_ws(' ', product.brand, product.name, product.description)), '[^a-z0-9]+', ' ', 'g'),
      ' '
    ) as normalized_name
  from public.shop_catalogue_products product
)
update public.shop_catalogue_products product
set department_id = taxonomy.department_id,
    category_id = taxonomy.category_id,
    subcategory_id = case
      when catalogue.normalized_name like '% charcoal %'
        or catalogue.normalized_name like '% coals %'
        then taxonomy.coals_id
      when catalogue.normalized_name like '% flavour %'
        or catalogue.normalized_name like '% flavor %'
        then taxonomy.flavours_id
      when catalogue.normalized_name like '% heat management %'
        or catalogue.normalized_name like '% heat not %'
        or catalogue.normalized_name like '% kaloud %'
        then taxonomy.heat_management_id
      when catalogue.normalized_name like '% bowl %'
        or catalogue.normalized_name like '% bowl head %'
        or catalogue.normalized_name like '% head %'
        then taxonomy.bowls_id
      when catalogue.normalized_name like '% tong %'
        or catalogue.normalized_name like '% tongs %'
        then taxonomy.tongs_id
      when catalogue.normalized_name like '% vase %'
        or catalogue.normalized_name like '% base %'
        then taxonomy.vases_id
      when catalogue.normalized_name like '% foil %'
        or catalogue.normalized_name like '% foil roll %'
        then taxonomy.foils_id
      when catalogue.normalized_name like '% string %'
        or catalogue.normalized_name like '% hose %'
        or catalogue.normalized_name like '% pipe hose %'
        then taxonomy.strings_id
      when catalogue.normalized_name like '% starter %'
        or catalogue.normalized_name like '% starter kit %'
        or catalogue.normalized_name like '% hookah kit %'
        or catalogue.normalized_name like '% complete set %'
        then taxonomy.starter_devices_id
      else product.subcategory_id
    end
from catalogue_hubbly catalogue
cross join hubbly_taxonomy taxonomy
where product.id = catalogue.id
  and (
    product.department_id = taxonomy.department_id
    and product.category_id in (
      select category.id
      from public.shop_catalogue_categories category
      where category.slug in ('smoking-accessories', 'hubbly-smoking-accessories')
         or category.name in ('Smoking Accessories', 'Hubbly & Smoking Accessories')
    )
    or exists (
      select 1
      from public.shop_catalogue_subcategories subcategory
      join public.shop_catalogue_categories category on category.id = subcategory.category_id
      where subcategory.id = product.subcategory_id
        and (
          subcategory.name in (
            'Cigarette Papers & Rollers',
            'Lighters & Matches',
            'Pipes & Tobacco Accessories',
            'Hookah & Accessories',
            'Flavours',
            'Coals',
            'Foils',
            'Hubbly Pipes',
            'Heads'
          )
          or category.slug in ('smoking-accessories', 'hubbly-smoking-accessories')
        )
    )
  );

with hubbly_taxonomy as (
  select
    department.id as department_id,
    category.id as category_id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
)
update public.products vendor_product
set department_id = taxonomy.department_id,
    category_id = taxonomy.category_id,
    subcategory_id = catalogue_product.subcategory_id,
    menu_category = 'Hubbly & Smoking Accessories'
from public.shop_catalogue_products catalogue_product
cross join hubbly_taxonomy taxonomy
where vendor_product.catalogue_product_id = catalogue_product.id
  and vendor_product.deleted_at is null
  and catalogue_product.category_id = taxonomy.category_id;

with hubbly_taxonomy as (
  select
    department.id as department_id,
    category.id as category_id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
)
update public.products vendor_product
set department_id = taxonomy.department_id,
    category_id = taxonomy.category_id,
    subcategory_id = null,
    menu_category = 'Hubbly & Smoking Accessories'
from hubbly_taxonomy taxonomy
where vendor_product.deleted_at is null
  and vendor_product.department_id = taxonomy.department_id
  and vendor_product.category_id in (
    select category.id
    from public.shop_catalogue_categories category
    where category.slug in ('smoking-accessories', 'hubbly-smoking-accessories')
       or category.name in ('Smoking Accessories', 'Hubbly & Smoking Accessories')
  );

notify pgrst, 'reload schema';
commit;
