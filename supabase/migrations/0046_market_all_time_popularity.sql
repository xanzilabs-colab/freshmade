create or replace function public.market_popular_products(p_product_ids uuid[])
returns table(product_id uuid, order_count bigint)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select oi.product_id, sum(oi.quantity)::bigint as order_count
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.vendors v on v.id = o.vendor_id
  where oi.product_id = any(coalesce(p_product_ids, array[]::uuid[]))
    and o.status in ('delivered', 'collected')
    and not v.is_demo
  group by oi.product_id
  order by sum(oi.quantity) desc, oi.product_id;
$$;

create index if not exists order_items_product_order_idx
  on public.order_items(product_id, order_id) include (quantity);
