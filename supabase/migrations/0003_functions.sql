-- ============ place_checkout ============
-- Called ONLY by the server (service role). Locks products, validates price/availability/stock,
-- decrements stock, creates the group and one order per vendor. Raises coded exceptions:
--   unavailable:<pid> | price_changed:<pid> | insufficient_stock:<pid> | vendor_closed:<vid>
--   no_delivery:<vid> | no_collection:<vid> | bad_quantity | no_customer
create or replace function place_checkout(
  p_customer uuid,
  p_fulfilment fulfilment_type,
  p_payment payment_method,
  p_contact_name text,
  p_contact_phone text,
  p_lat double precision,
  p_lng double precision,
  p_landmark text,
  p_note text,
  p_service_fee_cents int,
  p_vendor_delivery_fees jsonb,   -- {"<vendor_uuid>": cents}
  p_lines jsonb,                  -- [{product_id, quantity, unit_price_cents, discount_cents, promotion_id}]
  p_expires_minutes int
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_group  uuid := gen_random_uuid();
  v_code   text := 'FM-' || upper(substr(encode(gen_random_bytes(5), 'hex'), 1, 6));
  r        record;
  prod     products%rowtype;
  v_vendor uuid; v_order uuid;
  v_sub int; v_dsc int; v_fee int; v_imm boolean;
  v_orders jsonb := '[]'::jsonb;
  v_cash   boolean := (p_payment = 'cash');
begin
  if p_customer is null then raise exception 'no_customer'; end if;

  -- 1) validate, lock (ordered by product id to avoid deadlocks), decrement stock
  for r in
    select (l->>'product_id')::uuid as pid, (l->>'quantity')::int as qty, (l->>'unit_price_cents')::int as unit
    from jsonb_array_elements(p_lines) l order by 1
  loop
    if r.qty < 1 or r.qty > 50 then raise exception 'bad_quantity'; end if;
    select * into prod from products where id = r.pid and deleted_at is null for update;
    if not found or not prod.is_available then raise exception 'unavailable:%', r.pid; end if;
    if prod.price_cents <> r.unit then raise exception 'price_changed:%', r.pid; end if;
    if not vendor_is_open_now(prod.vendor_id) then raise exception 'vendor_closed:%', prod.vendor_id; end if;
    if p_fulfilment = 'delivery' and not (select accepts_delivery from vendors where id = prod.vendor_id) then
      raise exception 'no_delivery:%', prod.vendor_id; end if;
    if p_fulfilment = 'collection' and not (select accepts_collection from vendors where id = prod.vendor_id) then
      raise exception 'no_collection:%', prod.vendor_id; end if;
    if prod.track_stock then
      if prod.stock_count < r.qty then raise exception 'insufficient_stock:%', r.pid; end if;
      update products set stock_count = stock_count - r.qty where id = r.pid;
    end if;
  end loop;

  -- 2) group
  insert into checkout_groups(id, customer_id, public_code, fulfilment, payment_method, contact_name, contact_phone_e164,
     delivery_location, delivery_landmark, delivery_note, service_fee_cents, payment_status, expires_at)
  values (v_group, p_customer, v_code, p_fulfilment, p_payment, p_contact_name, p_contact_phone,
     case when p_fulfilment = 'delivery' then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography end,
     p_landmark, p_note,
     case when v_cash then 0 else p_service_fee_cents end,
     case when v_cash then 'not_applicable'::payment_status else 'unpaid'::payment_status end,
     now() + make_interval(mins => p_expires_minutes));

  -- 3) one order per vendor
  for v_vendor in
    select distinct p.vendor_id from jsonb_array_elements(p_lines) l
    join products p on p.id = (l->>'product_id')::uuid
  loop
    select coalesce(sum((l->>'unit_price_cents')::int * (l->>'quantity')::int), 0),
           coalesce(sum(coalesce((l->>'discount_cents')::int, 0)), 0),
           bool_and(p.ready_now)
      into v_sub, v_dsc, v_imm
    from jsonb_array_elements(p_lines) l join products p on p.id = (l->>'product_id')::uuid
    where p.vendor_id = v_vendor;

    v_fee := case when p_fulfilment = 'delivery'
                  then coalesce((p_vendor_delivery_fees ->> v_vendor::text)::int, 0) else 0 end;

    insert into orders(group_id, vendor_id, customer_id, status, fulfilment, is_immediate,
                       subtotal_cents, discount_cents, delivery_fee_cents, total_cents, vendor_earnings_cents, awaiting_since)
    values (v_group, v_vendor, p_customer,
            (case when v_cash then 'awaiting_vendor' else 'pending_payment' end)::order_status,
            p_fulfilment, coalesce(v_imm, false),
            v_sub, v_dsc, v_fee, v_sub - v_dsc + v_fee, v_sub - v_dsc,
            case when v_cash then now() end)
    returning id into v_order;

    insert into order_items(order_id, product_id, name_snapshot, unit_price_cents, quantity, discount_cents, line_total_cents, promotion_id)
    select v_order, p.id, p.name, (l->>'unit_price_cents')::int, (l->>'quantity')::int,
           coalesce((l->>'discount_cents')::int, 0),
           (l->>'unit_price_cents')::int * (l->>'quantity')::int - coalesce((l->>'discount_cents')::int, 0),
           nullif(l->>'promotion_id', '')::uuid
    from jsonb_array_elements(p_lines) l join products p on p.id = (l->>'product_id')::uuid
    where p.vendor_id = v_vendor;

    insert into order_events(order_id, actor_role, to_status, note)
    values (v_order, 'system',
            (case when v_cash then 'awaiting_vendor' else 'pending_payment' end)::order_status, 'order placed');

    v_orders := v_orders || to_jsonb(v_order);
  end loop;

  -- 4) group totals
  update checkout_groups g
     set subtotal_cents = s.sub, discount_cents = s.dsc, delivery_fee_cents = s.fee,
         total_cents = s.sub - s.dsc + s.fee + g.service_fee_cents
    from (select sum(subtotal_cents) sub, sum(discount_cents) dsc, sum(delivery_fee_cents) fee
            from orders where group_id = v_group) s
   where g.id = v_group;

  return jsonb_build_object('group_id', v_group, 'code', v_code, 'order_ids', v_orders);
end $$;
revoke all on function place_checkout from public, anon, authenticated;
grant execute on function place_checkout to service_role;

-- ============ stock release (idempotent) ============
create or replace function release_order_stock(p_order uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update orders set stock_released = true where id = p_order and stock_released = false;
  if not found then return false; end if;
  update products p set stock_count = p.stock_count + oi.quantity
    from order_items oi
   where oi.order_id = p_order and oi.product_id = p.id and p.track_stock;
  return true;
end $$;
revoke all on function release_order_stock from public, anon, authenticated;
grant execute on function release_order_stock to service_role;

-- ============ payment success (idempotent) ============
-- returns: ok | already_paid | late | not_found
-- 'late' means the group already expired: the money arrived but orders are dead. The caller MUST refund.
create or replace function mark_group_paid(p_group uuid, p_provider text, p_reference text) returns text
language plpgsql security definer set search_path = public as $$
declare g checkout_groups%rowtype; n_dead int;
begin
  select * into g from checkout_groups where id = p_group for update;
  if not found then return 'not_found'; end if;
  if g.payment_status = 'paid' then return 'already_paid'; end if;

  update checkout_groups set payment_status = 'paid', provider = p_provider,
         provider_reference = p_reference, paid_at = now() where id = p_group;

  select count(*) into n_dead from orders where group_id = p_group and status <> 'pending_payment';
  if n_dead > 0 then return 'late'; end if;

  update orders set status = 'awaiting_vendor', awaiting_since = now() where group_id = p_group and status = 'pending_payment';

  insert into ledger_entries(vendor_id, order_id, type, amount_cents, memo)
    select vendor_id, id, 'sale', vendor_earnings_cents, 'Order #' || number from orders where group_id = p_group;

  insert into order_events(order_id, actor_role, from_status, to_status, note)
    select id, 'system', 'pending_payment', 'awaiting_vendor', 'payment received' from orders where group_id = p_group;

  return 'ok';
end $$;
revoke all on function mark_group_paid from public, anon, authenticated;
grant execute on function mark_group_paid to service_role;

-- ============ expire unpaid orders (called by the sweep) ============
create or replace function expire_unpaid_orders() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    with ex as (
      update orders o set status = 'expired', cancelled_at = now(), cancel_reason = 'payment timeout'
        from checkout_groups g
       where o.group_id = g.id and o.status = 'pending_payment'
         and g.payment_status = 'unpaid' and g.expires_at < now()
      returning o.id
    ) select id from ex
  loop
    perform release_order_stock(r.id);
    insert into order_events(order_id, actor_role, from_status, to_status, note)
      values (r.id, 'system', 'pending_payment', 'expired', 'payment timeout');
    n := n + 1;
  end loop;
  update checkout_groups set payment_status = 'failed' where payment_status = 'unpaid' and expires_at < now();
  return n;
end $$;
revoke all on function expire_unpaid_orders from public, anon, authenticated;
grant execute on function expire_unpaid_orders to service_role;

-- ============ nearby vendors (server-only) ============
-- Distance uses approx_location for vendors that hide their exact location, and is rounded to 100 m.
create or replace function nearby_vendors(
  p_lat double precision, p_lng double precision,
  p_radius_m int default 6000, p_category uuid default null)
returns table (vendor_id uuid, distance_m int, is_open boolean)
language sql stable security definer set search_path = public as $$
  with me as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography as g),
  v as (
    select v.id, v.category_id,
           case when v.hide_exact_location then vp.approx_location else vp.location end as loc
    from vendors v join vendor_private vp on vp.vendor_id = v.id
    where v.status = 'active' and vp.location_confirmed_at is not null
  )
  select v.id,
         (round(st_distance(v.loc, me.g) / 100) * 100)::int,
         vendor_is_open_now(v.id)
  from v, me
  where v.loc is not null
    and (p_category is null or v.category_id = p_category)
    and st_dwithin(v.loc, me.g, p_radius_m)
  order by 3 desc, 2 asc;
$$;
revoke all on function nearby_vendors from public, anon, authenticated;
grant execute on function nearby_vendors to service_role;

-- ============ merge guest into real account ============
create or replace function merge_customers(p_from uuid, p_to uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_from = p_to then return; end if;
  update checkout_groups    set customer_id = p_to where customer_id = p_from;
  update orders             set customer_id = p_to where customer_id = p_from;
  update customer_addresses set customer_id = p_to where customer_id = p_from;
  update wa_contacts        set user_id     = p_to where user_id     = p_from;
  delete from push_subscriptions where user_id = p_from;
  update profiles set phone_e164 = null where id = p_from;   -- free the unique phone
  update profiles t set phone_e164 = coalesce(t.phone_e164, f.phone_e164),
                        phone_verified = t.phone_verified or f.phone_verified
    from profiles f where t.id = p_to and f.id = p_from;
end $$;
revoke all on function merge_customers from public, anon, authenticated;
grant execute on function merge_customers to service_role;

-- ============ analytics (called server-side with a vendor id) ============
create or replace function vendor_top_items(p_vendor uuid, p_from timestamptz, p_to timestamptz)
returns table (product_id uuid, name text, units bigint, revenue_cents bigint)
language sql stable as $$
  select oi.product_id, max(oi.name_snapshot), sum(oi.quantity), sum(oi.line_total_cents)
  from order_items oi join orders o on o.id = oi.order_id
  where o.vendor_id = p_vendor and o.status in ('delivered','collected') and o.created_at >= p_from and o.created_at < p_to
  group by oi.product_id order by 4 desc limit 20;
$$;

create or replace function vendor_sales_by_day(p_vendor uuid, p_from timestamptz, p_to timestamptz)
returns table (day date, orders bigint, revenue_cents bigint)
language sql stable as $$
  select (o.created_at at time zone 'Africa/Johannesburg')::date, count(*), sum(o.vendor_earnings_cents)
  from orders o
  where o.vendor_id = p_vendor and o.status in ('delivered','collected') and o.created_at >= p_from and o.created_at < p_to
  group by 1 order by 1;
$$;

create or replace function vendor_sales_by_hour(p_vendor uuid, p_from timestamptz, p_to timestamptz)
returns table (hour int, orders bigint, revenue_cents bigint)
language sql stable as $$
  select extract(hour from (o.created_at at time zone 'Africa/Johannesburg'))::int, count(*), sum(o.vendor_earnings_cents)
  from orders o
  where o.vendor_id = p_vendor and o.status in ('delivered','collected') and o.created_at >= p_from and o.created_at < p_to
  group by 1 order by 1;
$$;

create or replace function vendor_promo_performance(p_vendor uuid, p_from timestamptz, p_to timestamptz)
returns table (promotion_id uuid, name text, uses bigint, discount_given_cents bigint, revenue_cents bigint)
language sql stable as $$
  select pr.id, pr.name, count(distinct o.id), sum(oi.discount_cents), sum(oi.line_total_cents)
  from order_items oi join orders o on o.id = oi.order_id join promotions pr on pr.id = oi.promotion_id
  where o.vendor_id = p_vendor and o.status in ('delivered','collected') and o.created_at >= p_from and o.created_at < p_to
  group by pr.id, pr.name order by 5 desc;
$$;

