insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
values ('livestock', 'Live Stock', null, 11, true, null)
on conflict (slug) do update
set name = excluded.name,
    emoji = null,
    sort_order = excluded.sort_order,
    is_active = true,
    parent_id = null;

with livestock_subcategories(slug, name, is_active, sort_order) as (
  values
    ('live-chicken', 'Live Chicken', true, 1),
    ('cow', 'Cow', false, 2),
    ('lamb-sheep', 'Lamb/Sheep', false, 3),
    ('goat', 'Goat', false, 4)
)
insert into public.categories (slug, name, emoji, sort_order, is_active, parent_id)
select child.slug, child.name, null, child.sort_order, child.is_active, parent.id
from livestock_subcategories child
cross join public.categories parent
where parent.slug = 'livestock'
on conflict (slug) do update
set name = excluded.name,
    emoji = null,
    sort_order = excluded.sort_order,
    is_active = excluded.is_active,
    parent_id = excluded.parent_id;

alter table public.vendors
  add column if not exists max_livestock_per_order integer,
  add column if not exists last_stock_update_timestamp timestamptz;

alter table public.vendors
  drop constraint if exists vendors_max_livestock_per_order_check;

alter table public.vendors
  add constraint vendors_max_livestock_per_order_check
  check (max_livestock_per_order is null or max_livestock_per_order > 0);

alter table public.orders
  add column if not exists is_livestock_order boolean not null default false;

alter table public.driver_profiles
  add column if not exists is_livestock_courier boolean not null default false;

alter table public.driver_profiles
  drop constraint if exists driver_profiles_vehicle_type_check;

alter table public.driver_profiles
  add constraint driver_profiles_vehicle_type_check
  check (vehicle_type in ('car', 'bike', 'van'));

alter table public.driver_profiles
  drop constraint if exists driver_profiles_livestock_van_check;

alter table public.driver_profiles
  add constraint driver_profiles_livestock_van_check
  check (not is_livestock_courier or vehicle_type = 'van');

alter table public.driver_applications
  add column if not exists is_livestock_courier boolean not null default false;

alter table public.driver_applications
  drop constraint if exists driver_applications_vehicle_type_check;

alter table public.driver_applications
  add constraint driver_applications_vehicle_type_check
  check (vehicle_type in ('car', 'bike', 'van'));

alter table public.driver_applications
  drop constraint if exists driver_applications_livestock_van_check;

alter table public.driver_applications
  add constraint driver_applications_livestock_van_check
  check (not is_livestock_courier or vehicle_type = 'van');

update public.vendors vendor
set category_id = live_chicken.id,
    accepts_delivery = true,
    accepts_collection = true
from public.categories old_category
join public.categories live_chicken on live_chicken.slug = 'live-chicken'
where vendor.category_id = old_category.id
  and old_category.slug = 'livestock';

update public.vendors vendor
set accepts_delivery = true,
    accepts_collection = true
from public.categories category
left join public.categories parent on parent.id = category.parent_id
where vendor.category_id = category.id
  and (category.slug = 'livestock' or parent.slug = 'livestock');

create or replace function public.category_is_livestock(p_category_id uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.categories category
    left join public.categories parent on parent.id = category.parent_id
    where category.id = p_category_id
      and (category.slug = 'livestock' or parent.slug = 'livestock')
  );
$$;

revoke all on function public.category_is_livestock(uuid) from public, anon, authenticated;
grant execute on function public.category_is_livestock(uuid) to service_role;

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
      and vendor.status = 'active'
      and vendor.is_checked_in
      and (
        not public.category_is_livestock(vendor.category_id)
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

create or replace function public.enforce_livestock_vendor_rules()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if public.category_is_livestock(new.category_id) then
    new.accepts_delivery := true;
    new.accepts_collection := true;
    if new.is_checked_in and (
      new.last_stock_update_timestamp is null
      or (new.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
        <> (now() at time zone 'Africa/Johannesburg')::date
    ) then
      if tg_op = 'UPDATE' then
        if old.is_checked_in and old.category_id is distinct from new.category_id then
          new.is_checked_in := false;
          new.checked_in_at := null;
        else
          raise exception 'livestock_stock_update_required';
        end if;
      else
        raise exception 'livestock_stock_update_required';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger vendors_enforce_livestock_rules
before insert or update of category_id, accepts_delivery, accepts_collection, is_checked_in, last_stock_update_timestamp
on public.vendors
for each row execute function public.enforce_livestock_vendor_rules();

create or replace function public.invalidate_livestock_stock_on_product_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  old_vendor_id uuid;
begin
  if current_setting('freshmade.livestock_stock_update', true) = 'on' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.vendor_id is distinct from new.vendor_id then
      old_vendor_id := old.vendor_id;
      update public.vendors
      set last_stock_update_timestamp = null,
          is_checked_in = false,
          checked_in_at = null
      where id = old_vendor_id
        and public.category_is_livestock(category_id);
    end if;
    if old.deleted_at is distinct from new.deleted_at
      or (
        new.deleted_at is null
        and (
          old.vendor_id is distinct from new.vendor_id
          or old.track_stock is distinct from new.track_stock
          or old.stock_count is distinct from new.stock_count
        )
      ) then
      update public.vendors
      set last_stock_update_timestamp = null,
          is_checked_in = false,
          checked_in_at = null
      where id = new.vendor_id
        and public.category_is_livestock(category_id);
    end if;
  elsif new.deleted_at is null then
    update public.vendors
    set last_stock_update_timestamp = null,
        is_checked_in = false,
        checked_in_at = null
    where id = new.vendor_id
      and public.category_is_livestock(category_id);
  end if;
  return new;
end;
$$;

create trigger products_invalidate_livestock_stock
after insert or update of vendor_id, deleted_at, track_stock, stock_count
on public.products
for each row execute function public.invalidate_livestock_stock_on_product_change();

create or replace function public.update_livestock_stock(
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
  if not found or not public.category_is_livestock(vendor_row.category_id) then
    raise exception 'livestock_vendor_required';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'livestock_products_required';
  end if;

  select count(*) into product_count
  from public.products
  where vendor_id = p_vendor_id and deleted_at is null;
  select count(distinct value->>'product_id') into item_count
  from jsonb_array_elements(p_items);
  if product_count = 0 or item_count <> product_count or jsonb_array_length(p_items) <> product_count then
    raise exception 'livestock_stock_update_incomplete';
  end if;

  perform set_config('freshmade.livestock_stock_update', 'on', true);
  for item in
    select
      (value->>'product_id')::uuid as product_id,
      (value->>'stock_count')::integer as stock_count
    from jsonb_array_elements(p_items)
  loop
    if item.stock_count is null or item.stock_count < 0 or item.stock_count > 10000 then
      raise exception 'invalid_livestock_stock_count';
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
      raise exception 'invalid_livestock_product';
    end if;
  end loop;
  perform set_config('freshmade.livestock_stock_update', 'off', true);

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

revoke all on function public.update_livestock_stock(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_livestock_stock(uuid, jsonb) to service_role;

create or replace function public.set_livestock_order_flag()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  select public.category_is_livestock(vendor.category_id)
  into new.is_livestock_order
  from public.vendors vendor
  where vendor.id = new.vendor_id;
  if not found then
    raise exception 'order_vendor_not_found';
  end if;
  return new;
end;
$$;

create trigger orders_set_livestock_order_flag
before insert or update of vendor_id
on public.orders
for each row execute function public.set_livestock_order_flag();

update public.orders order_row
set is_livestock_order = true
from public.vendors vendor
where order_row.vendor_id = vendor.id
  and public.category_is_livestock(vendor.category_id);

create index orders_livestock_board_idx
  on public.orders(status, created_at)
  where is_livestock_order and driver_id is null;

create or replace function public.enforce_livestock_order_cap()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  order_row public.orders%rowtype;
  order_cap integer;
  requested_count integer;
begin
  select * into order_row
  from public.orders
  where id = new.order_id;
  if not found or not order_row.is_livestock_order then
    return new;
  end if;

  select max_livestock_per_order into order_cap
  from public.vendors
  where id = order_row.vendor_id;
  if order_cap is null then
    return new;
  end if;

  select coalesce(sum(quantity), 0)::integer into requested_count
  from public.order_items
  where order_id = new.order_id
    and (tg_op <> 'UPDATE' or id <> new.id);
  requested_count := requested_count + new.quantity;
  if requested_count > order_cap then
    raise exception 'livestock_order_limit:%', order_cap;
  end if;
  return new;
end;
$$;

create trigger order_items_enforce_livestock_cap
before insert or update of quantity, order_id
on public.order_items
for each row execute function public.enforce_livestock_order_cap();

create or replace function public.claim_delivery_order(
  p_order_id uuid,
  p_driver_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  driver_row public.driver_profiles%rowtype;
  order_row public.orders%rowtype;
  active_order_exists boolean;
begin
  select * into driver_row
  from public.driver_profiles
  where user_id = p_driver_id
  for update;
  if not found then
    raise exception 'driver_not_found';
  end if;

  select * into order_row
  from public.orders
  where id = p_order_id
  for update;
  if not found
    or order_row.driver_id is not null
    or order_row.fulfilment <> 'delivery'
    or order_row.status not in ('preparing', 'ready')
    or order_row.is_demo is distinct from driver_row.is_demo then
    raise exception 'delivery_unavailable';
  end if;

  if order_row.is_livestock_order
    and (not driver_row.is_livestock_courier or driver_row.vehicle_type <> 'van') then
    raise exception 'livestock_van_required';
  end if;

  select exists (
    select 1
    from public.orders active_order
    where active_order.driver_id = p_driver_id
      and active_order.id <> p_order_id
      and active_order.status in ('preparing', 'ready', 'picked_up', 'out_for_delivery')
      and (active_order.is_livestock_order or order_row.is_livestock_order)
  ) into active_order_exists;
  if active_order_exists then
    raise exception 'livestock_direct_delivery_only';
  end if;

  update public.orders
  set driver_id = p_driver_id,
      driver_claimed_at = now()
  where id = p_order_id
  returning * into order_row;
  return to_jsonb(order_row);
end;
$$;

revoke all on function public.claim_delivery_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_delivery_order(uuid, uuid) to service_role;

create or replace function public.review_driver_application(
  p_application_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_admin_note text,
  p_is_livestock_courier boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application_row public.driver_applications%rowtype;
  selected_vehicle text;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid driver application decision.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_admin_id and role = 'admin') then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select * into application_row
  from public.driver_applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'Driver application not found.' using errcode = 'P0002';
  end if;
  if application_row.status <> 'pending' then
    raise exception 'Driver application is no longer pending.' using errcode = '55000';
  end if;

  selected_vehicle := case when p_is_livestock_courier then 'van' else application_row.vehicle_type end;

  if p_decision = 'approve' then
    update public.profiles
    set role = 'driver',
        full_name = application_row.full_name,
        phone_e164 = application_row.phone_e164,
        phone_verified = true,
        is_guest = false
    where id = application_row.user_id
      and role = 'customer';
    if not found then
      raise exception 'Applicant is no longer eligible for driver approval.' using errcode = '55000';
    end if;

    insert into public.driver_profiles(user_id, display_name, vehicle_type, is_livestock_courier)
    values (application_row.user_id, application_row.full_name, selected_vehicle, p_is_livestock_courier)
    on conflict (user_id) do update
      set display_name = excluded.display_name,
          vehicle_type = excluded.vehicle_type,
          is_livestock_courier = excluded.is_livestock_courier;
  end if;

  update public.driver_applications
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      vehicle_type = selected_vehicle,
      is_livestock_courier = p_is_livestock_courier,
      admin_note = nullif(left(coalesce(p_admin_note, ''), 500), ''),
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_application_id;
end;
$$;

revoke all on function public.review_driver_application(uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.review_driver_application(uuid, uuid, text, text, boolean) to service_role;
revoke all on function public.review_driver_application(uuid, uuid, text, text) from public, anon, authenticated, service_role;
