begin;

insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
values ('butchery', 'Butchery', null, 8, true, null, 'shop')
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = null,
    department = 'shop',
    updated_at = now();

with source_subcategories(slug, name, sort_order) as (
  values
    ('red-meat', 'Red Meat', 10),
    ('poultry', 'Chicken & Poultry', 20),
    ('braai-wors', 'Braai, Wors & Biltong', 30),
    ('offal', 'Offal & Traditional', 40)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
select subcategory.slug,
       subcategory.name,
       null,
       subcategory.sort_order,
       true,
       parent.id,
       'shop'
from source_subcategories subcategory
cross join public.categories parent
where parent.slug = 'butchery'
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = 'shop',
    updated_at = now();

commit;
