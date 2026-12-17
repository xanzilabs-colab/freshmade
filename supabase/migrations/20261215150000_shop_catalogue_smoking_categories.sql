insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Liquor, Beer & Wine', 'Vapes', 65),
  ('Liquor, Beer & Wine', 'Rizlas & Rolling Papers', 66),
  ('Hubbly', 'Vapes', 60)
) as category(department_name, name, sort_order)
where department.name = category.department_name
on conflict (department_id, name) do nothing;
in