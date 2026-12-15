create or replace function public.vendor_requires_daily_stock(
  p_vendor_id uuid,
  p_primary_category_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with category_ids as (
    select p_primary_category_id as id where p_primary_category_id is not null
    union
    select assignment.category_id
    from public.vendor_category_assignments assignment
    where assignment.vendor_id = p_vendor_id
  )
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor_id
      and not exists (
        select 1
        from category_ids selected
        join public.categories category on category.id = selected.id
        left join public.categories parent on parent.id = category.parent_id
        where category.slug in (
          'shisanyama-braai',
          'street-food-kotas',
          'traditional-plates',
          'offal-walkaways',
          'bakeries-cafes',
          'desserts-ice-cream',
          'restaurants-fast-food'
        )
        or parent.slug in (
          'shisanyama-braai',
          'street-food-kotas',
          'traditional-plates',
          'offal-walkaways',
          'bakeries-cafes',
          'desserts-ice-cream',
          'restaurants-fast-food'
        )
      )
  );
$$;

revoke all on function public.vendor_requires_daily_stock(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vendor_requires_daily_stock(uuid, uuid) to service_role;

create or replace function public.enforce_livestock_vendor_rules()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.category_is_livestock(new.category_id) then
    new.accepts_delivery := true;
    new.accepts_collection := true;
  end if;

  if tg_op = 'UPDATE'
    and old.category_id is distinct from new.category_id
    and public.vendor_requires_daily_stock(new.id, new.category_id) then
    new.last_stock_update_timestamp := null;
    new.is_checked_in := false;
    new.checked_in_at := null;
  end if;

  if public.vendor_requires_daily_stock(new.id, new.category_id)
    and new.is_checked_in
    and (
      new.last_stock_update_timestamp is null
      or (new.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
        <> (now() at time zone 'Africa/Johannesburg')::date
    )
  then
    if tg_op = 'UPDATE' and old.is_checked_in and old.category_id is distinct from new.category_id then
      new.is_checked_in := false;
      new.checked_in_at := null;
    else
      raise exception 'daily_stock_update_required';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.vendor_business_open_now(p_vendor uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and (
        vendor.status::text = 'active'
        or (
          vendor.status::text = 'proxy_approved'
          and vendor.proxy_approved_at > now() - interval '7 days'
        )
      )
      and vendor.is_checked_in
      and (
        coalesce(vendor.is_demo, false)
        or (
          vendor.agreed_to_vendor_terms
          and vendor.agreed_to_food_safety
          and vendor.legal_signature_timestamp is not null
        )
      )
      and (
        not public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
        or (
          vendor.last_stock_update_timestamp is not null
          and (vendor.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            = (now() at time zone 'Africa/Johannesburg')::date
        )
      )
      and (
        not exists (select 1 from public.vendor_hours hours where hours.vendor_id = vendor.id)
        or exists (
          select 1
          from public.vendor_hours hours
          where hours.vendor_id = vendor.id
            and hours.dow = extract(dow from (now() at time zone 'Africa/Johannesburg'))::int
            and (now() at time zone 'Africa/Johannesburg')::time between hours.open_time and hours.close_time
        )
      )
  );
$$;

create or replace function public.vendor_is_open_now(p_vendor uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and vendor.is_store_active
      and vendor.subscription_ends_at >= now()
      and not vendor.orders_paused
      and public.vendor_business_open_now(vendor.id)
      and (
        vendor.max_active_orders is null
        or (
          select count(*) from public.orders active_order
          where active_order.vendor_id = vendor.id
            and active_order.status::text in ('pending_payment', 'awaiting_vendor', 'preparing')
        ) < vendor.max_active_orders
      )
  );
$$;

create or replace function public.enforce_catalogue_product_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  primary_category_id uuid;
begin
  if tg_op = 'UPDATE' then
    if old.catalogue_product_id is not null and new.catalogue_product_id is null then
      raise exception 'catalogue_product_link_required';
    end if;
  end if;

  select vendor.category_id into primary_category_id
  from public.vendors vendor
  where vendor.id = new.vendor_id;

  if new.catalogue_product_id is not null
    or public.vendor_requires_daily_stock(new.vendor_id, primary_category_id) then
    new.track_stock := true;
    new.stock_count := coalesce(new.stock_count, 0);
    if current_setting('freshmade.vendor_stock_update', true) = 'on' then
      new.is_available := new.stock_count > 0;
    elsif new.stock_count = 0 then
      new.is_available := false;
    elsif tg_op = 'UPDATE' and old.stock_count = 0 and not old.is_available then
      new.is_available := true;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists products_enforce_catalogue_stock on public.products;
create trigger products_enforce_catalogue_stock
before insert or update of vendor_id, catalogue_product_id, track_stock, stock_count
on public.products
for each row execute function public.enforce_catalogue_product_stock();

alter table public.products
  drop constraint if exists products_catalogue_stock_required;

create or replace function public.invalidate_livestock_stock_on_product_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  primary_category_id uuid;
begin
  if current_setting('freshmade.vendor_stock_update', true) = 'on'
    or current_setting('freshmade.livestock_stock_update', true) = 'on' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.vendor_id is distinct from new.vendor_id then
      select category_id into primary_category_id
      from public.vendors where id = old.vendor_id;
      if public.vendor_requires_daily_stock(old.vendor_id, primary_category_id) then
        update public.vendors
        set last_stock_update_timestamp = null,
            is_checked_in = false,
            checked_in_at = null
        where id = old.vendor_id;
      end if;
    end if;

    if old.deleted_at is distinct from new.deleted_at
      or old.vendor_id is distinct from new.vendor_id
      or old.track_stock is distinct from new.track_stock then
      select category_id into primary_category_id
      from public.vendors where id = new.vendor_id;
      if public.vendor_requires_daily_stock(new.vendor_id, primary_category_id) then
        update public.vendors
        set last_stock_update_timestamp = null,
            is_checked_in = false,
            checked_in_at = null
        where id = new.vendor_id;
      end if;
    end if;
  elsif new.deleted_at is null then
    select category_id into primary_category_id
    from public.vendors where id = new.vendor_id;
    if public.vendor_requires_daily_stock(new.vendor_id, primary_category_id) then
      update public.vendors
      set last_stock_update_timestamp = null,
          is_checked_in = false,
          checked_in_at = null
      where id = new.vendor_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists products_invalidate_livestock_stock on public.products;
create trigger products_invalidate_livestock_stock
after insert or update of vendor_id, deleted_at, track_stock
on public.products
for each row execute function public.invalidate_livestock_stock_on_product_change();

create or replace function public.invalidate_vendor_stock_on_category_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected_vendor_id uuid;
  primary_category_id uuid;
begin
  affected_vendor_id := case when tg_op = 'DELETE' then old.vendor_id else new.vendor_id end;
  select category_id into primary_category_id
  from public.vendors where id = affected_vendor_id;

  if public.vendor_requires_daily_stock(affected_vendor_id, primary_category_id) then
    update public.vendors
    set last_stock_update_timestamp = null,
        is_checked_in = false,
        checked_in_at = null
    where id = affected_vendor_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists vendor_category_assignments_invalidate_stock on public.vendor_category_assignments;
create trigger vendor_category_assignments_invalidate_stock
after insert or update or delete on public.vendor_category_assignments
for each row execute function public.invalidate_vendor_stock_on_category_assignment_change();

update public.products product
set track_stock = true,
    stock_count = coalesce(product.stock_count, 0),
    low_stock_threshold = coalesce(product.low_stock_threshold, 5),
    is_available = case when coalesce(product.stock_count, 0) = 0 then false else product.is_available end
where product.catalogue_product_id is not null
  or exists (
    select 1
    from public.vendors vendor
    where vendor.id = product.vendor_id
      and public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
  );

alter table public.products
  add constraint products_catalogue_stock_required
  check (catalogue_product_id is null or (track_stock and stock_count is not null));

drop function if exists public.add_vendor_catalogue_menu_item(uuid, uuid);

create or replace function public.add_vendor_catalogue_menu_item(
  p_vendor_id uuid,
  p_catalogue_product_id uuid,
  p_stock_count integer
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
  if p_stock_count is null or p_stock_count < 0 or p_stock_count > 10000 then
    raise exception 'invalid_catalogue_stock_count';
  end if;
  if not public.vendor_requires_daily_stock(
    p_vendor_id,
    (select category_id from public.vendors where id = p_vendor_id)
  ) then
    raise exception 'catalogue_stock_vendor_required';
  end if;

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
    is_available, ready_now, track_stock, stock_count, low_stock_threshold, prep_minutes,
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
    p_stock_count > 0,
    true,
    true,
    p_stock_count,
    5,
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

revoke all on function public.add_vendor_catalogue_menu_item(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.add_vendor_catalogue_menu_item(uuid, uuid, integer) to service_role;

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
  updated_at timestamptz := clock_timestamp();
begin
  select * into vendor_row
  from public.vendors
  where id = p_vendor_id
  for update;
  if not found or not public.vendor_requires_daily_stock(vendor_row.id, vendor_row.category_id) then
    raise exception 'daily_stock_vendor_required';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'daily_stock_products_required';
  end if;

  select count(*) into product_count
  from public.products
  where vendor_id = p_vendor_id and deleted_at is null;
  select count(distinct value->>'product_id') into item_count
  from jsonb_array_elements(p_items);
  if product_count = 0 or item_count <> product_count or jsonb_array_length(p_items) <> product_count then
    raise exception 'daily_stock_update_incomplete';
  end if;

  perform set_config('freshmade.vendor_stock_update', 'on', true);
  for item in
    select
      (value->>'product_id')::uuid as product_id,
      (value->>'stock_count')::integer as stock_count
    from jsonb_array_elements(p_items)
  loop
    if item.stock_count is null or item.stock_count < 0 or item.stock_count > 10000 then
      raise exception 'invalid_daily_stock_count';
    end if;
    update public.products
    set track_stock = true,
        stock_count = item.stock_count,
        low_stock_threshold = coalesce(low_stock_threshold, 5),
        is_available = item.stock_count > 0
    where id = item.product_id
      and vendor_id = p_vendor_id
      and deleted_at is null;
    if not found then
      raise exception 'invalid_daily_stock_product';
    end if;
  end loop;
  perform set_config('freshmade.vendor_stock_update', 'off', true);

  update public.vendors
  set last_stock_update_timestamp = updated_at,
      is_checked_in = case
        when last_stock_update_timestamp is null
          or (last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            <> (updated_at at time zone 'Africa/Johannesburg')::date
          then false
        else is_checked_in
      end,
      checked_in_at = case
        when last_stock_update_timestamp is null
          or (last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            <> (updated_at at time zone 'Africa/Johannesburg')::date
          then null
        else checked_in_at
      end
  where id = p_vendor_id;

  return updated_at;
end;
$$;

revoke all on function public.update_vendor_stock(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_vendor_stock(uuid, jsonb) to service_role;

create or replace function public.update_vendor_product_stock(
  p_vendor_id uuid,
  p_product_id uuid,
  p_stock_count integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  vendor_row public.vendors%rowtype;
begin
  select * into vendor_row
  from public.vendors
  where id = p_vendor_id
  for update;
  if not found or not public.vendor_requires_daily_stock(vendor_row.id, vendor_row.category_id) then
    raise exception 'daily_stock_vendor_required';
  end if;
  if p_stock_count is null or p_stock_count < 0 or p_stock_count > 10000 then
    raise exception 'invalid_daily_stock_count';
  end if;

  update public.products
  set track_stock = true,
      stock_count = p_stock_count,
      low_stock_threshold = coalesce(low_stock_threshold, 5)
  where id = p_product_id
    and vendor_id = p_vendor_id
    and deleted_at is null;
  if not found then
    raise exception 'invalid_daily_stock_product';
  end if;
end;
$$;

revoke all on function public.update_vendor_product_stock(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.update_vendor_product_stock(uuid, uuid, integer) to service_role;
