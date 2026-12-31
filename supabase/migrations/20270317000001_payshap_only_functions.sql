create or replace function public.confirm_payshap_payment(p_order uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_group public.checkout_groups%rowtype;
  v_vendor public.vendors%rowtype;
  v_is_admin boolean;
  v_is_vendor boolean;
  v_fee integer;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found then raise exception 'order_not_found'; end if;

  select * into v_group from public.checkout_groups where id = v_order.group_id for update;
  if not found then raise exception 'checkout_not_found'; end if;

  v_is_admin := exists (
    select 1 from public.profiles where id = p_actor and role = 'admin'
  );
  select * into v_vendor from public.vendors where id = v_order.vendor_id;
  v_is_vendor := v_vendor.owner_id = p_actor;

  if not v_is_admin and not v_is_vendor then raise exception 'not_allowed'; end if;
  if v_group.payment_option is distinct from 'payshap' then raise exception 'not_payshap'; end if;
  if v_order.status = 'cancelled' or v_order.status = 'expired' then raise exception 'order_cancelled'; end if;
  if v_order.status <> 'awaiting_payment_confirmation' then
    if v_order.payshap_confirmed_at is not null then
      return jsonb_build_object('confirmed', true, 'already_confirmed', true);
    end if;
    raise exception 'payment_confirmation_not_pending';
  end if;
  if v_order.payshap_expires_at is not null and v_order.payshap_expires_at <= now() then
    raise exception 'payment_confirmation_expired';
  end if;

  update public.orders
  set status = 'awaiting_vendor',
      payment_status = 'paid',
      payshap_confirmed_by = p_actor,
      payshap_confirmed_at = now(),
      awaiting_since = now()
  where id = p_order;

  update public.checkout_groups
  set payment_status = 'paid',
      paid_at = coalesce(paid_at, now()),
      payshap_confirmed_by = p_actor,
      payshap_confirmed_at = now()
  where id = v_order.group_id;

  insert into public.order_events(order_id, actor_id, actor_role, from_status, to_status, note)
  values (
    p_order, p_actor,
    case when v_is_admin then 'admin' else 'vendor' end,
    'awaiting_payment_confirmation', 'awaiting_vendor',
    'PayShap payment confirmed'
  );

  select coalesce(service_fee_cents, 0) into v_fee
  from public.checkout_groups
  where id = v_order.group_id;
  if v_fee > 0 and v_vendor.id is not null then
    insert into public.payshap_vendor_fee_ledger(vendor_id, order_id, amount_cents, reason)
    values (v_vendor.id, p_order, v_fee, 'PayShap service fee owed to Fetcha')
    on conflict (order_id) do nothing;
  end if;

  return jsonb_build_object(
    'confirmed', true,
    'orderId', p_order,
    'status', 'awaiting_vendor',
    'confirmedBy', p_actor
  );
end;
$$;

revoke all on function public.confirm_payshap_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirm_payshap_payment(uuid, uuid) to service_role;

create or replace function public.cancel_expired_payshap_orders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
  v_parcel_count integer := 0;
  v_order record;
begin
  for v_order in
    select o.id, o.group_id
    from public.orders o
    join public.checkout_groups g on g.id = o.group_id
    where o.status = 'awaiting_payment_confirmation'
      and coalesce(o.payshap_expires_at, g.payshap_expires_at, g.expires_at) <= now()
    for update of o
  loop
    update public.orders
    set status = 'cancelled',
        cancelled_at = now(),
        cancel_reason = 'PayShap payment confirmation expired'
    where id = v_order.id
      and status = 'awaiting_payment_confirmation';

    if found then
      insert into public.order_events(order_id, actor_role, from_status, to_status, note)
      values (v_order.id, 'system', 'awaiting_payment_confirmation', 'cancelled',
              'PayShap payment confirmation expired after 15 minutes');
      perform public.release_order_stock(v_order.id);
      v_count := v_count + 1;
    end if;
  end loop;

  update public.checkout_groups g
  set payment_status = 'failed'
  where g.payment_option = 'payshap'
    and g.payshap_expires_at <= now()
    and g.payment_status = 'unpaid'
    and not exists (
      select 1 from public.orders o
      where o.group_id = g.id
        and o.status not in ('cancelled','expired','declined')
    );

  update public.parcel_deliveries
  set status = 'cancelled',
      payment_status = 'failed'
  where status = 'requested'
    and payshap_reference is not null
    and payshap_expires_at <= now();

  get diagnostics v_parcel_count = row_count;
  v_count := v_count + v_parcel_count;

  update public.shop_lists
  set payment_status = 'failed',
      status = 'cancelled'
  where payment_status = 'unpaid'
    and payshap_reference is not null
    and payshap_expires_at <= now();

  return v_count;
end;
$$;

revoke all on function public.cancel_expired_payshap_orders() from public, anon, authenticated;
grant execute on function public.cancel_expired_payshap_orders() to service_role;

create or replace function public.settle_payshap_vendor_fees(p_vendor uuid, p_actor uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin boolean;
  v_total integer;
begin
  v_admin := exists (
    select 1 from public.profiles where id = p_actor and role = 'admin'
  );
  if not v_admin then raise exception 'not_admin'; end if;

  update public.payshap_vendor_fee_ledger
  set settled_at = now(), settled_by = p_actor
  where vendor_id = p_vendor and settled_at is null;

  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

revoke all on function public.settle_payshap_vendor_fees(uuid, uuid) from public, anon, authenticated;
grant execute on function public.settle_payshap_vendor_fees(uuid, uuid) to service_role;

create or replace function public.create_payshap_checkout_orders(p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_checkout public.checkout_groups%rowtype;
  v_attempt public.checkout_attempts%rowtype;
  v_vendor_order jsonb;
  v_vendor public.vendors%rowtype;
  v_order uuid;
  v_line jsonb;
  v_reference text := 'PS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  v_expires timestamptz := now() + interval '15 minutes';
  v_order_ids jsonb := '[]'::jsonb;
begin
  select * into v_checkout from public.checkout_groups where id = p_group for update;
  if not found then raise exception 'checkout_not_found'; end if;
  if v_checkout.payment_option is distinct from 'payshap' then
    raise exception 'not_payshap';
  end if;
  select * into v_attempt from public.checkout_attempts where group_id = p_group for update;
  if not found then raise exception 'checkout_attempt_not_found'; end if;
  if v_attempt.orders_created_at is not null then
    select coalesce(jsonb_agg(id), '[]'::jsonb) into v_order_ids
    from public.orders where group_id = p_group;
    return jsonb_build_object('order_ids', v_order_ids, 'reference', v_checkout.payshap_reference, 'already_created', true);
  end if;
  if v_attempt.stock_released_at is not null or v_checkout.expires_at <= now() then
    raise exception 'checkout_attempt_expired';
  end if;

  for v_vendor_order in select value from jsonb_array_elements(v_attempt.vendor_orders)
  loop
    select * into v_vendor
    from public.vendors
    where id = (v_vendor_order->>'vendor_id')::uuid;
    if not found or coalesce(btrim(v_vendor.shap_id),'') = '' then
      raise exception 'vendor_shapid_missing';
    end if;

    insert into public.orders(
      group_id, vendor_id, customer_id, status, fulfilment, is_immediate,
      subtotal_cents, discount_cents, delivery_fee_cents, total_cents,
      vendor_earnings_cents, awaiting_since, ref, distance_km,
      scheduled_release_at, scheduled_delivery_at,
      payment_method, payment_option, payment_status,
      payshap_recipient_name, payshap_recipient_shap_id, payshap_reference, payshap_expires_at
    ) values (
      p_group, v_vendor.id, v_checkout.customer_id,
      'awaiting_payment_confirmation', v_checkout.fulfilment,
      coalesce((v_vendor_order->>'is_immediate')::boolean,false),
      (v_vendor_order->>'subtotal_cents')::integer,
      (v_vendor_order->>'discount_cents')::integer,
      (v_vendor_order->>'delivery_fee_cents')::integer,
      (v_vendor_order->>'total_cents')::integer,
      (v_vendor_order->>'vendor_earnings_cents')::integer,
      now(), v_attempt.ref,
      coalesce(
        case when v_attempt.delivery_distances ? (v_vendor.id::text)
          then ((v_attempt.delivery_distances->>(v_vendor.id::text))::double precision / 1000)
          else null end,
        0
      ),
      v_attempt.scheduled_release_at, v_attempt.scheduled_delivery_at,
      'eft', 'payshap', 'unpaid',
      v_vendor.business_name, v_vendor.shap_id, v_reference, v_expires
    ) returning id into v_order;

    for v_line in
      select value from jsonb_array_elements(v_attempt.line_snapshots)
      where (value->>'vendor_id')::uuid = v_vendor.id
    loop
      insert into public.order_items(
        order_id, product_id, name_snapshot, unit_price_cents, quantity,
        discount_cents, line_total_cents, promotion_id, options_snapshot
      ) values (
        v_order,
        (v_line->>'product_id')::uuid,
        v_line->>'name_snapshot',
        (v_line->>'unit_price_cents')::integer,
        (v_line->>'quantity')::integer,
        (v_line->>'discount_cents')::integer,
        (v_line->>'unit_price_cents')::integer * (v_line->>'quantity')::integer
          - (v_line->>'discount_cents')::integer,
        nullif(v_line->>'promotion_id','')::uuid,
        coalesce(v_line->'options_snapshot','[]'::jsonb)
      );
    end loop;

    insert into public.order_events(order_id, actor_role, to_status, note)
    values (v_order, 'system', 'awaiting_payment_confirmation', 'Waiting for PayShap payment confirmation');
    v_order_ids := v_order_ids || to_jsonb(v_order);
  end loop;

  update public.checkout_attempts
  set orders_created_at = now(), stock_committed_at = now()
  where group_id = p_group;

  update public.checkout_groups
  set payment_status = 'unpaid',
      payshap_reference = v_reference,
      payshap_expires_at = v_expires
  where id = p_group;

  return jsonb_build_object(
    'order_ids', v_order_ids,
    'reference', v_reference,
    'expires_at', v_expires,
    'already_created', false
  );
end;
$$;

revoke all on function public.create_payshap_checkout_orders(uuid) from public, anon, authenticated;
grant execute on function public.create_payshap_checkout_orders(uuid) to service_role;

notify pgrst, 'reload schema';
