alter type public.order_status add value if not exists 'confirmed';

alter table public.checkout_groups
  add column if not exists idempotency_key uuid,
  add column if not exists payment_redirect_url text;

create unique index if not exists checkout_groups_customer_idempotency_key_uniq
  on public.checkout_groups(customer_id, idempotency_key)
  where idempotency_key is not null;

create table if not exists public.checkout_attempts (
  group_id uuid primary key references public.checkout_groups(id) on delete cascade,
  line_snapshots jsonb not null,
  vendor_orders jsonb not null,
  ref text,
  delivery_distances jsonb not null default '{}'::jsonb,
  delivery_accuracy_m integer,
  scheduled_release_at timestamptz,
  scheduled_delivery_at timestamptz,
  stock_released_at timestamptz,
  stock_committed_at timestamptz,
  orders_created_at timestamptz,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(line_snapshots) = 'array'),
  check (jsonb_typeof(vendor_orders) = 'array'),
  check (delivery_accuracy_m is null or delivery_accuracy_m >= 0),
  check ((scheduled_release_at is null) = (scheduled_delivery_at is null))
);

alter table public.checkout_attempts enable row level security;
revoke all on public.checkout_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.checkout_attempts to service_role;

create or replace function public.release_checkout_attempt_stock(p_group uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  attempt_row public.checkout_attempts%rowtype;
begin
  select * into attempt_row
  from public.checkout_attempts
  where group_id = p_group
  for update;

  if not found or attempt_row.stock_released_at is not null
    or attempt_row.stock_committed_at is not null then
    return false;
  end if;

  update public.products product
  set stock_count = product.stock_count + held.quantity
  from (
    select (line->>'product_id')::uuid as product_id,
           sum((line->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(attempt_row.line_snapshots) line
    where coalesce((line->>'track_stock')::boolean, false)
    group by (line->>'product_id')::uuid
  ) held
  where product.id = held.product_id and product.track_stock;

  update public.checkout_attempts
  set stock_released_at = now()
  where group_id = p_group;
  return true;
end;
$$;
revoke all on function public.release_checkout_attempt_stock(uuid) from public, anon, authenticated;
grant execute on function public.release_checkout_attempt_stock(uuid) to service_role;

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
                and active_order.status::text in ('pending_payment', 'confirmed', 'awaiting_vendor', 'preparing')
            ) + (
              select count(*) from public.checkout_attempts attempt
              join public.checkout_groups checkout on checkout.id = attempt.group_id
              where attempt.orders_created_at is null
                and attempt.stock_released_at is null
                and checkout.expires_at > now()
                and exists (
                  select 1
                  from jsonb_array_elements(attempt.vendor_orders) vendor_order
                  where (vendor_order->>'vendor_id')::uuid = vendor.id
                )
            ) < vendor.max_active_orders
          )
        )
      )
  );
$$;
revoke all on function public.vendor_is_open_now(uuid) from public, anon, authenticated;
grant execute on function public.vendor_is_open_now(uuid) to service_role;

create or replace function public.place_checkout_attempt(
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
  p_idempotency_key uuid,
  p_payment_option text,
  p_ref text,
  p_delivery_distances jsonb,
  p_delivery_accuracy_m integer,
  p_scheduled_release_at timestamptz,
  p_scheduled_delivery_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  v_group uuid := gen_random_uuid();
  v_code text := 'FM-' || upper(substr(encode(gen_random_bytes(5), 'hex'), 1, 6));
  v_payment_option text := coalesce(
    p_payment_option,
    case when p_payment = 'cash' and p_fulfilment = 'delivery' then 'cash_delivery'
      when p_payment = 'cash' then 'cash_collection'
      when p_payment = 'eft' then 'pay_online'
      else 'card' end
  );
  r record;
  prod public.products%rowtype;
  v_lines jsonb;
  v_vendor_orders jsonb := '[]'::jsonb;
  v_vendor uuid;
  v_sub integer;
  v_dsc integer;
  v_fee integer;
  v_imm boolean;
  v_total_sub integer;
  v_total_discount integer;
  v_total_delivery integer;
begin
  if p_customer is null then raise exception 'no_customer'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required'; end if;
  if v_payment_option not in (
    'apple_pay','google_pay','card','saved_card','pay_online','wallet',
    'cash_delivery','card_delivery','cash_collection','card_collection'
  ) then raise exception 'invalid_payment_option'; end if;
  if p_delivery_accuracy_m is not null and p_delivery_accuracy_m < 0 then
    raise exception 'invalid_delivery_accuracy';
  end if;
  if (p_scheduled_release_at is null) <> (p_scheduled_delivery_at is null)
    or (p_scheduled_release_at is not null and (
      p_scheduled_release_at <= now()
      or p_scheduled_delivery_at <= p_scheduled_release_at
      or p_scheduled_release_at > now() + interval '14 days'
      or p_payment = 'cash'
    )) then
    raise exception 'schedule_unavailable';
  end if;
  if p_scheduled_release_at is not null then
    perform set_config('fetcha.scheduled_shop_checkout', 'on', true);
  end if;

  for r in
    select (line->>'product_id')::uuid as product_id,
           (line->>'quantity')::integer as quantity,
           (line->>'base_price_cents')::integer as base_price_cents
    from jsonb_array_elements(p_lines) line
    order by 1
  loop
    if r.quantity < 1 or r.quantity > 50 then raise exception 'bad_quantity'; end if;
    select * into prod
    from public.products
    where id = r.product_id and deleted_at is null
    for update;
    if not found or not prod.is_available then raise exception 'unavailable:%', r.product_id; end if;
    if prod.price_cents <> r.base_price_cents then raise exception 'price_changed:%', r.product_id; end if;
    if not public.vendor_is_open_now(prod.vendor_id) then raise exception 'vendor_closed:%', prod.vendor_id; end if;
    if p_fulfilment = 'delivery' and not (select accepts_delivery from public.vendors where id = prod.vendor_id) then
      raise exception 'no_delivery:%', prod.vendor_id;
    end if;
    if p_fulfilment = 'collection' and not (select accepts_collection from public.vendors where id = prod.vendor_id) then
      raise exception 'no_collection:%', prod.vendor_id;
    end if;
    if prod.track_stock then
      if prod.stock_count < r.quantity then raise exception 'insufficient_stock:%', r.product_id; end if;
      update public.products set stock_count = stock_count - r.quantity where id = r.product_id;
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', product.id,
    'vendor_id', product.vendor_id,
    'name_snapshot', product.name,
    'quantity', (line->>'quantity')::integer,
    'unit_price_cents', (line->>'unit_price_cents')::integer,
    'discount_cents', coalesce((line->>'discount_cents')::integer, 0),
    'promotion_id', nullif(line->>'promotion_id', ''),
    'options_snapshot', coalesce(line->'options_snapshot', '[]'::jsonb),
    'track_stock', product.track_stock,
    'is_immediate', product.ready_now
  )), '[]'::jsonb)
  into v_lines
  from jsonb_array_elements(p_lines) line
  join public.products product on product.id = (line->>'product_id')::uuid;

  for v_vendor in
    select distinct (line->>'vendor_id')::uuid
    from jsonb_array_elements(v_lines) line
    order by 1
  loop
    select coalesce(sum((line->>'unit_price_cents')::integer * (line->>'quantity')::integer), 0),
           coalesce(sum((line->>'discount_cents')::integer), 0),
           bool_and((line->>'is_immediate')::boolean)
    into v_sub, v_dsc, v_imm
    from jsonb_array_elements(v_lines) line
    where (line->>'vendor_id')::uuid = v_vendor;

    v_fee := case when p_fulfilment = 'delivery'
      then coalesce((p_vendor_delivery_fees->>v_vendor::text)::integer, 0)
      else 0 end;
    v_vendor_orders := v_vendor_orders || jsonb_build_array(jsonb_build_object(
      'vendor_id', v_vendor,
      'subtotal_cents', v_sub,
      'discount_cents', v_dsc,
      'delivery_fee_cents', v_fee,
      'total_cents', v_sub - v_dsc + v_fee,
      'vendor_earnings_cents', v_sub - v_dsc,
      'is_immediate', coalesce(v_imm, false)
    ));
  end loop;

  select coalesce(sum((vendor_order->>'subtotal_cents')::integer), 0),
         coalesce(sum((vendor_order->>'discount_cents')::integer), 0),
         coalesce(sum((vendor_order->>'delivery_fee_cents')::integer), 0)
  into v_total_sub, v_total_discount, v_total_delivery
  from jsonb_array_elements(v_vendor_orders) vendor_order;

  insert into public.checkout_groups(
    id, customer_id, public_code, fulfilment, payment_method, payment_option,
    contact_name, contact_phone_e164, delivery_location, delivery_landmark, delivery_note,
    subtotal_cents, discount_cents, delivery_fee_cents, service_fee_cents,
    total_cents, payment_status, expires_at, idempotency_key,
    delivery_location_accuracy_m
  ) values (
    v_group, p_customer, v_code, p_fulfilment, p_payment, v_payment_option,
    p_contact_name, p_contact_phone,
    case when p_fulfilment = 'delivery'
      then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography end,
    p_landmark, p_note,
    v_total_sub, v_total_discount, v_total_delivery,
    case when p_payment = 'cash' then 0 else p_service_fee_cents end,
    v_total_sub - v_total_discount + v_total_delivery
      + case when p_payment = 'cash' then 0 else p_service_fee_cents end,
    case when p_payment = 'cash' then 'not_applicable'::public.payment_status
      else 'unpaid'::public.payment_status end,
    now() + interval '15 minutes', p_idempotency_key, p_delivery_accuracy_m
  );

  insert into public.checkout_attempts(
    group_id, line_snapshots, vendor_orders, ref, delivery_distances,
    delivery_accuracy_m, scheduled_release_at, scheduled_delivery_at
  ) values (
    v_group, v_lines, v_vendor_orders, p_ref,
    coalesce(p_delivery_distances, '{}'::jsonb), p_delivery_accuracy_m,
    p_scheduled_release_at, p_scheduled_delivery_at
  );

  return jsonb_build_object('group_id', v_group, 'code', v_code, 'order_ids', '[]'::jsonb);
end;
$$;
revoke all on function public.place_checkout_attempt(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, integer, jsonb, jsonb, integer, uuid, text, text,
  jsonb, integer, timestamptz, timestamptz
) from public, anon, authenticated;
grant execute on function public.place_checkout_attempt(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, integer, jsonb, jsonb, integer, uuid, text, text,
  jsonb, integer, timestamptz, timestamptz
) to service_role;

create or replace function public.materialize_checkout_group(p_group uuid, p_payment_confirmed boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  checkout public.checkout_groups%rowtype;
  attempt_row public.checkout_attempts%rowtype;
  vendor_order jsonb;
  line jsonb;
  v_order uuid;
  v_status text;
  v_order_ids jsonb := '[]'::jsonb;
begin
  select * into checkout from public.checkout_groups where id = p_group for update;
  if not found then raise exception 'checkout_not_found'; end if;
  select * into attempt_row from public.checkout_attempts where group_id = p_group for update;
  if not found then raise exception 'checkout_attempt_not_found'; end if;

  if attempt_row.orders_created_at is not null then
    select coalesce(jsonb_agg(id), '[]'::jsonb) into v_order_ids
    from public.orders where group_id = p_group;
    return jsonb_build_object('order_ids', v_order_ids, 'already_created', true);
  end if;
  if attempt_row.stock_released_at is not null then raise exception 'checkout_attempt_expired'; end if;
  if checkout.expires_at <= now() then raise exception 'checkout_attempt_expired'; end if;
  if not p_payment_confirmed and checkout.payment_option not in ('cash_delivery','card_delivery') then
    raise exception 'manual_delivery_payment_required';
  end if;

  for vendor_order in select value from jsonb_array_elements(attempt_row.vendor_orders)
  loop
    v_status := case
      when p_payment_confirmed and attempt_row.scheduled_release_at > now() then 'scheduled'
      when p_payment_confirmed then 'awaiting_vendor'
      else 'confirmed'
    end;

    insert into public.orders(
      group_id, vendor_id, customer_id, status, fulfilment, is_immediate,
      subtotal_cents, discount_cents, delivery_fee_cents, total_cents,
      vendor_earnings_cents, awaiting_since, ref, distance_km,
      scheduled_release_at, scheduled_delivery_at
    ) values (
      p_group, (vendor_order->>'vendor_id')::uuid, checkout.customer_id,
      v_status::public.order_status, checkout.fulfilment,
      coalesce((vendor_order->>'is_immediate')::boolean, false),
      (vendor_order->>'subtotal_cents')::integer,
      (vendor_order->>'discount_cents')::integer,
      (vendor_order->>'delivery_fee_cents')::integer,
      (vendor_order->>'total_cents')::integer,
      (vendor_order->>'vendor_earnings_cents')::integer,
      case when v_status in ('confirmed', 'awaiting_vendor') then now() end,
      attempt_row.ref,
      coalesce(
        case when attempt_row.delivery_distances ? (vendor_order->>'vendor_id')
          then ((attempt_row.delivery_distances->>(vendor_order->>'vendor_id'))::double precision / 1000)
          else null end,
        0
      ),
      attempt_row.scheduled_release_at,
      attempt_row.scheduled_delivery_at
    ) returning id into v_order;

    for line in
      select value from jsonb_array_elements(attempt_row.line_snapshots)
      where (value->>'vendor_id')::uuid = (vendor_order->>'vendor_id')::uuid
    loop
      insert into public.order_items(
        order_id, product_id, name_snapshot, unit_price_cents, quantity,
        discount_cents, line_total_cents, promotion_id, options_snapshot
      ) values (
        v_order,
        (line->>'product_id')::uuid,
        line->>'name_snapshot',
        (line->>'unit_price_cents')::integer,
        (line->>'quantity')::integer,
        (line->>'discount_cents')::integer,
        (line->>'unit_price_cents')::integer * (line->>'quantity')::integer
          - (line->>'discount_cents')::integer,
        nullif(line->>'promotion_id', '')::uuid,
        coalesce(line->'options_snapshot', '[]'::jsonb)
      );
    end loop;

    insert into public.order_events(order_id, actor_role, to_status, note)
    values (
      v_order, 'system', v_status::public.order_status,
      case when p_payment_confirmed then 'payment confirmed' else 'delivery payment selected' end
    );
    v_order_ids := v_order_ids || to_jsonb(v_order);
  end loop;

  update public.checkout_attempts
  set orders_created_at = now(), stock_committed_at = now()
  where group_id = p_group;

  return jsonb_build_object('order_ids', v_order_ids, 'already_created', false);
end;
$$;
revoke all on function public.materialize_checkout_group(uuid, boolean) from public, anon, authenticated;
grant execute on function public.materialize_checkout_group(uuid, boolean) to service_role;

create or replace function public.create_manual_delivery_orders(p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  checkout public.checkout_groups%rowtype;
begin
  select * into checkout from public.checkout_groups where id = p_group;
  if not found then raise exception 'checkout_not_found'; end if;
  if checkout.payment_status not in ('unpaid','not_applicable') then
    raise exception 'checkout_not_pending';
  end if;
  update public.checkout_groups set payment_status = 'unpaid' where id = p_group;
  return public.materialize_checkout_group(p_group, false);
end;
$$;
revoke all on function public.create_manual_delivery_orders(uuid) from public, anon, authenticated;
grant execute on function public.create_manual_delivery_orders(uuid) to service_role;

create or replace function public.place_checkout(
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
  p_expires_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return public.place_checkout_attempt(
    p_customer, p_fulfilment, p_payment, p_contact_name, p_contact_phone,
    p_lat, p_lng, p_landmark, p_note, p_service_fee_cents,
    p_vendor_delivery_fees, p_lines, p_expires_minutes,
    gen_random_uuid(), null, null, '{}'::jsonb, null, null, null
  );
end;
$$;
revoke all on function public.place_checkout(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, integer, jsonb, jsonb, integer
) from public, anon, authenticated;
grant execute on function public.place_checkout(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, integer, jsonb, jsonb, integer
) to service_role;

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
begin
  if p_scheduled_release_at is null or p_scheduled_delivery_at is null
    or p_scheduled_delivery_at <= p_scheduled_release_at
    or p_scheduled_release_at <= now()
    or p_scheduled_release_at > now() + interval '14 days'
    or p_payment = 'cash' then
    raise exception 'schedule_unavailable';
  end if;
  return public.place_checkout_attempt(
    p_customer, p_fulfilment, p_payment, p_contact_name, p_contact_phone,
    p_lat, p_lng, p_landmark, p_note, p_service_fee_cents,
    p_vendor_delivery_fees, p_lines, p_expires_minutes,
    gen_random_uuid(), null, null, '{}'::jsonb, null,
    p_scheduled_release_at, p_scheduled_delivery_at
  );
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

create or replace function public.mark_group_paid(p_group uuid, p_provider text, p_reference text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  checkout public.checkout_groups%rowtype;
  attempt_row public.checkout_attempts%rowtype;
  existing_orders integer;
  dead_order_count integer;
begin
  select * into checkout from public.checkout_groups where id = p_group for update;
  if not found then return 'not_found'; end if;
  if checkout.payment_status = 'paid' then return 'already_paid'; end if;
  if checkout.payment_status in ('failed','refunded','partially_refunded') then return 'late'; end if;

  select count(*) into existing_orders from public.orders where group_id = p_group;
  if existing_orders > 0 then
    update public.checkout_groups
    set payment_status = 'paid', provider = p_provider,
        provider_reference = p_reference, paid_at = now()
    where id = p_group;
    select count(*) into dead_order_count
    from public.orders
    where group_id = p_group and status::text <> 'pending_payment';
    if dead_order_count > 0 or checkout.expires_at <= now() then return 'late'; end if;
    with moved_orders as (
      update public.orders set status = 'awaiting_vendor', payment_status = 'paid',
        awaiting_since = now()
      where group_id = p_group and status::text = 'pending_payment'
      returning id
    )
    insert into public.order_events(order_id, actor_role, from_status, to_status, note)
    select id, 'system', 'pending_payment', 'awaiting_vendor', 'payment received'
    from moved_orders;
    if p_provider <> 'paystack_test' then
      insert into public.ledger_entries(vendor_id, order_id, type, amount_cents, memo)
      select vendor_id, id, 'sale', vendor_earnings_cents, 'Order #' || number
      from public.orders where group_id = p_group
      on conflict do nothing;
    end if;
    return 'ok';
  end if;

  select * into attempt_row from public.checkout_attempts where group_id = p_group for update;
  if not found then return 'not_found'; end if;
  if attempt_row.orders_created_at is not null
    or attempt_row.stock_released_at is not null
    or checkout.expires_at <= now() then
    update public.checkout_groups
    set payment_status = 'paid', provider = p_provider,
        provider_reference = p_reference, paid_at = now()
    where id = p_group;
    return 'late';
  end if;

  update public.checkout_groups
  set payment_status = 'paid', provider = p_provider,
      provider_reference = p_reference, paid_at = now()
  where id = p_group;
  perform public.materialize_checkout_group(p_group, true);

  if p_provider <> 'paystack_test' then
    insert into public.ledger_entries(vendor_id, order_id, type, amount_cents, memo)
    select vendor_id, id, 'sale', vendor_earnings_cents, 'Order #' || number
    from public.orders where group_id = p_group
    on conflict do nothing;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.mark_group_paid(uuid, text, text) from public, anon, authenticated;
grant execute on function public.mark_group_paid(uuid, text, text) to service_role;

create or replace function public.fail_group_payment(p_group uuid, p_provider text, p_reference text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  checkout public.checkout_groups%rowtype;
  order_row record;
begin
  select * into checkout from public.checkout_groups where id = p_group for update;
  if not found then return 'not_found'; end if;
  if checkout.payment_status = 'paid' then return 'already_paid'; end if;
  if checkout.payment_status <> 'unpaid' then return 'already_processed'; end if;

  update public.checkout_groups
  set payment_status = 'failed', provider = p_provider, provider_reference = p_reference
  where id = p_group;

  perform public.release_checkout_attempt_stock(p_group);
  for order_row in
    update public.orders
    set status = 'expired', cancelled_at = now(), cancel_reason = 'payment failed'
    where group_id = p_group and status::text = 'pending_payment'
    returning id
  loop
    perform public.release_order_stock(order_row.id);
    insert into public.order_events(order_id, actor_role, from_status, to_status, note)
    values (order_row.id, 'system', 'pending_payment', 'expired', 'payment failed');
  end loop;
  return 'ok';
end;
$$;
revoke all on function public.fail_group_payment(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fail_group_payment(uuid, text, text) to service_role;

create or replace function public.expire_unpaid_orders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  order_row record;
  attempt_row record;
  total_expired integer := 0;
begin
  for order_row in
    update public.orders order_row
    set status = 'expired', cancelled_at = now(), cancel_reason = 'payment timeout'
    from public.checkout_groups checkout
    where order_row.group_id = checkout.id
      and order_row.status::text = 'pending_payment'
      and checkout.payment_status = 'unpaid'
      and checkout.expires_at < now()
    returning order_row.id
  loop
    perform public.release_order_stock(order_row.id);
    insert into public.order_events(order_id, actor_role, from_status, to_status, note)
    values (order_row.id, 'system', 'pending_payment', 'expired', 'payment timeout');
    total_expired := total_expired + 1;
  end loop;

  for attempt_row in
    select checkout.id
    from public.checkout_groups checkout
    join public.checkout_attempts attempt on attempt.group_id = checkout.id
    where checkout.payment_status = 'unpaid'
      and checkout.expires_at < now()
      and attempt.orders_created_at is null
      and attempt.stock_released_at is null
    for update of checkout, attempt skip locked
  loop
    update public.checkout_groups set payment_status = 'failed' where id = attempt_row.id;
    perform public.release_checkout_attempt_stock(attempt_row.id);
    total_expired := total_expired + 1;
  end loop;

  update public.checkout_groups
  set payment_status = 'failed'
  where payment_status = 'unpaid'
    and expires_at < now()
    and not exists (
      select 1 from public.checkout_attempts attempt
      where attempt.group_id = checkout_groups.id
        and attempt.orders_created_at is not null
    );
  return total_expired;
end;
$$;
revoke all on function public.expire_unpaid_orders() from public, anon, authenticated;
grant execute on function public.expire_unpaid_orders() to service_role;

create or replace function public.enforce_vendor_order_capacity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  shop public.vendors%rowtype;
  active_orders integer;
  reserved_attempts integer;
begin
  if new.status::text not in ('pending_payment', 'confirmed', 'awaiting_vendor') then
    return new;
  end if;

  select * into shop from public.vendors where id = new.vendor_id for update;
  if not found then raise exception 'vendor_closed:%', new.vendor_id; end if;
  if shop.orders_paused then raise exception 'orders_paused:%', new.vendor_id; end if;

  if current_setting('fetcha.scheduled_shop_checkout', true) = 'on'
    or new.status::text = 'scheduled' then
    if not public.vendor_can_schedule_shop_order(shop.id) then raise exception 'vendor_closed:%', new.vendor_id; end if;
    return new;
  end if;

  select count(*) into active_orders
  from public.orders existing_order
  where existing_order.vendor_id = new.vendor_id
    and existing_order.group_id <> new.group_id
    and existing_order.status::text in ('pending_payment', 'confirmed', 'awaiting_vendor', 'preparing');

  select count(*) into reserved_attempts
  from public.checkout_attempts attempt
  join public.checkout_groups checkout on checkout.id = attempt.group_id
  where attempt.group_id <> new.group_id
    and attempt.orders_created_at is null
    and attempt.stock_released_at is null
    and checkout.expires_at > now()
    and exists (
      select 1
      from jsonb_array_elements(attempt.vendor_orders) vendor_order
      where (vendor_order->>'vendor_id')::uuid = new.vendor_id
    );

  if shop.max_active_orders is not null
    and active_orders + reserved_attempts >= shop.max_active_orders then
    raise exception 'order_capacity_reached:%', new.vendor_id;
  end if;
  if not public.vendor_business_open_now(new.vendor_id) then raise exception 'vendor_closed:%', new.vendor_id; end if;
  return new;
end;
$$;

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
