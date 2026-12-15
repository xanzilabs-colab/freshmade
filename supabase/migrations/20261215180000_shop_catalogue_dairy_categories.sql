insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Butter & Margarine', 10),
  ('Cheese', 20),
  ('Eggs', 30),
  ('Milk & Cream', 40),
  ('Yoghurts', 50)
) as category(name, sort_order)
where department.name = 'Dairy & Eggs'
on conflict (department_id, name) do nothing;
