alter table public.vendors
  add column if not exists orders_paused boolean not null default false,
  add column if not exists auto_accept_volume_limit integer not null default 5,
  add column if not exists max_active_orders integer;

alter table public.vendors
  drop constraint if exists vendors_auto_accept_volume_limit_check,
  add constraint vendors_auto_accept_volume_limit_check
    check (auto_accept_volume_limit between 1 and 500),
  drop constraint if exists vendors_max_active_orders_check,
  add constraint vendors_max_active_orders_check
    check (max_active_orders is null or max_active_orders between 1 and 500);

alter table public.orders
  add column if not exists auto_accept_queued boolean not null default false;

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

create or replace function public.enforce_vendor_order_capacity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  shop public.vendors%rowtype;
  active_orders integer;
begin
  if new.status::text not in ('pending_payment', 'awaiting_vendor') then
    return new;
  end if;

  select * into shop from public.vendors where id = new.vendor_id for update;
  if not found then raise exception 'vendor_closed:%', new.vendor_id; end if;
  if shop.orders_paused then raise exception 'orders_paused:%', new.vendor_id; end if;

  select count(*) into active_orders
  from public.orders existing_order
  where existing_order.vendor_id = new.vendor_id
    and existing_order.status::text in ('pending_payment', 'awaiting_vendor', 'preparing');

  if shop.max_active_orders is not null and active_orders >= shop.max_active_orders then
    raise exception 'order_capacity_reached:%', new.vendor_id;
  end if;
  if not public.vendor_business_open_now(new.vendor_id) then raise exception 'vendor_closed:%', new.vendor_id; end if;
  return new;
end;
$$;

drop trigger if exists orders_enforce_vendor_capacity on public.orders;
create trigger orders_enforce_vendor_capacity
before insert on public.orders
for each row execute function public.enforce_vendor_order_capacity();

create or replace function public.auto_accept_vendor_order(p_order uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  current_order public.orders%rowtype;
  shop public.vendors%rowtype;
  active_orders integer;
  preparing_orders integer;
  effective_prep integer;
  next_status public.order_status;
  pin_bytes bytea;
begin
  select * into current_order from public.orders where id = p_order for update;
  if not found then raise exception 'order_not_found'; end if;
  if current_order.status <> 'awaiting_vendor' then
    return jsonb_build_object('accepted', false, 'status', current_order.status::text);
  end if;

  select * into shop from public.vendors where id = current_order.vendor_id for update;
  if not found then raise exception 'vendor_not_found'; end if;
  if coalesce(shop.is_demo, false) or not shop.auto_accept or shop.orders_paused or not public.vendor_business_open_now(shop.id) then
    return jsonb_build_object('accepted', false, 'status', current_order.status::text);
  end if;

  select count(*) into active_orders
  from public.orders active_order
  where active_order.vendor_id = shop.id
    and active_order.status::text in ('pending_payment', 'awaiting_vendor', 'preparing');

  select count(*) into preparing_orders
  from public.orders active_order
  where active_order.vendor_id = shop.id
    and active_order.status = 'preparing';

  if preparing_orders >= shop.auto_accept_volume_limit
    or (shop.max_active_orders is not null and active_orders > shop.max_active_orders) then
    update public.orders set auto_accept_queued = true where id = current_order.id;
    return jsonb_build_object('accepted', false, 'status', current_order.status::text);
  end if;

  effective_prep := greatest(0, coalesce(current_order.prep_minutes, shop.default_prep_minutes));
  next_status := case when current_order.is_immediate then 'ready'::public.order_status else 'preparing'::public.order_status end;
  update public.orders
  set status = next_status,
      accepted_at = now(),
      ready_eta = case when next_status = 'ready' then now() else now() + make_interval(mins => effective_prep) end,
      ready_at = case when next_status = 'ready' then now() else null end,
      auto_accept_queued = false
  where id = current_order.id;

  insert into public.order_events(order_id, actor_role, from_status, to_status, note)
  values (
    current_order.id, 'system', 'awaiting_vendor', next_status,
    case when next_status = 'ready' then 'automatically accepted and ready' else 'automatically accepted' end
  );

  if next_status = 'ready' then
    if current_order.fulfilment = 'delivery' then
      pin_bytes := extensions.gen_random_bytes(4);
      insert into public.order_pins(order_id, kind, pin)
      values (
        current_order.id, 'pickup',
        lpad((((get_byte(pin_bytes, 0)::bigint << 24)
          + (get_byte(pin_bytes, 1)::bigint << 16)
          + (get_byte(pin_bytes, 2)::bigint << 8)
          + get_byte(pin_bytes, 3)::bigint) % 1000000)::text, 6, '0')
      );
    end if;
    pin_bytes := extensions.gen_random_bytes(4);
    insert into public.order_pins(order_id, kind, pin)
    values (
      current_order.id, 'customer',
      lpad((((get_byte(pin_bytes, 0)::bigint << 24)
        + (get_byte(pin_bytes, 1)::bigint << 16)
        + (get_byte(pin_bytes, 2)::bigint << 8)
        + get_byte(pin_bytes, 3)::bigint) % 1000000)::text, 6, '0')
    );
  end if;

  return jsonb_build_object('accepted', true, 'status', next_status::text);
end;
$$;
revoke all on function public.auto_accept_vendor_order(uuid) from public, anon, authenticated;
grant execute on function public.auto_accept_vendor_order(uuid) to service_role;
