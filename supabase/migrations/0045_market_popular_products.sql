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
    and o.created_at >= now() - interval '30 days'
  group by oi.product_id
  order by sum(oi.quantity) desc, oi.product_id;
$$;

create index if not exists orders_completed_recent_idx
  on public.orders(created_at desc, vendor_id)
  where status in ('delivered', 'collected');

revoke all on function public.market_popular_products(uuid[]) from public, anon, authenticated;
grant execute on function public.market_popular_products(uuid[]) to service_role;
