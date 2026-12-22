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
  if current_order.status::text not in ('awaiting_vendor', 'confirmed') then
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
    and active_order.status::text in ('pending_payment', 'confirmed', 'awaiting_vendor', 'preparing');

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
  next_status := case
    when shop.department::text = 'shop' then 'preparing'::public.order_status
    when current_order.is_immediate then 'ready'::public.order_status
    else 'preparing'::public.order_status
  end;
  update public.orders
  set status = next_status,
      accepted_at = now(),
      ready_eta = case when next_status = 'ready' then now() else now() + make_interval(mins => effective_prep) end,
      ready_at = case when next_status = 'ready' then now() else null end,
      auto_accept_queued = false
  where id = current_order.id;

  insert into public.order_events(order_id, actor_role, from_status, to_status, note)
  values (
    current_order.id, 'system', current_order.status, next_status,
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
