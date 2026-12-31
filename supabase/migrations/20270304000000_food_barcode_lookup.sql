begin;

alter table public.barcode_cache
  drop constraint if exists barcode_cache_source_check,
  add constraint barcode_cache_source_check
    check (source in ('upcitemdb', 'open-products-facts', 'open-food-facts'));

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
      vendor_id, name, description, menu_category, subcategory_id, price_cents, is_available,
      ready_now, track_stock, stock_count, low_stock_threshold, prep_minutes,
      available_for_delivery, available_for_collection, local_market_category_id,
      market_bundle_type, market_bundle_value, market_bundle_unit,
      livestock_category_id, livestock_color, barcode, attributes
    )
    values (
      p_vendor_id,
      p_product->>'name',
      nullif(p_product->>'description', ''),
      p_product->>'menu_category',
      nullif(p_product->>'subcategory_id', '')::uuid,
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
      nullif(p_product->>'market_bundle_unit', ''),
      nullif(p_product->>'livestock_category_id', '')::uuid,
      nullif(p_product->>'livestock_color', ''),
      nullif(p_product->>'barcode', ''),
      coalesce(p_product->'attributes', '{}'::jsonb)
    )
    returning id into v_product_id;
  else
    update public.products set
      name = p_product->>'name',
      description = nullif(p_product->>'description', ''),
      menu_category = p_product->>'menu_category',
      subcategory_id = case
        when p_product ? 'subcategory_id' then nullif(p_product->>'subcategory_id', '')::uuid
        else subcategory_id
      end,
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
      market_bundle_unit = nullif(p_product->>'market_bundle_unit', ''),
      livestock_category_id = nullif(p_product->>'livestock_category_id', '')::uuid,
      livestock_color = nullif(p_product->>'livestock_color', ''),
      barcode = case when p_product ? 'barcode' then nullif(p_product->>'barcode', '') else barcode end,
      attributes = case
        when p_product ? 'attributes' then coalesce(attributes, '{}'::jsonb) || coalesce(p_product->'attributes', '{}'::jsonb)
        else attributes
      end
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

notify pgrst, 'reload schema';
commit;
