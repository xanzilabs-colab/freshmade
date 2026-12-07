create table product_option_groups (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references products(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  selection_type  text not null check (selection_type in ('single', 'multiple')),
  is_required     boolean not null default false,
  max_selections  int check (max_selections is null or max_selections between 1 and 20),
  sort_order      int not null default 0,
  check (selection_type <> 'single' or max_selections is null or max_selections = 1)
);

create table product_options (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid not null references product_option_groups(id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 60),
  price_delta_cents int not null default 0 check (price_delta_cents between 0 and 1000000),
  sort_order        int not null default 0,
  unique (group_id, name)
);

create index product_option_groups_product_idx on product_option_groups(product_id, sort_order);
create index product_options_group_idx on product_options(group_id, sort_order);
alter table product_option_groups enable row level security;
alter table product_options enable row level security;
revoke all on product_option_groups, product_options from public, anon, authenticated;
grant select, insert, update, delete on product_option_groups, product_options to service_role;

create or replace function replace_product_option_groups(p_product_id uuid, p_vendor_id uuid, p_groups jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group jsonb;
  v_option jsonb;
  v_group_id uuid;
  v_option_id uuid;
  v_group_order int;
  v_option_order int;
  v_option_count int;
begin
  if not exists (
    select 1 from products
    where id = p_product_id and vendor_id = p_vendor_id and deleted_at is null
  ) then
    raise exception 'product_not_found';
  end if;
  if jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) > 8 then
    raise exception 'invalid_option_groups';
  end if;

  for v_group, v_group_order in
    select value, (ordinality - 1)::int
    from jsonb_array_elements(p_groups) with ordinality as groups(value, ordinality)
  loop
    if jsonb_typeof(v_group->'options') <> 'array' then
      raise exception 'invalid_option_group';
    end if;
    select jsonb_array_length(v_group->'options') into v_option_count;
    if v_option_count < 1 or v_option_count > 20 then
      raise exception 'invalid_option_group';
    end if;

    select id into v_group_id
    from product_option_groups
    where product_id = p_product_id and name = v_group->>'name'
    for update;
    if found then
      update product_option_groups set
        selection_type = v_group->>'selection_type',
        is_required = coalesce((v_group->>'is_required')::boolean, false),
        max_selections = nullif(v_group->>'max_selections', '')::int,
        sort_order = v_group_order
      where id = v_group_id;
    else
      insert into product_option_groups(product_id, name, selection_type, is_required, max_selections, sort_order)
      values (
        p_product_id,
        v_group->>'name',
        v_group->>'selection_type',
        coalesce((v_group->>'is_required')::boolean, false),
        nullif(v_group->>'max_selections', '')::int,
        v_group_order
      )
      returning id into v_group_id;
    end if;

    for v_option, v_option_order in
      select value, (ordinality - 1)::int
      from jsonb_array_elements(v_group->'options') with ordinality as options(value, ordinality)
    loop
      select id into v_option_id
      from product_options
      where group_id = v_group_id and name = v_option->>'name'
      for update;
      if found then
        update product_options set
          price_delta_cents = coalesce((v_option->>'price_delta_cents')::int, 0),
          sort_order = v_option_order
        where id = v_option_id;
      else
        insert into product_options(group_id, name, price_delta_cents, sort_order)
        values (v_group_id, v_option->>'name', coalesce((v_option->>'price_delta_cents')::int, 0), v_option_order);
      end if;
    end loop;

    delete from product_options
    where group_id = v_group_id
      and name not in (select value->>'name' from jsonb_array_elements(v_group->'options'));
  end loop;

  delete from product_option_groups current_group
  where current_group.product_id = p_product_id
    and not exists (
      select 1
      from jsonb_array_elements(p_groups) incoming_group
      where incoming_group->>'name' = current_group.name
    );
end
$$;
revoke all on function replace_product_option_groups(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function replace_product_option_groups(uuid, uuid, jsonb) to service_role;

create or replace function save_vendor_menu_item(p_product_id uuid, p_vendor_id uuid, p_product jsonb, p_groups jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_id uuid;
begin
  if p_product_id is null then
    insert into products(
      vendor_id, name, description, menu_category, price_cents, is_available,
      ready_now, track_stock, stock_count, low_stock_threshold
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
      nullif(p_product->>'low_stock_threshold', '')::int
    )
    returning id into v_product_id;
  else
    update products set
      name = p_product->>'name',
      description = nullif(p_product->>'description', ''),
      menu_category = p_product->>'menu_category',
      price_cents = (p_product->>'price_cents')::int,
      is_available = (p_product->>'is_available')::boolean,
      ready_now = (p_product->>'ready_now')::boolean,
      track_stock = (p_product->>'track_stock')::boolean,
      stock_count = nullif(p_product->>'stock_count', '')::int,
      low_stock_threshold = nullif(p_product->>'low_stock_threshold', '')::int
    where id = p_product_id and vendor_id = p_vendor_id and deleted_at is null
    returning id into v_product_id;
    if v_product_id is null then raise exception 'product_not_found'; end if;
  end if;

  perform replace_product_option_groups(v_product_id, p_vendor_id, p_groups);
  return v_product_id;
end
$$;
revoke all on function save_vendor_menu_item(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function save_vendor_menu_item(uuid, uuid, jsonb, jsonb) to service_role;

alter table order_items add column options_snapshot jsonb not null default '[]'::jsonb;
alter table order_items drop constraint if exists order_items_order_id_product_id_key;
create index order_items_order_idx on order_items(order_id);

create or replace function release_order_stock(p_order uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update orders set stock_released = true where id = p_order and stock_released = false;
  if not found then return false; end if;
  update products p set stock_count = p.stock_count + oi.quantity
    from (
      select product_id, sum(quantity)::int as quantity
      from order_items
      where order_id = p_order
      group by product_id
    ) oi
   where oi.product_id = p.id and p.track_stock;
  return true;
end $$;
revoke all on function release_order_stock(uuid) from public, anon, authenticated;
grant execute on function release_order_stock(uuid) to service_role;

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
  p_vendor_delivery_fees jsonb,
  p_lines jsonb,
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
    select * into prod from products where id = r.pid and deleted_at is null for update;
    if not found or not prod.is_available then raise exception 'unavailable:%', r.pid; end if;
    if prod.price_cents <> r.base_unit then raise exception 'price_changed:%', r.pid; end if;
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

  insert into checkout_groups(id, customer_id, public_code, fulfilment, payment_method, contact_name, contact_phone_e164,
     delivery_location, delivery_landmark, delivery_note, service_fee_cents, payment_status, expires_at)
  values (v_group, p_customer, v_code, p_fulfilment, p_payment, p_contact_name, p_contact_phone,
     case when p_fulfilment = 'delivery' then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography end,
     p_landmark, p_note,
     case when v_cash then 0 else p_service_fee_cents end,
     case when v_cash then 'not_applicable'::payment_status else 'unpaid'::payment_status end,
     now() + make_interval(mins => p_expires_minutes));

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

    insert into order_items(order_id, product_id, name_snapshot, unit_price_cents, quantity, discount_cents, line_total_cents, promotion_id, options_snapshot)
    select v_order, p.id, p.name, (l->>'unit_price_cents')::int, (l->>'quantity')::int,
           coalesce((l->>'discount_cents')::int, 0),
           (l->>'unit_price_cents')::int * (l->>'quantity')::int - coalesce((l->>'discount_cents')::int, 0),
           nullif(l->>'promotion_id', '')::uuid,
           coalesce(l->'options_snapshot', '[]'::jsonb)
    from jsonb_array_elements(p_lines) l join products p on p.id = (l->>'product_id')::uuid
    where p.vendor_id = v_vendor;

    insert into order_events(order_id, actor_role, to_status, note)
    values (v_order, 'system',
            (case when v_cash then 'awaiting_vendor' else 'pending_payment' end)::order_status, 'order placed');

    v_orders := v_orders || to_jsonb(v_order);
  end loop;

  update checkout_groups g
     set subtotal_cents = s.sub, discount_cents = s.dsc, delivery_fee_cents = s.fee,
         total_cents = s.sub - s.dsc + s.fee + g.service_fee_cents
    from (select sum(subtotal_cents) sub, sum(discount_cents) dsc, sum(delivery_fee_cents) fee
            from orders where group_id = v_group) s
   where g.id = v_group;

  return jsonb_build_object('group_id', v_group, 'code', v_code, 'order_ids', v_orders);
end $$;
revoke all on function place_checkout(uuid, fulfilment_type, payment_method, text, text, double precision, double precision, text, text, int, jsonb, jsonb, int) from public, anon, authenticated;
grant execute on function place_checkout(uuid, fulfilment_type, payment_method, text, text, double precision, double precision, text, text, int, jsonb, jsonb, int) to service_role;
