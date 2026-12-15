insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Vanilla', 30),
  ('Chocolate', 40),
  ('Strawberry', 50),
  ('Banana', 60)
) as category(name, sort_order)
where department.name = 'Maize'
on conflict (department_id, name) do nothing;
