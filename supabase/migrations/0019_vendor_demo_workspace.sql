create or replace function seed_demo_vendor_order_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_index int;
  v_product record;
  v_group uuid;
  v_order uuid;
  v_created timestamptz;
  v_quantity int;
  v_subtotal int;
  v_customer_name text;
begin
  if tg_op <> 'UPDATE'
     or old.owner_id is not null
     or new.owner_id is null
     or not new.is_demo
     or new.slug <> 'mmas-home-kitchen' then
    return new;
  end if;

  for v_index in 1..28 loop
    select id, name, price_cents into v_product
    from products
    where vendor_id = new.id and deleted_at is null
    order by sort_order, id
    limit 1 offset ((v_index - 1) % 5);
    if not found then
      raise exception 'Demo vendor menu is incomplete; apply migration 0018 before claiming this shop.';
    end if;

    v_group := md5('mmas-home-kitchen:demo-group:' || v_index)::uuid;
    v_order := md5('mmas-home-kitchen:demo-order:' || v_index)::uuid;
    v_created := now()
      - ((28 - v_index) * interval '1 day')
      - (((v_index * 53) % 600) * interval '1 minute');
    v_quantity := case when v_index % 3 = 0 then 2 else 1 end;
    v_subtotal := v_product.price_cents * v_quantity;
    v_customer_name := (array['Aunty Dineo', 'Kabelo M.', 'Lerato P.', 'Mpho R.', 'Thabo K.'])[((v_index - 1) % 5) + 1];

    insert into checkout_groups (
      id, customer_id, public_code, fulfilment, payment_method, contact_name,
      contact_phone_e164, subtotal_cents, delivery_fee_cents, service_fee_cents,
      total_cents, payment_status, provider, provider_reference, paid_at, expires_at, created_at
    ) values (
      v_group, new.owner_id, 'FM-DEMO-' || lpad(v_index::text, 4, '0'), 'delivery', 'card',
      v_customer_name, new.whatsapp_e164, v_subtotal, 1200, 400,
      v_subtotal + 1600, 'paid', 'demo', 'SAMPLE-ONLY-NO-REAL-PAYMENT',
      v_created + interval '1 minute', v_created + interval '15 minutes', v_created
    ) on conflict (id) do nothing;

    insert into orders (
      id, group_id, vendor_id, customer_id, status, fulfilment, is_immediate,
      subtotal_cents, discount_cents, delivery_fee_cents, total_cents,
      vendor_earnings_cents, prep_minutes, awaiting_since, accepted_at,
      ready_eta, ready_at, picked_up_at, out_for_delivery_at, delivered_at,
      created_at, updated_at
    ) values (
      v_order, v_group, new.id, new.owner_id, 'delivered', 'delivery', false,
      v_subtotal, 0, 1200, v_subtotal + 1600, v_subtotal, 25,
      v_created, v_created + interval '5 minutes', v_created + interval '30 minutes',
      v_created + interval '30 minutes', v_created + interval '40 minutes',
      v_created + interval '40 minutes', v_created + interval '65 minutes',
      v_created, v_created + interval '65 minutes'
    ) on conflict (id) do nothing
    returning id into v_order;

    if not found then
      continue;
    end if;

    insert into order_items (
      order_id, product_id, name_snapshot, unit_price_cents, quantity,
      discount_cents, line_total_cents
    ) values (
      v_order, v_product.id, v_product.name, v_product.price_cents, v_quantity,
      0, v_subtotal
    );

    insert into order_events (
      order_id, actor_id, actor_role, from_status, to_status, note, created_at
    ) values (
      v_order, new.owner_id, 'system', 'pending_payment', 'delivered',
      'Fictional demo order history. No customer order or payment occurred.',
      v_created + interval '65 minutes'
    );
  end loop;

  return new;
end $$;

revoke all on function seed_demo_vendor_order_history() from public, anon, authenticated;
grant execute on function seed_demo_vendor_order_history() to service_role;

create trigger seed_demo_vendor_history_after_claim
after update of owner_id on vendors
for each row execute function seed_demo_vendor_order_history();
