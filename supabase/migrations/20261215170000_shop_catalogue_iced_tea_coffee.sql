insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, 'Iced Teas & Coffees', 65, true
from public.shop_catalogue_departments department
where department.name = 'Beverages, Juices & Cordials'
on conflict (department_id, name) do nothing;
