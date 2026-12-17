alter type public.order_status add value if not exists 'scheduled';

alter table public.orders
  add column if not exists scheduled_release_at timestamptz,
  add column if not exists scheduled_delivery_at timestamptz,
  add column if not exists scheduled_released_at timestamptz;

create index if not exists orders_scheduled_release_idx
  on public.orders(scheduled_release_at)
  where scheduled_release_at is not null;

create or replace function public.vendor_can_schedule_shop_order(p_vendor uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and vendor.department = 'shop'
      and vendor.is_store_active
      and vendor.subscription_ends_at >= now()
      and not vendor.orders_paused
      and vendor.is_checked_in
      and (
        vendor.status::text = 'active'
        or (
          vendor.status::text = 'proxy_approved'
          and vendor.proxy_approved_at > now() - interval '7 days'
        )
      )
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
  );
$$;
revoke all on function public.vendor_can_schedule_shop_order(uuid) from public, anon, authenticated;
grant execute on function public.vendor_can_schedule_shop_order(uuid) to service_role;

create or replace function public.vendor_is_open_now(p_vendor uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and vendor.is_store_active
      and vendor.subscription_ends_at >= now()
      and not vendor.orders_paused
      and (
        (
          current_setting('fetcha.scheduled_shop_checkout', true) = 'on'
          and public.vendor_can_schedule_shop_order(vendor.id)
        )
        or (
          current_setting('fetcha.scheduled_shop_checkout', true) is distinct from 'on'
          and public.vendor_business_open_now(vendor.id)
          and (
            vendor.max_active_orders is null
            or (
              select count(*) from public.orders active_order
              where active_order.vendor_id = vendor.id
                and active_order.status::text in ('pending_payment', 'awaiting_vendor', 'preparing')
            ) < vendor.max_active_orders
          )
        )
      )
  );
$$;
revoke all on function public.vendor_is_open_now(uuid) from public, anon, authenticated;
grant execute on function public.vendor_is_open_now(uuid) to service_role;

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

  if current_setting('fetcha.scheduled_shop_checkout', true) = 'on' then
    if not public.vendor_can_schedule_shop_order(shop.id) then raise exception 'vendor_closed:%', new.vendor_id; end if;
    return new;
  end if;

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

create or replace function public.place_scheduled_shop_checkout(
  p_customer uuid,
  p_fulfilment public.fulfilment_type,
  p_payment public.payment_method,
  p_contact_name text,
  p_contact_phone text,
  p_lat double precision,
  p_lng double precision,
  p_landmark text,
  p_note text,
  p_service_fee_cents integer,
  p_vendor_delivery_fees jsonb,
  p_lines jsonb,
  p_expires_minutes integer,
  p_scheduled_release_at timestamptz,
  p_scheduled_delivery_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  result jsonb;
begin
  if p_scheduled_release_at is null
    or p_scheduled_delivery_at is null
    or p_scheduled_delivery_at <= p_scheduled_release_at
    or p_scheduled_release_at <= now()
    or p_scheduled_release_at > now() + interval '14 days'
  then
    raise exception 'schedule_unavailable';
  end if;
  if p_payment = 'cash' then
    raise exception 'scheduled_payment_required';
  end if;

  perform set_config('fetcha.scheduled_shop_checkout', 'on', true);
  result := public.place_checkout(
    p_customer,
    p_fulfilment,
    p_payment,
    p_contact_name,
    p_contact_phone,
    p_lat,
    p_lng,
    p_landmark,
    p_note,
    p_service_fee_cents,
    p_vendor_delivery_fees,
    p_lines,
    p_expires_minutes
  );

  update public.orders
  set scheduled_release_at = p_scheduled_release_at,
      scheduled_delivery_at = p_scheduled_delivery_at
  where id in (
    select jsonb_array_elements_text(result->'order_ids')::uuid
  );
  return result;
end;
$$;
revoke all on function public.place_scheduled_shop_checkout(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, integer, jsonb, jsonb, integer, timestamptz, timestamptz
) from public, anon, authenticated;
grant execute on function public.place_scheduled_shop_checkout(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, integer, jsonb, jsonb, integer, timestamptz, timestamptz
) to service_role;

create or replace function public.hold_scheduled_shop_order()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status::text = 'awaiting_vendor'
    and new.scheduled_release_at is not null
    and new.scheduled_release_at > now()
  then
    new.status := 'scheduled';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_hold_scheduled_shop_order on public.orders;
create trigger orders_hold_scheduled_shop_order
before update of status on public.orders
for each row execute function public.hold_scheduled_shop_order();

create or replace function public.rewrite_scheduled_shop_order_event()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.to_status::text = 'awaiting_vendor'
    and exists (
      select 1 from public.orders order_row
      where order_row.id = new.order_id
        and order_row.status::text = 'scheduled'
    )
  then
    new.to_status := 'scheduled';
    new.note := coalesce(new.note, 'Payment received; waiting for scheduled shop opening.');
  end if;
  return new;
end;
$$;

drop trigger if exists order_events_rewrite_scheduled_shop_order on public.order_events;
create trigger order_events_rewrite_scheduled_shop_order
before insert on public.order_events
for each row execute function public.rewrite_scheduled_shop_order_event();
