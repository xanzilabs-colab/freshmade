insert into platform_settings(key, value) values
  ('pin_length',             '6'),
  ('pin_max_attempts',       '5'),
  ('no_show_after_minutes',  '45'),
  ('cash_unlock_min_orders', '2'),
  ('cash_max_strikes',       '2')
on conflict (key) do nothing;

create table order_pins (
  order_id   uuid not null references orders(id) on delete cascade,
  kind       text not null check (kind in ('pickup','customer')),
  pin        text not null,
  attempts   int  not null default 0,
  created_at timestamptz not null default now(),
  primary key (order_id, kind)
);
alter table order_pins enable row level security;

-- pickup PIN: the order's vendor and the driver who claimed it. Never the customer.
create policy pins_pickup on order_pins for select using (
  kind = 'pickup' and exists (select 1 from orders o where o.id = order_id
    and (o.vendor_id = my_vendor_id() or o.driver_id = auth.uid())));

-- customer PIN: the customer who owns the order. The vendor too, but ONLY for collection orders. Never a driver.
create policy pins_customer on order_pins for select using (
  kind = 'customer' and exists (select 1 from orders o where o.id = order_id
    and (o.customer_id = auth.uid() or (o.fulfilment = 'collection' and o.vendor_id = my_vendor_id()))));

-- Cash for collection is allowed only for customers who have earned it. Server-side only.
create or replace function cash_eligible(p_user uuid, p_phone text) returns boolean
language sql stable security definer set search_path = public as $$
  select
    coalesce((select phone_verified and phone_e164 = p_phone from profiles where id = p_user), false)
    and (select count(*) from orders o join checkout_groups g on g.id = o.group_id
          where g.contact_phone_e164 = p_phone and o.status in ('delivered','collected'))
        >= coalesce((select (value #>> '{}')::int from platform_settings where key = 'cash_unlock_min_orders'), 2)
    and (select count(*) from orders o join checkout_groups g on g.id = o.group_id
          where g.contact_phone_e164 = p_phone and o.status = 'no_show'
            and g.payment_method = 'cash' and o.created_at > now() - interval '90 days')
        < coalesce((select (value #>> '{}')::int from platform_settings where key = 'cash_max_strikes'), 2);
$$;
revoke all on function cash_eligible from public, anon, authenticated;
grant execute on function cash_eligible to service_role;


