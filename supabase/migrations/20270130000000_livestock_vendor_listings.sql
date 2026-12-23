with livestock_subcategories(slug, name, sort_order) as (
  values
    ('live-chicken', 'Live Chickens', 1),
    ('goat', 'Goats', 2),
    ('sheep', 'Sheep', 3)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id, department)
select child.slug, child.name, null, child.sort_order, true, parent.id, parent.department
from livestock_subcategories child
join public.categories parent on parent.slug = 'livestock'
on conflict (slug) do update
set name = excluded.name,
    emoji = null,
    sort_order = excluded.sort_order,
    is_active = true,bi
    parent_id = excluded.parent_id,
    department = excluded.department;

update public.categories
set is_active = false
where slug in ('cow', 'lamb-sheep');

alter table public.products
  add column if not exists livestock_category_id uuid references public.categories(id),
  add column if not exists livestock_color text;

alter table public.products
  drop constraint if exists products_livestock_color_check,
  add constraint products_livestock_color_check
    check (livestock_color is null or livestock_color in ('white', 'brown')),
  drop constraint if exists products_local_market_listing_shape_check,
  add constraint products_local_market_listing_shape_check check (
    (
      local_market_category_id is null
      and livestock_category_id is null
      and livestock_color is null
      and market_bundle_type is null
      and market_bundle_value is null
      and market_bundle_unit is null
    )
    or (
      (local_market_category_id is not null) <> (livestock_category_id is not null)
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
      and (livestock_category_id is not null or livestock_color is null)
      and (livestock_category_id is null or catalogue_product_id is null)
    )
  );

create index if not exists products_livestock_category_idx
  on public.products (livestock_category_id)
  where deleted_at is null and livestock_category_id is not null;

create or replace function public.validate_livestock_product_listing()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_category_slug text;
  v_parent_slug text;
begin
  if new.livestock_category_id is null then
    return new;
  end if;

  select category.slug, parent.slug
  into v_category_slug, v_parent_slug
  from public.categories category
  left join public.categories parent on parent.id = category.parent_id
  where category.id = new.livestock_category_id;

  if v_parent_slug is distinct from 'livestock' or v_category_slug not in ('live-chicken', 'goat', 'sheep') then
    raise exception 'invalid_livestock_category';
  end if;
  if v_category_slug = 'live-chicken' and new.livestock_color is null then
    raise exception 'livestock_chicken_color_required';
  end if;
  if v_category_slug <> 'live-chicken' and new.livestock_color is not null then
    raise exception 'livestock_color_not_applicable';
  end if;
  return new;
end;
$$;

drop trigger if exists products_validate_livestock_listing on public.products;
create trigger products_validate_livestock_listing
before insert or update of livestock_category_id, livestock_color
on public.products
for each row execute function public.validate_livestock_product_listing();

create or replace function public.invalidate_daily_stock_on_listing_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if current_setting('freshmade.vendor_stock_update', true) = 'on'
    or current_setting('freshmade.livestock_stock_update', true) = 'on' then
    return new;
  end if;

  if old.livestock_category_id is distinct from new.livestock_category_id
    or old.livestock_color is distinct from new.livestock_color
    or old.market_bundle_type is distinct from new.market_bundle_type
    or old.market_bundle_value is distinct from new.market_bundle_value
    or old.market_bundle_unit is distinct from new.market_bundle_unit then
    update public.vendors
    set last_stock_update_timestamp = null,
        is_checked_in = false,
        checked_in_at = null
    where id = new.vendor_id
      and public.vendor_requires_daily_stock(new.vendor_id, category_id);
  end if;
  return new;
end;
$$;

drop trigger if exists products_invalidate_daily_stock_on_listing_change on public.products;
create trigger products_invalidate_daily_stock_on_listing_change
after update of livestock_category_id, livestock_color, market_bundle_type, market_bundle_value, market_bundle_unit
on public.products
for each row execute function public.invalidate_daily_stock_on_listing_change();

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
      livestock_category_id, livestock_color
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
      nullif(p_product->>'livestock_color', '')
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
      livestock_color = nullif(p_product->>'livestock_color', '')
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

create or replace function public.submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  approval_started_at timestamptz := now();
begin
  if not exists (
    select 1 from public.vendors vendor
    where vendor.id = p_vendor and vendor.status::text = 'draft'
      and (
        coalesce(vendor.is_demo, false)
        or (
          vendor.agreed_to_vendor_terms
          and vendor.agreed_to_food_safety
          and vendor.legal_signature_timestamp is not null
        )
      )
  ) then
    if exists (select 1 from public.vendors vendor where vendor.id = p_vendor and vendor.status::text = 'draft') then
      raise exception 'vendor_legal_agreements_required';
    end if;
    raise exception 'vendor_not_draft';
  end if;

  if not exists (
    select 1 from public.vendors vendor
    join public.vendor_private private_details on private_details.vendor_id = vendor.id
    where vendor.id = p_vendor and vendor.status::text = 'draft'
      and private_details.location_confirmed_at is not null
      and private_details.bank_name is not null and private_details.account_type is not null
      and private_details.account_holder is not null and private_details.account_number_enc is not null
      and private_details.branch_code is not null and private_details.id_doc_path is not null
      and private_details.selfie_path is not null and private_details.bank_proof_path is not null
  ) or not exists (
    select 1 from public.vendor_hours where vendor_id = p_vendor
  ) or not exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and (
        (
          public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
          and exists (
            select 1 from public.products product
            where product.vendor_id = vendor.id
              and product.deleted_at is null
              and product.is_available
              and (
                product.catalogue_product_id is not null
                or (
                  (product.local_market_category_id is not null or product.livestock_category_id is not null)
                  and exists (
                    select 1 from public.product_images image where image.product_id = product.id
                  )
                )
              )
          )
        )
        or (
          not public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
          and exists (
            select 1
            from public.products product
            join public.product_images image on image.product_id = product.id
            where product.vendor_id = vendor.id
              and product.deleted_at is null
              and product.is_available
          )
        )
      )
  ) then
    raise exception 'setup_incomplete';
  end if;

  update public.vendors
  set status = 'proxy_approved',
      is_checked_in = false,
      checked_in_at = null,
      proxy_approved_at = approval_started_at,
      status_changed_at = approval_started_at,
      status_reason = null
  where id = p_vendor and status::text = 'draft';
  if not found then raise exception 'vendor_not_draft'; end if;
  insert into public.admin_audit(actor_id, action, target, details)
  values (
    p_actor,
    'vendor_proxy_approved',
    p_vendor::text,
    jsonb_build_object('review_deadline_at', approval_started_at + interval '7 days')
  );
end;
$$;
