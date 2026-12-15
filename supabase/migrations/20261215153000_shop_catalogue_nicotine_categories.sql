insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Liquor, Beer & Wine', 'E-Cigarettes', 67),
  ('Liquor, Beer & Wine', 'Nicotine Pouches', 68),
  ('Hubbly', 'E-Cigarettes', 70),
  ('Hubbly', 'Nicotine Pouches', 80)
) as category(department_name, name, sort_order)
where department.name = category.department_name
on conflict (department_id, name) do nothing;
