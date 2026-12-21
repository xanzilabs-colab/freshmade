create or replace view public.shop_products_in_zone_v2 as
select
  p.id as product_id,
  p.name,
  p.brand,
  p.size_label,
  p.image_path,
  p.price_cents,
  z.id as zone_id,
  count(distinct l.partner_id) as partner_count,
  sum(l.stock_qty) as combined_stock
from public.shop_catalogue_products p
join public.shop_catalogue_partner_products l
  on l.catalogue_product_id = p.id
join public.shop_run_partners rp
  on rp.id = l.partner_id
join public.vendors v
  on v.id = rp.vendor_id
join public.zones z
  on z.id = v.zone_id
where p.department = 'shop'
  and p.is_active
  and v.department = 'shop'
  and v.is_store_active
  and not v.orders_paused
  and l.is_available
  and l.stock_qty > 2
group by p.id, p.name, p.brand, p.size_label, p.image_path, p.price_cents, z.id
having sum(l.stock_qty) > 0;

grant select on public.shop_products_in_zone_v2 to authenticated;
