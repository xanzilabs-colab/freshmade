alter table public.categories
  add column parent_id uuid references public.categories(id) on delete set null;

create index categories_parent_id_idx on public.categories(parent_id);

with main_categories(slug, name, emoji, sort_order) as (
  values
    ('restaurants-takeaways', 'Restaurants & Takeaways', '🍽️', 6),
    ('groceries-retail', 'Groceries & Retail', '🛒', 7)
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
    ('restaurants-takeaways', 'fast-food', 'Fast Food', '🍟', 1),
    ('restaurants-takeaways', 'fried-chicken', 'Fried Chicken', '🍗', 2),
    ('restaurants-takeaways', 'flame-grilled-chicken', 'Flame-Grilled Chicken', '🔥', 3),
    ('restaurants-takeaways', 'burgers', 'Burgers', '🍔', 4),
    ('restaurants-takeaways', 'pizza', 'Pizza', '🍕', 5),
    ('restaurants-takeaways', 'portuguese-cuisine', 'Portuguese Cuisine', '🥘', 6),
    ('restaurants-takeaways', 'grills-ribs', 'Grills & Ribs', '🥩', 7),
    ('restaurants-takeaways', 'seafood', 'Seafood', '🐟', 8),
    ('restaurants-takeaways', 'sandwiches-wraps', 'Sandwiches & Wraps', '🥪', 9),
    ('restaurants-takeaways', 'family-dining', 'Family Dining', '🍽️', 10),
    ('restaurants-takeaways', 'cafes-coffee', 'Cafés & Coffee', '☕', 11),
    ('restaurants-takeaways', 'bakery-desserts', 'Bakery & Desserts', '🧁', 12),
    ('restaurants-takeaways', 'ice-cream-treats', 'Ice Cream & Treats', '🍦', 13),
    ('restaurants-takeaways', 'healthy-salads', 'Healthy & Salads', '🥗', 14),
    ('restaurants-takeaways', 'traditional-food', 'Traditional Food', '🍲', 15),
    ('restaurants-takeaways', 'african-cuisine', 'African Cuisine', '🍲', 16),
    ('restaurants-takeaways', 'indian-cuisine', 'Indian Cuisine', '🍛', 17),
    ('restaurants-takeaways', 'chinese-cuisine', 'Chinese Cuisine', '🥡', 18),
    ('restaurants-takeaways', 'asian-cuisine-sushi', 'Asian Cuisine & Sushi', '🍣', 19),
    ('restaurants-takeaways', 'mexican-cuisine', 'Mexican Cuisine', '🌮', 20),
    ('restaurants-takeaways', 'breakfast-brunch', 'Breakfast & Brunch', '🍳', 21),
    ('restaurants-takeaways', 'vegetarian-vegan', 'Vegetarian & Vegan', '🥗', 22),
    ('restaurants-takeaways', 'meal-prep-catering', 'Meal Prep & Catering', '🍱', 23),
    ('groceries-retail', 'supermarkets', 'Supermarkets', '🛒', 1),
    ('groceries-retail', 'convenience-stores', 'Convenience Stores', '🏪', 2),
    ('groceries-retail', 'spaza-shops', 'Spaza Shops', '🏪', 3),
    ('groceries-retail', 'butcheries', 'Butcheries', '🥩', 4),
    ('groceries-retail', 'fruit-veg-shops', 'Fruit & Veg Shops', '🥬', 5),
    ('groceries-retail', 'prepared-foods-deli', 'Prepared Foods & Deli', '🥡', 6),
    ('groceries-retail', 'specialty-food-shops', 'Specialty Food Shops', '🧺', 7),
    ('groceries-retail', 'beverages-snacks', 'Beverages & Snacks', '🥤', 8)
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
