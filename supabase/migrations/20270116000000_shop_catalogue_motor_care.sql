insert into public.shop_catalogue_departments (name, sort_order, is_active)
values ('Motor Care', 160, true)
on conflict (name) do nothing;

insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Cleaning', 10),
  ('Maintenance', 20),
  ('Accessories', 30)
) as category(name, sort_order)
where department.name = 'Motor Care'
on conflict (department_id, name) do nothing;
