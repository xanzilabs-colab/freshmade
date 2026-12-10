alter table public.products
  add column if not exists prep_minutes integer,
  add column if not exists available_for_delivery boolean not null default true,
  add column if not exists available_for_collection boolean not null default true;

alter table public.products
  drop constraint if exists products_prep_minutes_check,
  add constraint products_prep_minutes_check
    check (prep_minutes is null or prep_minutes between 1 and 240),
  drop constraint if exists products_fulfilment_method_check,
  add constraint products_fulfilment_method_check
    check (available_for_delivery or available_for_collection);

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
      vendor_id, name, description, menu_category, price_cents, is_available,
      ready_now, track_stock, stock_count, low_stock_threshold, prep_minutes,
      available_for_delivery, available_for_collection
    )
    values (
      p_vendor_id,
      p_product->>'name',
      nullif(p_product->>'description', ''),
      p_product->>'menu_category',
      (p_product->>'price_cents')::int,
      (p_product->>'is_available')::boolean,
      (p_product->>'ready_now')::boolean,
      (p_product->>'track_stock')::boolean,
      nullif(p_product->>'stock_count', '')::int,
      nullif(p_product->>'low_stock_threshold', '')::int,
      nullif(p_product->>'prep_minutes', '')::int,
      coalesce((p_product->>'available_for_delivery')::boolean, true),
      coalesce((p_product->>'available_for_collection')::boolean, true)
    )
    returning id into v_product_id;
  else
    update public.products set
      name = p_product->>'name',
      description = nullif(p_product->>'description', ''),
      menu_category = p_product->>'menu_category',
      price_cents = (p_product->>'price_cents')::int,
      is_available = (p_product->>'is_available')::boolean,
      ready_now = (p_product->>'ready_now')::boolean,
      track_stock = (p_product->>'track_stock')::boolean,
      stock_count = nullif(p_product->>'stock_count', '')::int,
      low_stock_threshold = nullif(p_product->>'low_stock_threshold', '')::int,
      prep_minutes = nullif(p_product->>'prep_minutes', '')::int,
      available_for_delivery = coalesce((p_product->>'available_for_delivery')::boolean, true),
      available_for_collection = coalesce((p_product->>'available_for_collection')::boolean, true)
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
  p_service_fee_cents int,
  p_vendor_delivery_fees jsonb,
  p_lines jsonb,
  p_expires_minutes int
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  v_group uuid := gen_random_uuid();
  v_code text := 'FM-' || upper(substr(encode(gen_random_bytes(5), 'hex'), 1, 6));
  r record;
  prod public.products%rowtype;
  v_vendor uuid;
  v_order uuid;
  v_sub int;
  v_dsc int;
  v_fee int;
  v_imm boolean;
  v_prep int;
  v_orders jsonb := '[]'::jsonb;
  v_cash boolean := (p_payment = 'cash');
begin
  if p_customer is null then raise exception 'no_customer'; end if;

  for r in
    select
      (l->>'product_id')::uuid as pid,
      (l->>'quantity')::int as qty,
      (l->>'base_price_cents')::int as base_unit,
      (l->>'unit_price_cents')::int as unit
    from jsonb_array_elements(p_lines) l
    order by 1
  loop
    if r.qty < 1 or r.qty > 50 then raise exception 'bad_quantity'; end if;
    select * into prod from public.products where id = r.pid and deleted_at is null for update;
    if not found or not prod.is_available then raise exception 'unavailable:%', r.pid; end if;
    if prod.price_cents <> r.base_unit then raise exception 'price_changed:%', r.pid; end if;
    if not public.vendor_is_open_now(prod.vendor_id) then raise exception 'vendor_closed:%', prod.vendor_id; end if;
    if p_fulfilment = 'delivery' and (
      not prod.available_for_delivery
      or not (select accepts_delivery from public.vendors where id = prod.vendor_id)
    ) then
      raise exception 'no_delivery:%', prod.vendor_id;
    end if;
    if p_fulfilment = 'collection' and (
      not prod.available_for_collection
      or not (select accepts_collection from public.vendors where id = prod.vendor_id)
    ) then
      raise exception 'no_collection:%', prod.vendor_id;
    end if;
    if prod.track_stock then
      if prod.stock_count < r.qty then raise exception 'insufficient_stock:%', r.pid; end if;
      update public.products set stock_count = stock_count - r.qty where id = r.pid;
    end if;
  end loop;

  insert into public.checkout_groups(
    id, customer_id, public_code, fulfilment, payment_method, contact_name,
    contact_phone_e164, delivery_location, delivery_landmark, delivery_note,
    service_fee_cents, payment_status, expires_at
  )
  values (
    v_group, p_customer, v_code, p_fulfilment, p_payment, p_contact_name,
    p_contact_phone,
    case when p_fulfilment = 'delivery' then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography end,
    p_landmark, p_note,
    case when v_cash then 0 else p_service_fee_cents end,
    case when v_cash then 'not_applicable'::public.payment_status else 'unpaid'::public.payment_status end,
    now() + make_interval(mins => p_expires_minutes)
  );

  for v_vendor in
    select distinct p.vendor_id
    from jsonb_array_elements(p_lines) l
    join public.products p on p.id = (l->>'product_id')::uuid
  loop
    select
      coalesce(sum((l->>'unit_price_cents')::int * (l->>'quantity')::int), 0),
      coalesce(sum(coalesce((l->>'discount_cents')::int, 0)), 0),
      bool_and(p.ready_now),
      max(case when p.ready_now then 0 else coalesce(p.prep_minutes, v.default_prep_minutes) end)
    into v_sub, v_dsc, v_imm, v_prep
    from jsonb_array_elements(p_lines) l
    join public.products p on p.id = (l->>'product_id')::uuid
    join public.vendors v on v.id = p.vendor_id
    where p.vendor_id = v_vendor;

    v_fee := case when p_fulfilment = 'delivery'
      then coalesce((p_vendor_delivery_fees->>v_vendor::text)::int, 0)
      else 0
    end;

    insert into public.orders(
      group_id, vendor_id, customer_id, status, fulfilment, is_immediate,
      subtotal_cents, discount_cents, delivery_fee_cents, total_cents,
      vendor_earnings_cents, prep_minutes, awaiting_since
    )
    values (
      v_group, v_vendor, p_customer,
      (case when v_cash then 'awaiting_vendor' else 'pending_payment' end)::public.order_status,
      p_fulfilment, coalesce(v_imm, false),
      v_sub, v_dsc, v_fee, v_sub - v_dsc + v_fee, v_sub - v_dsc,
      v_prep, case when v_cash then now() end
    )
    returning id into v_order;

    insert into public.order_items(
      order_id, product_id, name_snapshot, unit_price_cents, quantity,
      discount_cents, line_total_cents, promotion_id, options_snapshot
    )
    select
      v_order, p.id, p.name, (l->>'unit_price_cents')::int, (l->>'quantity')::int,
      coalesce((l->>'discount_cents')::int, 0),
      (l->>'unit_price_cents')::int * (l->>'quantity')::int - coalesce((l->>'discount_cents')::int, 0),
      nullif(l->>'promotion_id', '')::uuid,
      coalesce(l->'options_snapshot', '[]'::jsonb)
    from jsonb_array_elements(p_lines) l
    join public.products p on p.id = (l->>'product_id')::uuid
    where p.vendor_id = v_vendor;

    insert into public.order_events(order_id, actor_role, to_status, note)
    values (
      v_order, 'system',
      (case when v_cash then 'awaiting_vendor' else 'pending_payment' end)::public.order_status,
      'order placed'
    );

    v_orders := v_orders || to_jsonb(v_order);
  end loop;

  update public.checkout_groups g
  set subtotal_cents = s.sub,
      discount_cents = s.dsc,
      delivery_fee_cents = s.fee,
      total_cents = s.sub - s.dsc + s.fee + g.service_fee_cents
  from (
    select sum(subtotal_cents) sub, sum(discount_cents) dsc, sum(delivery_fee_cents) fee
    from public.orders where group_id = v_group
  ) s
  where g.id = v_group;

  return jsonb_build_object('group_id', v_group, 'code', v_code, 'order_ids', v_orders);
end
$$;

revoke all on function public.place_checkout(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, int, jsonb, jsonb, int
) from public, anon, authenticated;
grant execute on function public.place_checkout(
  uuid, public.fulfilment_type, public.payment_method, text, text, double precision,
  double precision, text, text, int, jsonb, jsonb, int
) to service_role;
