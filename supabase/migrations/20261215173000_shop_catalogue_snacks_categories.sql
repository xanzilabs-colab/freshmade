insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Biscuits, Rusks & Crackers', 10),
  ('Chewing Gum & Mints', 20),
  ('Chips, Popcorn & Pretzels', 30),
  ('Chocolates', 40)
) as category(name, sort_order)
where department.name = 'Snacks & Sweets'
on conflict (department_id, name) do nothing;
