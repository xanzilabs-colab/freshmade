begin;

update public.categories
set name = 'Vegetables'
where slug = 'local-market-vegetables';

update public.categories
set name = 'Fruits'
where slug = 'local-market-fruit';

with market_groups(slug, name, sort_order) as (
  values
    ('local-market-condiments', 'Condiments', 3),
    ('local-market-others', 'Others', 4)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
select
  market_group.slug,
  market_group.name,
  null,
  market_group.sort_order,
  true,
  root.id,
  'gardens_local_market'::department
from market_groups market_group
cross join public.categories root
where root.slug = 'local-markets'
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = excluded.department;

with market_items(group_slug, slug, name, sort_order) as (
  values
    ('local-market-vegetables', 'local-market-tomatoes', 'Tomatoes', 1),
    ('local-market-vegetables', 'local-market-potatoes', 'Potatoes', 2),
    ('local-market-vegetables', 'local-market-onions', 'Onions', 3),
    ('local-market-vegetables', 'local-market-cabbage', 'Cabbage', 4),
    ('local-market-vegetables', 'local-market-spinach', 'Spinach', 5),
    ('local-market-vegetables', 'local-market-carrots', 'Carrots', 6),
    ('local-market-vegetables', 'local-market-beetroot', 'Beetroot', 7),
    ('local-market-vegetables', 'local-market-pumpkin', 'Pumpkin', 8),
    ('local-market-vegetables', 'local-market-butternut', 'Butternut', 9),
    ('local-market-vegetables', 'local-market-green-peppers', 'Green Peppers', 10),
    ('local-market-vegetables', 'local-market-chillies', 'Chillies', 11),
    ('local-market-vegetables', 'local-market-lettuce', 'Lettuce', 12),
    ('local-market-vegetables', 'local-market-cucumber', 'Cucumber', 13),
    ('local-market-vegetables', 'local-market-sweet-potatoes', 'Sweet Potatoes', 14),
    ('local-market-vegetables', 'local-market-garlic', 'Garlic', 15),
    ('local-market-vegetables', 'local-market-ginger', 'Ginger', 16),
    ('local-market-vegetables', 'local-market-mielies', 'Mielies', 17),
    ('local-market-vegetables', 'local-market-green-beans', 'Green Beans', 18),
    ('local-market-vegetables', 'local-market-peas', 'Peas', 19),
    ('local-market-vegetables', 'local-market-broccoli', 'Broccoli', 20),
    ('local-market-vegetables', 'local-market-cauliflower', 'Cauliflower', 21),
    ('local-market-vegetables', 'local-market-gem-squash', 'Gem Squash', 22),
    ('local-market-vegetables', 'local-market-baby-marrows', 'Baby Marrows', 23),
    ('local-market-vegetables', 'local-market-aubergines', 'Aubergines', 24),
    ('local-market-vegetables', 'local-market-mushrooms', 'Mushrooms', 25),
    ('local-market-vegetables', 'local-market-celery', 'Celery', 26),
    ('local-market-vegetables', 'local-market-spring-onions', 'Spring Onions', 27),
    ('local-market-vegetables', 'local-market-leeks', 'Leeks', 28),
    ('local-market-vegetables', 'local-market-okra', 'Okra', 29),
    ('local-market-vegetables', 'local-market-morogo', 'Morogo', 30),
    ('local-market-vegetables', 'local-market-radishes', 'Radishes', 31),
    ('local-market-vegetables', 'local-market-turnips', 'Turnips', 32),
    ('local-market-fruit', 'local-market-apples', 'Apples', 1),
    ('local-market-fruit', 'local-market-bananas', 'Bananas', 2),
    ('local-market-fruit', 'local-market-oranges', 'Oranges', 3),
    ('local-market-fruit', 'local-market-mangoes', 'Mangoes', 4),
    ('local-market-fruit', 'local-market-grapes', 'Grapes', 5),
    ('local-market-fruit', 'local-market-lemons', 'Lemons', 6),
    ('local-market-fruit', 'local-market-pawpaw', 'Pawpaw', 7),
    ('local-market-fruit', 'local-market-pears', 'Pears', 8),
    ('local-market-fruit', 'local-market-avocados', 'Avocados', 9),
    ('local-market-fruit', 'local-market-watermelon', 'Watermelon', 10),
    ('local-market-fruit', 'local-market-pineapple', 'Pineapple', 11),
    ('local-market-fruit', 'local-market-naartjies', 'Naartjies', 12),
    ('local-market-fruit', 'local-market-peaches', 'Peaches', 13),
    ('local-market-fruit', 'local-market-nectarines', 'Nectarines', 14),
    ('local-market-fruit', 'local-market-plums', 'Plums', 15),
    ('local-market-fruit', 'local-market-apricots', 'Apricots', 16),
    ('local-market-fruit', 'local-market-guavas', 'Guavas', 17),
    ('local-market-fruit', 'local-market-litchis', 'Litchis', 18),
    ('local-market-fruit', 'local-market-strawberries', 'Strawberries', 19),
    ('local-market-fruit', 'local-market-blueberries', 'Blueberries', 20),
    ('local-market-fruit', 'local-market-granadillas', 'Granadillas', 21),
    ('local-market-fruit', 'local-market-grapefruit', 'Grapefruit', 22),
    ('local-market-fruit', 'local-market-melons', 'Melons', 23),
    ('local-market-condiments', 'local-market-atchar', 'Atchar', 1),
    ('local-market-condiments', 'local-market-pickles', 'Pickles', 2),
    ('local-market-condiments', 'local-market-chutneys', 'Chutneys', 3),
    ('local-market-condiments', 'local-market-relishes', 'Relishes', 4),
    ('local-market-condiments', 'local-market-chilli-sauce', 'Chilli Sauce', 5),
    ('local-market-condiments', 'local-market-homemade-sauces', 'Homemade Sauces', 6),
    ('local-market-condiments', 'local-market-spice-mixes', 'Spice Mixes', 7),
    ('local-market-others', 'local-market-fresh-herbs', 'Fresh Herbs', 1),
    ('local-market-others', 'local-market-coriander', 'Coriander', 2),
    ('local-market-others', 'local-market-parsley', 'Parsley', 3),
    ('local-market-others', 'local-market-mint', 'Mint', 4),
    ('local-market-others', 'local-market-basil', 'Basil', 5),
    ('local-market-others', 'local-market-rosemary', 'Rosemary', 6),
    ('local-market-others', 'local-market-thyme', 'Thyme', 7),
    ('local-market-others', 'local-market-dried-beans-peas', 'Dried Beans & Peas', 8),
    ('local-market-others', 'local-market-peanuts-nuts', 'Peanuts & Nuts', 9),
    ('local-market-others', 'local-market-eggs', 'Eggs', 10),
    ('local-market-others', 'local-market-honey', 'Honey', 11),
    ('local-market-others', 'local-market-dried-fruit', 'Dried Fruit', 12),
    ('local-market-others', 'local-market-seedlings', 'Seeds & Seedlings', 13),
    ('local-market-others', 'local-market-flowers', 'Flowers', 14)
)
insert into public.categories (slug, name, sort_order, is_active, parent_id, department)
select
  item.slug,
  item.name,
  item.sort_order,
  true,
  parent.id,
  'gardens_local_market'::department
from market_items item
join public.categories parent on parent.slug = item.group_slug
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = excluded.department;

update public.categories
set is_active = false
where slug = 'local-market-preserves';

commit;
