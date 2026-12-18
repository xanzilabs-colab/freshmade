insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
values ('local-markets', 'Local Markets', '🥬', 8, true, null, 'gardens_local_market'::department)
on conflict (slug) do update
set name = excluded.name,
    emoji = excluded.emoji,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = null,
    department = excluded.department;

with child_categories(parent_slug, slug, name, sort_order, department) as (
  values
    ('local-markets', 'local-market-vegetables', 'Vegetables', 1, 'gardens_local_market'::department),
    ('local-markets', 'local-market-fruit', 'Fruit', 2, 'gardens_local_market'::department)
)
insert into public.categories (slug, name, sort_order, is_active, parent_id, department)
select child.slug, child.name, child.sort_order, true, parent.id, child.department
from child_categories child
join public.categories parent on parent.slug = child.parent_slug
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = excluded.department;

with product_categories(parent_slug, slug, name, sort_order, department) as (
  values
    ('local-market-vegetables', 'local-market-tomatoes', 'Tomatoes', 1, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-potatoes', 'Potatoes', 2, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-onions', 'Onions', 3, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-cabbage', 'Cabbage', 4, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-spinach', 'Spinach', 5, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-carrots', 'Carrots', 6, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-beetroot', 'Beetroot', 7, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-pumpkin', 'Pumpkin', 8, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-butternut', 'Butternut', 9, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-green-peppers', 'Green Peppers', 10, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-chillies', 'Chillies', 11, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-lettuce', 'Lettuce', 12, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-cucumber', 'Cucumber', 13, 'gardens_local_market'::department),
    ('local-market-vegetables', 'local-market-sweet-potatoes', 'Sweet Potatoes', 14, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-apples', 'Apples', 1, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-bananas', 'Bananas', 2, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-oranges', 'Oranges', 3, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-mangoes', 'Mangoes', 4, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-grapes', 'Grapes', 5, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-lemons', 'Lemons', 6, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-pawpaw', 'Pawpaw', 7, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-pears', 'Pears', 8, 'gardens_local_market'::department),
    ('local-market-fruit', 'local-market-avocados', 'Avocados', 9, 'gardens_local_market'::department)
)
insert into public.categories (slug, name, sort_order, is_active, parent_id, department)
select child.slug, child.name, child.sort_order, true, parent.id, child.department
from product_categories child
join public.categories parent on parent.slug = child.parent_slug
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = excluded.parent_id,
    department = excluded.department;

alter table public.products
  add column if not exists local_market_category_id uuid references public.categories(id),
  add column if not exists market_bundle_type text,
  add column if not exists market_bundle_value numeric(10, 3),
  add column if not exists market_bundle_unit text;

alter table public.products
  drop constraint if exists products_market_bundle_type_check,
  add constraint products_market_bundle_type_check
    check (market_bundle_type is null or market_bundle_type in ('single', 'weight', 'count')),
  drop constraint if exists products_local_market_listing_shape_check,
  add constraint products_local_market_listing_shape_check check (
    (
      local_market_category_id is null
      and market_bundle_type is null
      and market_bundle_value is null
      and market_bundle_unit is null
    )
    or (
      local_market_category_id is not null
      and market_bundle_type is not null
      and (
        (market_bundle_type = 'single' and market_bundle_value is null and market_bundle_unit is null)
        or (
          market_bundle_type = 'weight'
          and market_bundle_value is not null
          and market_bundle_value > 0
          and market_bundle_unit is not null
          and market_bundle_unit in ('g', 'kg')
        )
        or (
          market_bundle_type = 'count'
          and market_bundle_value is not null
          and market_bundle_value > 0
          and market_bundle_value = trunc(market_bundle_value)
          and market_bundle_unit is not null
          and market_bundle_unit in ('pieces', 'bunches', 'bags', 'bundles')
        )
      )
    )
  );

create index if not exists products_local_market_category_idx
  on public.products (local_market_category_id)
  where deleted_at is null and local_market_category_id is not null;

create or replace function public.save_vendor_menu_item(
  p_product_id uuid,
  p_vendor_id uuid,
  p_product jsonb,
  p_groups jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_product_id uuid;
begin
  if p_product_id is null then
    insert into public.products(
      vendor_id, name, description, menu_category, price_cents, is_available,
      ready_now, track_stock, stock_count, low_stock_threshold, prep_minutes,
      available_for_delivery, available_for_collection, local_market_category_id,
      market_bundle_type, market_bundle_value, market_bundle_unit
    )
    values (
      p_vendor_id,
      p_product->>'name',
      nullif(p_product->>'description', ''),
      p_product->>'menu_category',
      (p_product->>'price_cents')::int,
      (p_product->>'is_available')::boolean,
      (p_product->>'ready_now')::boolean,
      (p_product->>'track_stock')::boolean,
      nullif(p_product->>'stock_count', '')::int,
      nullif(p_product->>'low_stock_threshold', '')::int,
      nullif(p_product->>'prep_minutes', '')::int,
      coalesce((p_product->>'available_for_delivery')::boolean, true),
      coalesce((p_product->>'available_for_collection')::boolean, true),
      nullif(p_product->>'local_market_category_id', '')::uuid,
      nullif(p_product->>'market_bundle_type', ''),
      nullif(p_product->>'market_bundle_value', '')::numeric,
      nullif(p_product->>'market_bundle_unit', '')
    )
    returning id into v_product_id;
  else
    update public.products set
      name = p_product->>'name',
      description = nullif(p_product->>'description', ''),
      menu_category = p_product->>'menu_category',
      price_cents = (p_product->>'price_cents')::int,
      is_available = (p_product->>'is_available')::boolean,
      ready_now = (p_product->>'ready_now')::boolean,
      track_stock = (p_product->>'track_stock')::boolean,
      stock_count = nullif(p_product->>'stock_count', '')::int,
      low_stock_threshold = nullif(p_product->>'low_stock_threshold', '')::int,
      prep_minutes = nullif(p_product->>'prep_minutes', '')::int,
      available_for_delivery = coalesce((p_product->>'available_for_delivery')::boolean, true),
      available_for_collection = coalesce((p_product->>'available_for_collection')::boolean, true),
      local_market_category_id = nullif(p_product->>'local_market_category_id', '')::uuid,
      market_bundle_type = nullif(p_product->>'market_bundle_type', ''),
      market_bundle_value = nullif(p_product->>'market_bundle_value', '')::numeric,
      market_bundle_unit = nullif(p_product->>'market_bundle_unit', '')
    where id = p_product_id and vendor_id = p_vendor_id and deleted_at is null
    returning id into v_product_id;
    if v_product_id is null then raise exception 'product_not_found'; end if;
  end if;

  perform public.replace_product_option_groups(v_product_id, p_vendor_id, p_groups);
  return v_product_id;
end
$$;

revoke all on function public.save_vendor_menu_item(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_vendor_menu_item(uuid, uuid, jsonb, jsonb) to service_role;
