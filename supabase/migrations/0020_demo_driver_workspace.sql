alter table driver_profiles
  add column if not exists is_demo boolean not null default false;

alter table orders
  add column if not exists is_demo boolean not null default false;

update orders o
set is_demo = true
from checkout_groups g, vendors v
where g.id = o.group_id
  and v.id = o.vendor_id
  and g.provider = 'demo'
  and g.public_code like 'FM-DEMO-%'
  and v.slug = 'mmas-home-kitchen';

create or replace function my_driver_is_demo() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_demo from driver_profiles where user_id = auth.uid()), false)
$$;

revoke all on function my_driver_is_demo() from public, anon;
grant execute on function my_driver_is_demo() to authenticated;

drop policy orders_read on orders;
create policy orders_read on orders for select using (
  customer_id = auth.uid()
  or vendor_id = my_vendor_id()
  or driver_id = auth.uid()
  or (auth_role() = 'driver' and driver_id is null
      and status in ('preparing','ready') and fulfilment = 'delivery'
      and is_demo = my_driver_is_demo()
      and (not is_demo or customer_id = auth.uid()))
);

create table if not exists driver_demo_wallet_entries (
  id           uuid primary key default gen_random_uuid(),
  driver_id    uuid not null references driver_profiles(user_id) on delete cascade,
  order_id     uuid not null references orders(id) on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  status       text not null check (status in ('pending','available')),
  memo         text not null,
  created_at   timestamptz not null default now(),
  unique (driver_id, order_id)
);

alter table driver_demo_wallet_entries enable row level security;
revoke all on driver_demo_wallet_entries from public, anon, authenticated;
grant select, insert, update on driver_demo_wallet_entries to service_role;
grant execute on function seed_demo_vendor_order_history() to service_role;

create or replace function seed_demo_driver_workspace() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_vendor uuid;
  v_index int;
  v_product record;
  v_group uuid;
  v_order uuid;
  v_created timestamptz;
  v_quantity int;
  v_subtotal int;
  v_earning int;
begin
  if tg_op = 'UPDATE' and old.is_demo then
    return new;
  end if;
  if not new.is_demo then
    return new;
  end if;

  select id into v_vendor
  from vendors
  where slug = 'mmas-home-kitchen' and is_demo;
  if not found then
    raise exception 'Apply migration 0018 before creating the demo driver.';
  end if;

  for v_index in 1..14 loop
    select id, name, price_cents into v_product
    from products
    where vendor_id = v_vendor and deleted_at is null
    order by sort_order, id
    limit 1 offset ((v_index - 1) % 5);
    if not found then
      raise exception 'The demo vendor menu is incomplete; apply migration 0018 before creating the demo driver.';
    end if;

    v_group := md5('demo-driver:' || new.user_id::text || ':history-group:' || v_index)::uuid;
    v_order := md5('demo-driver:' || new.user_id::text || ':history-order:' || v_index)::uuid;
    v_created := date_trunc('day', now())
      - ((15 - v_index) * interval '1 day')
      - (((v_index * 41) % 360) * interval '1 minute');
    v_quantity := case when v_index % 3 = 0 then 2 else 1 end;
    v_subtotal := v_product.price_cents * v_quantity;
    v_earning := 1700 + ((v_index % 4) * 200);

    insert into checkout_groups (
      id, customer_id, public_code, fulfilment, payment_method, contact_name,
      contact_phone_e164, delivery_location, delivery_landmark, delivery_note,
      subtotal_cents, delivery_fee_cents, service_fee_cents, total_cents,
      payment_status, provider, provider_reference, paid_at, expires_at, created_at
    ) values (
      v_group, new.user_id,
      'DRV-DEMO-' || left(new.user_id::text, 8) || '-H' || lpad(v_index::text, 2, '0'),
      'delivery', 'card', 'Demo Customer ' || lpad(v_index::text, 2, '0'),
      '+27000000000',
      st_setsrid(st_makepoint(29.501::double precision + v_index * 0.0002::double precision, -24.201::double precision - v_index * 0.0002::double precision), 4326)::geography,
      'Fictional Lebowakgomo delivery point', 'Demo destination; no real customer.',
      v_subtotal, 1200, 400, v_subtotal + 1600, 'paid', 'demo',
      'SAMPLE-ONLY-NO-REAL-PAYMENT', v_created + interval '1 minute',
      v_created + interval '15 minutes', v_created
    ) on conflict (id) do nothing;

    insert into orders (
      id, group_id, vendor_id, customer_id, driver_id, driver_claimed_at, is_demo,
      status, fulfilment, is_immediate, subtotal_cents, discount_cents,
      delivery_fee_cents, total_cents, vendor_earnings_cents, prep_minutes,
      awaiting_since, accepted_at, ready_eta, ready_at, picked_up_at,
      out_for_delivery_at, delivered_at, created_at, updated_at
    ) values (
      v_order, v_group, v_vendor, new.user_id, new.user_id, v_created, true,
      'delivered', 'delivery', false, v_subtotal, 0, 1200, v_subtotal + 1600,
      v_subtotal, 25, v_created, v_created + interval '5 minutes',
      v_created + interval '25 minutes', v_created + interval '25 minutes',
      v_created + interval '35 minutes', v_created + interval '35 minutes',
      v_created + interval '60 minutes', v_created, v_created + interval '60 minutes'
    ) on conflict (id) do nothing
    returning id into v_order;

    if not found then
      continue;
    end if;

    insert into order_items (
      order_id, product_id, name_snapshot, unit_price_cents, quantity,
      discount_cents, line_total_cents
    ) values (
      v_order, v_product.id, v_product.name, v_product.price_cents,
      v_quantity, 0, v_subtotal
    ) on conflict (order_id, product_id) do nothing;

    insert into order_events (
      id, order_id, actor_id, actor_role, from_status, to_status, note, created_at
    ) values (
      md5(v_order::text || ':demo-delivered')::uuid, v_order, new.user_id,
      'system', 'out_for_delivery', 'delivered',
      'Fictional demo delivery history; no real delivery occurred.',
      v_created + interval '60 minutes'
    ) on conflict (id) do nothing;

    insert into driver_demo_wallet_entries (
      driver_id, order_id, amount_cents, status, memo, created_at
    ) values (
      new.user_id, v_order, v_earning, 'available',
      'Fictional demo delivery earning; not withdrawable.',
      v_created + interval '60 minutes'
    ) on conflict (driver_id, order_id) do nothing;
  end loop;

  select id, name, price_cents into v_product
  from products
  where vendor_id = v_vendor and deleted_at is null
  order by sort_order, id limit 1;
  if not found then
    raise exception 'The demo vendor menu is empty.';
  end if;

  v_group := md5('demo-driver:' || new.user_id::text || ':current-group')::uuid;
  v_order := md5('demo-driver:' || new.user_id::text || ':current-order')::uuid;
  v_created := now() - interval '50 minutes';
  v_subtotal := v_product.price_cents;

  insert into checkout_groups (
    id, customer_id, public_code, fulfilment, payment_method, contact_name,
    contact_phone_e164, delivery_location, delivery_landmark, delivery_note,
    subtotal_cents, delivery_fee_cents, service_fee_cents, total_cents,
    payment_status, provider, provider_reference, paid_at, expires_at, created_at
  ) values (
    v_group, new.user_id, 'DRV-DEMO-' || left(new.user_id::text, 8) || '-CURRENT',
    'delivery', 'card', 'Demo Customer', '+27000000000',
    st_setsrid(st_makepoint(29.505::double precision, -24.205::double precision), 4326)::geography,
    'Fictional Lebowakgomo delivery point', 'Demo destination; no real customer.',
    v_subtotal, 1200, 400, v_subtotal + 1600, 'paid', 'demo',
    'SAMPLE-ONLY-NO-REAL-PAYMENT', v_created + interval '1 minute',
    v_created + interval '15 minutes', v_created
  ) on conflict (id) do nothing;

  insert into orders (
    id, group_id, vendor_id, customer_id, driver_id, driver_claimed_at, is_demo,
    status, fulfilment, is_immediate, subtotal_cents, discount_cents,
    delivery_fee_cents, total_cents, vendor_earnings_cents, prep_minutes,
    awaiting_since, accepted_at, ready_eta, ready_at, picked_up_at,
    out_for_delivery_at, created_at, updated_at
  ) values (
    v_order, v_group, v_vendor, new.user_id, new.user_id, v_created + interval '20 minutes', true,
    'out_for_delivery', 'delivery', false, v_subtotal, 0, 1200,
    v_subtotal + 1600, v_subtotal, 25, v_created, v_created + interval '5 minutes',
    v_created + interval '25 minutes', v_created + interval '25 minutes',
    v_created + interval '30 minutes', v_created + interval '35 minutes',
    v_created, now()
  ) on conflict (id) do nothing;

  insert into order_items (
    order_id, product_id, name_snapshot, unit_price_cents, quantity,
    discount_cents, line_total_cents
  ) values (
    v_order, v_product.id, v_product.name, v_product.price_cents, 1, 0, v_subtotal
  ) on conflict (order_id, product_id) do nothing;

  insert into order_events (
    id, order_id, actor_id, actor_role, from_status, to_status, note, created_at
  ) values (
    md5(v_order::text || ':demo-on-the-way')::uuid, v_order, new.user_id,
    'system', 'picked_up', 'out_for_delivery',
    'Fictional current demo delivery; no real delivery occurred.', now()
  ) on conflict (id) do nothing;

  insert into order_pins (order_id, kind, pin)
  values (v_order, 'pickup', '654321'), (v_order, 'customer', '123456')
  on conflict (order_id, kind) do nothing;

  insert into driver_demo_wallet_entries (driver_id, order_id, amount_cents, status, memo)
  values (new.user_id, v_order, 2200, 'pending', 'Fictional current delivery estimate; not withdrawable.')
  on conflict (driver_id, order_id) do nothing;

  v_group := md5('demo-driver:' || new.user_id::text || ':inbound-group')::uuid;
  v_order := md5('demo-driver:' || new.user_id::text || ':inbound-order')::uuid;
  v_created := now() - interval '18 minutes';
  v_subtotal := v_product.price_cents;

  insert into checkout_groups (
    id, customer_id, public_code, fulfilment, payment_method, contact_name,
    contact_phone_e164, delivery_location, delivery_landmark, delivery_note,
    subtotal_cents, delivery_fee_cents, service_fee_cents, total_cents,
    payment_status, provider, provider_reference, paid_at, expires_at, created_at
  ) values (
    v_group, new.user_id, 'DRV-DEMO-' || left(new.user_id::text, 8) || '-INBOUND',
    'delivery', 'card', 'Demo Customer', '+27000000000',
    st_setsrid(st_makepoint(29.498::double precision, -24.198::double precision), 4326)::geography,
    'Fictional Lebowakgomo delivery point', 'Demo destination; no real customer.',
    v_subtotal, 1200, 400, v_subtotal + 1600, 'paid', 'demo',
    'SAMPLE-ONLY-NO-REAL-PAYMENT', v_created + interval '1 minute',
    v_created + interval '15 minutes', v_created
  ) on conflict (id) do nothing;

  insert into orders (
    id, group_id, vendor_id, customer_id, is_demo, status, fulfilment,
    is_immediate, subtotal_cents, discount_cents, delivery_fee_cents,
    total_cents, vendor_earnings_cents, prep_minutes, awaiting_since,
    accepted_at, ready_eta, ready_at, created_at, updated_at
  ) values (
    v_order, v_group, v_vendor, new.user_id, true, 'ready', 'delivery', false,
    v_subtotal, 0, 1200, v_subtotal + 1600, v_subtotal, 20,
    v_created, v_created + interval '3 minutes', v_created + interval '15 minutes',
    v_created + interval '15 minutes', v_created, now()
  ) on conflict (id) do nothing;

  insert into order_items (
    order_id, product_id, name_snapshot, unit_price_cents, quantity,
    discount_cents, line_total_cents
  ) values (
    v_order, v_product.id, v_product.name, v_product.price_cents, 1, 0, v_subtotal
  ) on conflict (order_id, product_id) do nothing;

  insert into order_events (
    id, order_id, actor_id, actor_role, from_status, to_status, note, created_at
  ) values (
    md5(v_order::text || ':demo-ready')::uuid, v_order, new.user_id,
    'system', 'preparing', 'ready',
    'Fictional inbound demo delivery; no real delivery occurred.',
    v_created + interval '15 minutes'
  ) on conflict (id) do nothing;

  insert into order_pins (order_id, kind, pin)
  values (v_order, 'pickup', '654321'), (v_order, 'customer', '123456')
  on conflict (order_id, kind) do nothing;

  return new;
end $$;

revoke all on function seed_demo_driver_workspace() from public, anon, authenticated;
grant execute on function seed_demo_driver_workspace() to service_role;

create trigger seed_demo_driver_workspace_after_setup
after insert or update on driver_profiles
for each row execute function seed_demo_driver_workspace();
