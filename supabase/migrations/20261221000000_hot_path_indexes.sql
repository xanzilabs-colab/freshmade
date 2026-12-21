create index if not exists idx_scpp_catalogue_product_id
  on public.shop_catalogue_partner_products (catalogue_product_id);

create index if not exists idx_scpp_partner_id
  on public.shop_catalogue_partner_products (partner_id);

create index if not exists idx_srp_vendor_id
  on public.shop_run_partners (vendor_id);

create index if not exists idx_orders_customer_id
  on public.orders (customer_id);
