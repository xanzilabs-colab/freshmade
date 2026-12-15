alter table public.products
  add column if not exists catalogue_product_id uuid
    references public.shop_catalogue_products(id) on delete set null;

create unique index if not exists products_vendor_catalogue_product_idx
  on public.products (vendor_id, catalogue_product_id)
  where catalogue_product_id is not null and deleted_at is null;

insert into public.shop_catalogue_departments (name, sort_order, is_active)
values ('Home & Garden', 145, true)
on conflict (name) do nothing;

insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Plants & Garden Stuff', 10),
  ('Seeds & Bulbs', 20),
  ('Soil, Compost & Fertilisers', 30),
  ('Pots & Planters', 40),
  ('Garden Tools & Supplies', 50)
) as category(name, sort_order)
where department.name = 'Home & Garden'
on conflict (department_id, name) do nothing;

create or replace function public.add_vendor_catalogue_menu_item(
  p_vendor_id uuid,
  p_catalogue_product_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  catalogue_product public.shop_catalogue_products%rowtype;
  category_name text;
  department_name text;
  product_id uuid;
begin
  select * into catalogue_product
  from public.shop_catalogue_products
  where id = p_catalogue_product_id and is_active
  for update;
  if not found then raise exception 'catalogue_product_unavailable'; end if;
  if coalesce(catalogue_product.price_cents, 0) < 1 then raise exception 'catalogue_product_missing_price'; end if;
  if char_length(btrim(catalogue_product.name)) not between 2 and 80 then
    raise exception 'catalogue_product_name_out_of_range';
  end if;

  select category.name, department.name
  into category_name, department_name
  from public.shop_catalogue_departments department
  left join public.shop_catalogue_categories category
    on category.id = catalogue_product.category_id
   and category.department_id = department.id
  where department.id = catalogue_product.department_id;

  insert into public.products (
    vendor_id, catalogue_product_id, name, description, menu_category, price_cents,
    is_available, ready_now, track_stock, prep_minutes,
    available_for_delivery, available_for_collection
  )
  values (
    p_vendor_id,
    catalogue_product.id,
    catalogue_product.name,
    coalesce(
      nullif(btrim(catalogue_product.description), ''),
      nullif(concat_ws(' · ', nullif(btrim(catalogue_product.brand), ''), nullif(btrim(catalogue_product.size_label), '')), '')
    ),
    left(coalesce(nullif(category_name, ''), nullif(department_name, ''), 'Other'), 40),
    catalogue_product.price_cents,
    true,
    true,
    false,
    null,
    true,
    true
  )
  returning id into product_id;

  if catalogue_product.image_path is not null and btrim(catalogue_product.image_path) <> '' then
    insert into public.product_images (product_id, path, sort_order)
    values (product_id, catalogue_product.image_path, 0);
  end if;
  return product_id;
exception
  when unique_violation then
    raise exception 'catalogue_item_already_added';
end
$$;

revoke all on function public.add_vendor_catalogue_menu_item(uuid, uuid) from public, anon, authenticated;
grant execute on function public.add_vendor_catalogue_menu_item(uuid, uuid) to service_role;
