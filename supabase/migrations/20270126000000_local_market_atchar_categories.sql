update public.categories
set name = 'Fruits'
where slug = 'local-market-fruit';

insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
select
  'local-market-preserves',
  'Atchar & Preserves',
  null,
  3,
  true,
  root.id,
  'gardens_local_market'::department
from public.categories root
where root.slug = 'local-markets'
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = excluded.department;

with preserve_categories(slug, name, sort_order) as (
  values
    ('local-market-atchar', 'Atchar', 1),
    ('local-market-pickles', 'Pickles', 2),
    ('local-market-chutneys', 'Chutneys', 3)
)
insert into public.categories (slug, name, sort_order, is_active, parent_id, department)
select
  product.slug,
  product.name,
  product.sort_order,
  true,
  parent.id,
  'gardens_local_market'::department
from preserve_categories product
join public.categories parent on parent.slug = 'local-market-preserves'
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = excluded.department;
