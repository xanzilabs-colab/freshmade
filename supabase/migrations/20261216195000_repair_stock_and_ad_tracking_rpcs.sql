create or replace function public.update_vendor_stock(
  p_vendor_id uuid,
  p_items jsonb
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  vendor_row public.vendors%rowtype;
  item record;
  product_count integer;
  item_count integer;
  v_updated_at timestamptz := clock_timestamp();
begin
  select * into vendor_row
  from public.vendors as vendor
  where vendor.id = p_vendor_id
  for update;
  if not found or not public.vendor_requires_daily_stock(vendor_row.id, vendor_row.category_id) then
    raise exception 'daily_stock_vendor_required';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'daily_stock_products_required';
  end if;

  select count(*) into product_count
  from public.products as product
  where product.vendor_id = p_vendor_id and product.deleted_at is null;
  select count(distinct entry.value->>'product_id') into item_count
  from jsonb_array_elements(p_items) as entry(value);
  if product_count = 0 or item_count <> product_count or jsonb_array_length(p_items) <> product_count then
    raise exception 'daily_stock_update_incomplete';
  end if;

  perform set_config('freshmade.vendor_stock_update', 'on', true);
  for item in
    select
      (entry.value->>'product_id')::uuid as product_id,
      (entry.value->>'stock_count')::integer as stock_count
    from jsonb_array_elements(p_items) as entry(value)
  loop
    if item.stock_count is null or item.stock_count < 0 or item.stock_count > 10000 then
      raise exception 'invalid_daily_stock_count';
    end if;
    update public.products as product
    set track_stock = true,
        stock_count = item.stock_count,
        low_stock_threshold = coalesce(product.low_stock_threshold, 5),
        is_available = item.stock_count > 0
    where product.id = item.product_id
      and product.vendor_id = p_vendor_id
      and product.deleted_at is null;
    if not found then
      raise exception 'invalid_daily_stock_product';
    end if;
  end loop;
  perform set_config('freshmade.vendor_stock_update', 'off', true);

  update public.vendors as vendor
  set last_stock_update_timestamp = v_updated_at,
      is_checked_in = case
        when vendor.last_stock_update_timestamp is null
          or (vendor.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            <> (v_updated_at at time zone 'Africa/Johannesburg')::date
          then false
        else vendor.is_checked_in
      end,
      checked_in_at = case
        when vendor.last_stock_update_timestamp is null
          or (vendor.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            <> (v_updated_at at time zone 'Africa/Johannesburg')::date
          then null
        else vendor.checked_in_at
      end
  where vendor.id = p_vendor_id;

  return v_updated_at;
end;
$$;

revoke all on function public.update_vendor_stock(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_vendor_stock(uuid, jsonb) to service_role;

create or replace function public.increment_ad_campaign_tracking(p_campaign uuid, p_column text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected_rows integer;
begin
  if p_column not in ('impressions_count', 'clicks_count') then
    raise exception 'invalid_tracking_column';
  end if;
  update public.ad_campaigns
  set impressions_count = case when p_column = 'impressions_count' then impressions_count + 1 else impressions_count end,
      clicks_count = case when p_column = 'clicks_count' then clicks_count + 1 else clicks_count end
  where id = p_campaign
    and status = 'active'
    and starts_at <= now()
    and expires_at > now();
  get diagnostics affected_rows = row_count;
  return affected_rows > 0;
end;
$$;

revoke all on function public.increment_ad_campaign_tracking(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_ad_campaign_tracking(uuid, text) to service_role;
