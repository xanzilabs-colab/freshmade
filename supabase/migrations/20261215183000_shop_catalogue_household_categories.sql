insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Air Fresheners & Home Fragrances', 10),
  ('Bleach & Disinfectants', 20),
  ('Cleaning Material', 30),
  ('Dishwash', 40),
  ('Household Cleaning Agents', 50),
  ('Laundry', 60),
  ('Pest Control', 70),
  ('Polishers', 80),
  ('Shoe Polishers', 90)
) as category(name, sort_order)
where department.name = 'Household & Cleaning'
on conflict (department_id, name) do nothing;
