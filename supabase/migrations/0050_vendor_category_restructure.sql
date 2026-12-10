with main_categories(slug, name, sort_order) as (
  values
    ('shisanyama-braai', 'Shisanyama & Braai', 1),
    ('street-food-kotas', 'Street Food & Kotas', 2),
    ('traditional-plates', 'Traditional Plates', 3),
    ('offal-walkaways', 'Offal & Walkaways', 4),
    ('bakeries-cafes', 'Bakeries & Cafés', 5),
    ('desserts-ice-cream', 'Desserts & Ice Cream', 6),
    ('groceries-fresh-produce', 'Groceries & Fresh Produce', 7),
    ('home-garden-nurseries', 'Home & Garden Nurseries', 8),
    ('liquor-stores', 'Liquor Stores', 9),
    ('restaurants-fast-food', 'Restaurants & Fast Food', 10)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
select slug, name, null, sort_order, true, null
from main_categories
on conflict (slug) do update
set name = excluded.name,
    emoji = null,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = null;

with child_categories(parent_slug, slug, name, sort_order) as (
  values
    ('shisanyama-braai', 'braai-plates', 'Braai Plates (Steak, Chicken, Wors)', 1),
    ('shisanyama-braai', 'slap-chips-sides', 'Slap Chips & Sides', 2),
    ('street-food-kotas', 'kotas', 'Kotas', 1),
    ('street-food-kotas', 'bunny-chows', 'Bunny Chows', 2),
    ('street-food-kotas', 'slap-chips', 'Slap Chips', 3),
    ('traditional-plates', 'stews-pap', 'Stews & Pap (Beef/Mutton)', 1),
    ('offal-walkaways', 'mogodu-tripe', 'Mogodu (Tripe)', 1),
    ('offal-walkaways', 'walkaways-chicken-feet-heads', 'Walkaways (Chicken Feet/Heads)', 2),
    ('offal-walkaways', 'skopo-smiley', 'Skopo (Smiley)', 3),
    ('bakeries-cafes', 'muffins-cupcakes', 'Muffins & Cupcakes', 1),
    ('bakeries-cafes', 'whole-cakes-slices', 'Whole Cakes & Slices', 2),
    ('desserts-ice-cream', 'frozen-treats', 'Frozen Treats (Ice cream, Sorbets, Slushies, Popsicles)', 1),
    ('desserts-ice-cream', 'dessert-cups', 'Dessert Cups (Cake-in-a-cup, Malva pudding cups)', 2),
    ('groceries-fresh-produce', 'fresh-veg-herbs', 'Fresh Veg & Herbs', 1),
    ('home-garden-nurseries', 'plants-garden-stuff', 'Plants & Garden Stuff', 1),
    ('liquor-stores', 'beer-ciders', 'Beer & Ciders', 1),
    ('liquor-stores', 'wine-spirits', 'Wine & Spirits', 2),
    ('restaurants-fast-food', 'burgers-fast-food-mains', 'Burgers, Fast Food & Mains', 1),
    ('restaurants-fast-food', 'fries-chips', 'Fries & Chips', 2)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
select child.slug, child.name, null, child.sort_order, true, parent.id
from child_categories child
join public.categories parent on parent.slug = child.parent_slug
on conflict (slug) do update
set name = excluded.name,
    emoji = null,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id;

with legacy_category_mapping(old_slug, new_slug) as (
  values
    ('hot-plates', 'shisanyama-braai'),
    ('fresh-bakes', 'bakeries-cafes'),
    ('garden-fresh', 'groceries-fresh-produce'),
    ('drinks-snacks', 'groceries-fresh-produce'),
    ('restaurants-takeaways', 'restaurants-fast-food'),
    ('groceries-retail', 'groceries-fresh-produce'),
    ('fast-food', 'burgers-fast-food-mains'),
    ('fried-chicken', 'burgers-fast-food-mains'),
    ('flame-grilled-chicken', 'braai-plates'),
    ('burgers', 'burgers-fast-food-mains'),
    ('pizza', 'burgers-fast-food-mains'),
    ('portuguese-cuisine', 'burgers-fast-food-mains'),
    ('grills-ribs', 'braai-plates'),
    ('seafood', 'burgers-fast-food-mains'),
    ('sandwiches-wraps', 'burgers-fast-food-mains'),
    ('family-dining', 'restaurants-fast-food'),
    ('cafes-coffee', 'bakeries-cafes'),
    ('bakery-desserts', 'bakeries-cafes'),
    ('ice-cream-treats', 'frozen-treats'),
    ('healthy-salads', 'fresh-veg-herbs'),
    ('traditional-food', 'stews-pap'),
    ('african-cuisine', 'stews-pap'),
    ('indian-cuisine', 'burgers-fast-food-mains'),
    ('chinese-cuisine', 'burgers-fast-food-mains'),
    ('asian-cuisine-sushi', 'burgers-fast-food-mains'),
    ('mexican-cuisine', 'burgers-fast-food-mains'),
    ('breakfast-brunch', 'bakeries-cafes'),
    ('vegetarian-vegan', 'burgers-fast-food-mains'),
    ('meal-prep-catering', 'restaurants-fast-food'),
    ('supermarkets', 'groceries-fresh-produce'),
    ('convenience-stores', 'groceries-fresh-produce'),
    ('spaza-shops', 'groceries-fresh-produce'),
    ('butcheries', 'shisanyama-braai'),
    ('fruit-veg-shops', 'fresh-veg-herbs'),
    ('prepared-foods-deli', 'groceries-fresh-produce'),
    ('specialty-food-shops', 'groceries-fresh-produce'),
    ('beverages-snacks', 'groceries-fresh-produce')
)
update public.vendors vendor
set category_id = new_category.id
from legacy_category_mapping mapping
join public.categories old_category on old_category.slug = mapping.old_slug
join public.categories new_category on new_category.slug = mapping.new_slug
where vendor.category_id = old_category.id;

update public.vendors vendor
set category_id = category.id
from public.categories category
where vendor.slug = 'mmas-home-kitchen'
  and category.slug = 'stews-pap';

update public.vendors vendor
set category_id = category.id
from public.categories category
where vendor.slug = 'unit-b-flame-grill'
  and category.slug = 'braai-plates';

update public.categories
set is_active = false
where slug not in (
  'shisanyama-braai',
  'street-food-kotas',
  'traditional-plates',
  'offal-walkaways',
  'bakeries-cafes',
  'desserts-ice-cream',
  'groceries-fresh-produce',
  'home-garden-nurseries',
  'liquor-stores',
  'restaurants-fast-food',
  'braai-plates',
  'slap-chips-sides',
  'kotas',
  'bunny-chows',
  'slap-chips',
  'stews-pap',
  'mogodu-tripe',
  'walkaways-chicken-feet-heads',
  'skopo-smiley',
  'muffins-cupcakes',
  'whole-cakes-slices',
  'frozen-treats',
  'dessert-cups',
  'fresh-veg-herbs',
  'plants-garden-stuff',
  'beer-ciders',
  'wine-spirits',
  'burgers-fast-food-mains',
  'fries-chips'
);
