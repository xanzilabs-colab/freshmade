alter table public.shop_visibility_bookings
  add column if not exists product_id uuid references public.products(id) on delete set null;

create index if not exists shop_visibility_bookings_product_idx
  on public.shop_visibility_bookings (product_id)
  where product_id is not null;

create or replace function public.purchase_shop_visibility_with_product(
  p_vendor uuid,
  p_duration_days integer,
  p_product_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid;
begin
  if p_product_id is null or not exists (
    select 1
    from public.products product
    where product.id = p_product_id
      and product.vendor_id = p_vendor
      and product.deleted_at is null
      and product.is_available
      and (not product.track_stock or coalesce(product.stock_count, 0) > 0)
  ) then
    raise exception 'shop_visibility_product_unavailable';
  end if;

  v_booking_id := public.purchase_shop_visibility_with_earnings(
    p_vendor,
    'sponsored_product',
    p_duration_days
  );

  update public.shop_visibility_bookings
  set product_id = p_product_id
  where id = v_booking_id
    and vendor_id = p_vendor
    and type = 'sponsored_product';

  if not found then
    raise exception 'shop_visibility_booking_missing';
  end if;

  return v_booking_id;
end;
$$;

revoke all on function public.purchase_shop_visibility_with_product(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.purchase_shop_visibility_with_product(uuid, integer, uuid) to service_role;
