alter table profiles            enable row level security;
alter table platform_settings   enable row level security;
alter table categories          enable row level security;
alter table vendors             enable row level security;
alter table vendor_private      enable row level security;
alter table vendor_hours        enable row level security;
alter table products            enable row level security;
alter table product_images      enable row level security;
alter table vendor_claim_tokens enable row level security;     -- no policies: service role only
alter table driver_profiles     enable row level security;     -- no policies: service role only
alter table customer_addresses  enable row level security;
alter table checkout_groups     enable row level security;
alter table orders              enable row level security;
alter table order_items         enable row level security;
alter table order_events        enable row level security;
alter table payment_events      enable row level security;     -- no policies
alter table refunds             enable row level security;     -- no policies
alter table payouts             enable row level security;
alter table ledger_entries      enable row level security;
alter table promotions          enable row level security;
alter table promotion_items     enable row level security;
alter table wa_contacts         enable row level security;     -- no policies
alter table wa_messages         enable row level security;     -- no policies
alter table wa_sessions         enable row level security;     -- no policies
alter table push_subscriptions  enable row level security;
alter table notification_outbox enable row level security;     -- no policies

create or replace function my_vendor_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from vendors where owner_id = auth.uid()
$$;

-- reads only. EVERY write goes through the server with the service role.
create policy profiles_self        on profiles           for select using (id = auth.uid());
create policy categories_public    on categories         for select using (is_active);
create policy vendors_public       on vendors            for select using (status = 'active' or owner_id = auth.uid());
create policy vendor_private_owner on vendor_private     for select using (vendor_id = my_vendor_id());
create policy vendor_hours_read    on vendor_hours       for select using (
  exists (select 1 from vendors v where v.id = vendor_id and (v.status = 'active' or v.owner_id = auth.uid())));
create policy products_read        on products           for select using (deleted_at is null and
  exists (select 1 from vendors v where v.id = vendor_id and (v.status = 'active' or v.owner_id = auth.uid())));
create policy product_images_read  on product_images    for select using (
  exists (select 1 from products p join vendors v on v.id = p.vendor_id
          where p.id = product_id and p.deleted_at is null and (v.status = 'active' or v.owner_id = auth.uid())));
create policy addresses_self       on customer_addresses for select using (customer_id = auth.uid());
create policy groups_customer      on checkout_groups    for select using (customer_id = auth.uid());
create policy orders_read          on orders             for select using (
  customer_id = auth.uid()
  or vendor_id = my_vendor_id()
  or driver_id = auth.uid()
  or (auth_role() = 'driver' and driver_id is null and status in ('preparing','ready') and fulfilment = 'delivery'));
create policy order_items_read     on order_items        for select using (
  exists (select 1 from orders o where o.id = order_id));       -- inherits orders_read via RLS
create policy order_events_read    on order_events       for select using (
  exists (select 1 from orders o where o.id = order_id));
create policy payouts_owner        on payouts            for select using (vendor_id = my_vendor_id());
create policy ledger_owner         on ledger_entries     for select using (vendor_id = my_vendor_id());
create policy promotions_read      on promotions         for select using (
  vendor_id = my_vendor_id() or (is_active and starts_at <= now() and (ends_at is null or ends_at > now())
    and exists (select 1 from vendors v where v.id = vendor_id and v.status = 'active')));
create policy promotion_items_read on promotion_items    for select using (
  exists (select 1 from promotions p where p.id = promotion_id));
create policy push_self            on push_subscriptions for select using (user_id = auth.uid());

-- Realtime: vendors watch orders, drivers watch the board, customers watch orders + live stock.
alter publication supabase_realtime add table orders;
alter publication supabase_realtime add table products;

