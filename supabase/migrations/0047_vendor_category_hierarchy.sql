alter table public.categories
  add column parent_id uuid references public.categories(id) on delete set null;

create index categories_parent_id_idx on public.categories(parent_id);

with main_categories(slug, name, emoji, sort_order) as (
  values
    ('restaurants-takeaways', 'Restaurants & Takeaways', null, 6),
    ('groceries-retail', 'Groceries & Retail', null, 7)
)
insert into public.categories (slug, name, emoji, sort_order, is_active)
select slug, name, emoji, sort_order, true
from main_categories
on conflict (slug) do update
set name = excluded.name,
    emoji = excluded.emoji,
    sort_order = excluded.sort_order,
    is_active = true;

with child_categories(parent_slug, slug, name, emoji, sort_order) as (
  values
    ('restaurants-takeaways', 'fast-food', 'Fast Food', null, 1),
    ('restaurants-takeaways', 'fried-chicken', 'Fried Chicken', null, 2),
    ('restaurants-takeaways', 'flame-grilled-chicken', 'Flame-Grilled Chicken', null, 3),
    ('restaurants-takeaways', 'burgers', 'Burgers', null, 4),
    ('restaurants-takeaways', 'pizza', 'Pizza', null, 5),
    ('restaurants-takeaways', 'portuguese-cuisine', 'Portuguese Cuisine', null, 6),
    ('restaurants-takeaways', 'grills-ribs', 'Grills & Ribs', null, 7),
    ('restaurants-takeaways', 'seafood', 'Seafood', null, 8),
    ('restaurants-takeaways', 'sandwiches-wraps', 'Sandwiches & Wraps', null, 9),
    ('restaurants-takeaways', 'family-dining', 'Family Dining', null, 10),
    ('restaurants-takeaways', 'cafes-coffee', 'Cafés & Coffee', null, 11),
    ('restaurants-takeaways', 'bakery-desserts', 'Bakery & Desserts', null, 12),
    ('restaurants-takeaways', 'ice-cream-treats', 'Ice Cream & Treats', null, 13),
    ('restaurants-takeaways', 'healthy-salads', 'Healthy & Salads', null, 14),
    ('restaurants-takeaways', 'traditional-food', 'Traditional Food', null, 15),
    ('restaurants-takeaways', 'african-cuisine', 'African Cuisine', null, 16),
    ('restaurants-takeaways', 'indian-cuisine', 'Indian Cuisine', null, 17),
    ('restaurants-takeaways', 'chinese-cuisine', 'Chinese Cuisine', null, 18),
    ('restaurants-takeaways', 'asian-cuisine-sushi', 'Asian Cuisine & Sushi', null, 19),
    ('restaurants-takeaways', 'mexican-cuisine', 'Mexican Cuisine', null, 20),
    ('restaurants-takeaways', 'breakfast-brunch', 'Breakfast & Brunch', null, 21),
    ('restaurants-takeaways', 'vegetarian-vegan', 'Vegetarian & Vegan', null, 22),
    ('restaurants-takeaways', 'meal-prep-catering', 'Meal Prep & Catering', null, 23),
    ('groceries-retail', 'supermarkets', 'Supermarkets', null, 1),
    ('groceries-retail', 'convenience-stores', 'Convenience Stores', null, 2),
    ('groceries-retail', 'spaza-shops', 'Spaza Shops', null, 3),
    ('groceries-retail', 'butcheries', 'Butcheries', null, 4),
    ('groceries-retail', 'fruit-veg-shops', 'Fruit & Veg Shops', null, 5),
    ('groceries-retail', 'prepared-foods-deli', 'Prepared Foods & Deli', null, 6),
    ('groceries-retail', 'specialty-food-shops', 'Specialty Food Shops', null, 7),
    ('groceries-retail', 'beverages-snacks', 'Beverages & Snacks', null, 8)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
select child.slug, child.name, child.emoji, child.sort_order, true, parent.id
from child_categories child
join public.categories parent on parent.slug = child.parent_slug
on conflict (slug) do update
set name = excluded.name,
    emoji = excluded.emoji,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id;
