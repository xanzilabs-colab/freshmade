create table if not exists public.campaign_placements (
  id text primary key,
  booking_tab text not null check (booking_tab in ('campaigns', 'shop_visibility')),
  placement_type text not null check (placement_type in (
    'hero_carousel', 'mid_banner', 'thin_strip', 'featured_partner_spotlight',
    'featured_store_card', 'sponsored_product', 'sponsored_collection', 'sponsored_listing'
  )),
  anchor_section_id text not null check (anchor_section_id in (
    'hero', 'quick_picks', 'popular_near_you', 'featured_stores', 'current_offers',
    'mid_banner_anchor', 'featured_partner', 'food_near_you', 'kotas_near_you',
    'sponsored_strip_anchor', 'from_local_menus', 'wings', 'sponsored_collection_anchor',
    'fresh_bakes', 'service_cards', 'gardens_local_market', 'all_stores'
  )),
  anchor_position text not null default 'inside' check (anchor_position in ('inside', 'after')),
  max_advertisers integer not null default 1 check (max_advertisers between 1 and 20),
  rotation_seconds integer not null default 0 check (rotation_seconds between 0 and 60),
  max_daily_impressions integer not null default 2000 check (max_daily_impressions between 1 and 1000000),
  price_per_day_cents integer not null default 0 check (price_per_day_cents >= 0),
  is_enabled boolean not null default false,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

insert into public.campaign_placements
  (id, booking_tab, placement_type, anchor_section_id, anchor_position, max_advertisers, rotation_seconds, price_per_day_cents, is_enabled)
values
  ('hero_carousel', 'campaigns', 'hero_carousel', 'hero', 'inside', 4, 5, 9000, true),
  ('mid_page_banner', 'campaigns', 'mid_banner', 'current_offers', 'after', 4, 6, 6000, true),
  ('sponsored_strip', 'campaigns', 'thin_strip', 'sponsored_strip_anchor', 'inside', 4, 5, 3500, true),
  ('featured_partner_spotlight', 'campaigns', 'featured_partner_spotlight', 'featured_partner', 'inside', 1, 0, 0, false),
  ('popular_near_you', 'shop_visibility', 'sponsored_product', 'popular_near_you', 'inside', 2, 0, 0, true),
  ('featured_stores', 'shop_visibility', 'featured_store_card', 'featured_stores', 'inside', 2, 0, 0, true),
  ('food_near_you', 'shop_visibility', 'featured_store_card', 'food_near_you', 'inside', 2, 0, 0, true),
  ('kotas_near_you', 'shop_visibility', 'sponsored_product', 'kotas_near_you', 'inside', 2, 0, 0, true),
  ('wings', 'shop_visibility', 'sponsored_product', 'wings', 'inside', 2, 0, 0, true),
  ('sponsored_collection', 'shop_visibility', 'sponsored_collection', 'sponsored_collection_anchor', 'inside', 4, 5, 0, false),
  ('fresh_bakes', 'shop_visibility', 'sponsored_product', 'fresh_bakes', 'inside', 2, 0, 0, true),
  ('gardens_local_market', 'shop_visibility', 'sponsored_product', 'gardens_local_market', 'inside', 2, 0, 0, true),
  ('all_stores', 'shop_visibility', 'featured_store_card', 'all_stores', 'inside', 2, 0, 0, true),
  ('legacy_sponsored_listing', 'campaigns', 'sponsored_listing', 'featured_stores', 'inside', 3, 0, 4500, false)
on conflict (id) do nothing;

create index if not exists campaign_placements_enabled_idx
  on public.campaign_placements (booking_tab, is_enabled, placement_type);

alter table public.campaign_placements enable row level security;
revoke all on public.campaign_placements from public, anon, authenticated;
grant select on public.campaign_placements to anon, authenticated;
grant select, insert, update, delete on public.campaign_placements to service_role;

drop policy if exists campaign_placements_public_read on public.campaign_placements;
create policy campaign_placements_public_read
  on public.campaign_placements for select
  to anon, authenticated using (is_enabled);

create table if not exists public.homepage_sections (
  id text primary key check (id in (
    'hero', 'quick_picks', 'popular_near_you', 'featured_stores', 'current_offers',
    'mid_banner_anchor', 'featured_partner', 'food_near_you', 'kotas_near_you',
    'sponsored_strip_anchor', 'from_local_menus', 'wings', 'sponsored_collection_anchor',
    'fresh_bakes', 'service_cards', 'gardens_local_market', 'all_stores'
  )),
  display_order integer not null check (display_order between 1 and 1000),
  is_enabled boolean not null default true,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  constraint homepage_sections_display_order_key unique (display_order) deferrable initially deferred
);

insert into public.homepage_sections (id, display_order)
values
  ('hero', 1),
  ('quick_picks', 2),
  ('popular_near_you', 3),
  ('featured_stores', 4),
  ('current_offers', 5),
  ('mid_banner_anchor', 6),
  ('featured_partner', 7),
  ('food_near_you', 8),
  ('kotas_near_you', 9),
  ('sponsored_strip_anchor', 10),
  ('from_local_menus', 11),
  ('wings', 12),
  ('sponsored_collection_anchor', 13),
  ('fresh_bakes', 14),
  ('service_cards', 15),
  ('gardens_local_market', 16),
  ('all_stores', 17)
on conflict (id) do nothing;

create or replace function public.reorder_homepage_sections(p_section_ids text[], p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if cardinality(p_section_ids) <> 17
    or (select count(distinct section_id) from unnest(p_section_ids) as ordered(section_id)) <> 17
    or (select count(*) from public.homepage_sections) <> 17
    or exists (
      select 1 from unnest(p_section_ids) as requested(section_id)
      where not exists (select 1 from public.homepage_sections section where section.id = requested.section_id)
    ) then
    raise exception 'invalid_homepage_section_order';
  end if;
  set constraints homepage_sections_display_order_key deferred;
  update public.homepage_sections section
  set display_order = ordered.ordinality,
      updated_by = p_user,
      updated_at = now()
  from unnest(p_section_ids) with ordinality as ordered(section_id, ordinality)
  where section.id = ordered.section_id;
end;
$$;
revoke all on function public.reorder_homepage_sections(text[], uuid) from public, anon, authenticated;
grant execute on function public.reorder_homepage_sections(text[], uuid) to service_role;

alter table public.homepage_sections enable row level security;
revoke all on public.homepage_sections from public, anon, authenticated;
grant select on public.homepage_sections to anon, authenticated;
grant select, insert, update, delete on public.homepage_sections to service_role;

drop policy if exists homepage_sections_public_read on public.homepage_sections;
create policy homepage_sections_public_read
  on public.homepage_sections for select
  to anon, authenticated using (is_enabled);

create table if not exists public.shop_visibility_pricing (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('featured_store_card', 'sponsored_product', 'sponsored_collection')),
  duration_days integer check (duration_days is null or duration_days in (1, 2, 3, 5, 7)),
  price_cents integer not null check (price_cents >= 0),
  is_bundle boolean not null default false,
  discount_from_days integer check (discount_from_days is null or discount_from_days > 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  is_active boolean not null default false,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  unique (type, duration_days)
);

insert into public.shop_visibility_pricing (type, duration_days, price_cents, is_bundle, is_active)
select types.type, durations.duration_days, durations.price_cents, durations.is_bundle, false
from (values
  ('featured_store_card'), ('sponsored_product'), ('sponsored_collection')
) as types(type)
cross join (values
  (1, 3500, false),
  (2, 6500, false),
  (3, 9000, false),
  (5, 15000, true),
  (7, 20000, true),
  (null::integer, 2500, false)
) as durations(duration_days, price_cents, is_bundle)
on conflict (type, duration_days) do nothing;
create unique index if not exists shop_visibility_pricing_custom_duration_idx
  on public.shop_visibility_pricing(type) where duration_days is null;

create table if not exists public.shop_visibility_discount_tiers (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('featured_store_card', 'sponsored_product', 'sponsored_collection')),
  discount_from_days integer not null check (discount_from_days >= 7),
  discount_percent numeric(5,2) not null check (discount_percent between 0 and 100),
  is_active boolean not null default false,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  unique (type, discount_from_days)
);

insert into public.shop_visibility_discount_tiers (type, discount_from_days, discount_percent, is_active)
select types.type, tiers.discount_from_days, tiers.discount_percent, false
from (values
  ('featured_store_card'), ('sponsored_product'), ('sponsored_collection')
) as types(type)
cross join (values (7, 0), (14, 10), (30, 20)) as tiers(discount_from_days, discount_percent)
on conflict (type, discount_from_days) do nothing;

alter table public.shop_visibility_pricing enable row level security;
alter table public.shop_visibility_discount_tiers enable row level security;
revoke all on public.shop_visibility_pricing from public, anon, authenticated;
revoke all on public.shop_visibility_discount_tiers from public, anon, authenticated;
grant select on public.shop_visibility_pricing, public.shop_visibility_discount_tiers to authenticated;
grant select, insert, update, delete on public.shop_visibility_pricing, public.shop_visibility_discount_tiers to service_role;

drop policy if exists shop_visibility_pricing_vendor_read on public.shop_visibility_pricing;
create policy shop_visibility_pricing_vendor_read on public.shop_visibility_pricing
  for select to authenticated using (
    is_active and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'vendor')
  );
drop policy if exists shop_visibility_discounts_vendor_read on public.shop_visibility_discount_tiers;
create policy shop_visibility_discounts_vendor_read on public.shop_visibility_discount_tiers
  for select to authenticated using (
    is_active and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'vendor')
  );

create table if not exists public.shop_visibility_bookings (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  type text not null check (type in ('featured_store_card', 'sponsored_product', 'sponsored_collection')),
  duration_days integer not null check (duration_days between 1 and 365),
  price_cents integer not null check (price_cents > 0),
  payment_method text not null check (payment_method in ('earnings', 'paystack')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'refunded')),
  paystack_reference text unique,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'pending_review', 'active', 'paused', 'rejected', 'expired', 'removed')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  moderation_note text
);
create index if not exists shop_visibility_booking_vendor_created_idx
  on public.shop_visibility_bookings (vendor_id, created_at desc);
create index if not exists shop_visibility_booking_live_idx
  on public.shop_visibility_bookings (type, status, starts_at, ends_at);

alter table public.shop_visibility_bookings enable row level security;
revoke all on public.shop_visibility_bookings from public, anon, authenticated;
grant select on public.shop_visibility_bookings to authenticated;
grant select, insert, update, delete on public.shop_visibility_bookings to service_role;

drop policy if exists shop_visibility_bookings_vendor_read on public.shop_visibility_bookings;
create policy shop_visibility_bookings_vendor_read on public.shop_visibility_bookings
  for select to authenticated using (
    exists (select 1 from public.vendors v where v.id = vendor_id and v.owner_id = auth.uid())
  );

create table if not exists public.section_snapshots (
  id uuid primary key default gen_random_uuid(),
  section_id text not null references public.homepage_sections(id) on delete cascade,
  zone_id text not null,
  card_ids uuid[] not null default '{}',
  captured_at timestamptz not null default now(),
  unique (section_id, zone_id)
);
create index if not exists section_snapshots_zone_captured_idx
  on public.section_snapshots (zone_id, captured_at desc);
alter table public.section_snapshots enable row level security;
revoke all on public.section_snapshots from public, anon, authenticated;
grant select, insert, update, delete on public.section_snapshots to service_role;

alter table public.vendors
  add column if not exists market_last_open_at timestamptz;

create or replace function public.refresh_zone_section_snapshots(p_zone uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_section text;
  v_vendor_ids uuid[];
  v_card_ids uuid[];
  v_written integer := 0;
begin
  update public.vendors v
  set market_last_open_at = now()
  where v.zone_id = p_zone
  and v.is_store_active
  and v.status::text in ('active', 'proxy_approved')
  and public.vendor_is_open_now(v.id)
  and (v.market_last_open_at is null or v.market_last_open_at < now() - interval '10 minutes');

  select array_agg(v.id order by v.checked_in_at desc nulls last, v.business_name)
    into v_vendor_ids
  from public.vendors v
  where v.zone_id = p_zone
    and v.is_store_active
    and v.status::text in ('active', 'proxy_approved')
    and v.market_last_open_at >= now() - interval '24 hours';

  if coalesce(cardinality(v_vendor_ids), 0) = 0 then return 0; end if;

  foreach v_section in array array[
    'hero', 'popular_near_you', 'featured_stores', 'current_offers', 'featured_partner',
    'food_near_you', 'kotas_near_you', 'from_local_menus', 'wings', 'fresh_bakes',
    'gardens_local_market', 'all_stores', 'service_cards'
  ] loop
    if v_section in ('featured_stores', 'current_offers', 'featured_partner', 'food_near_you', 'all_stores', 'service_cards') then
      v_card_ids := v_vendor_ids;
    else
      select array_agg(product.id order by product.created_at desc)
        into v_card_ids
      from public.products product
      where product.vendor_id = any(v_vendor_ids)
        and product.is_available
        and product.deleted_at is null
        and (not product.track_stock or coalesce(product.stock_count, 0) > 0)
        and case v_section
          when 'kotas_near_you' then lower(concat_ws(' ', product.name, product.menu_category)) like '%kota%'
          when 'wings' then lower(concat_ws(' ', product.name, product.menu_category)) like '%wing%'
          when 'fresh_bakes' then lower(concat_ws(' ', product.name, product.menu_category)) ~ 'bake|bread|cake|muffin'
          when 'gardens_local_market' then lower(concat_ws(' ', product.name, product.menu_category)) ~ 'garden|produce|vegetable|fruit|plant'
          else true
        end;
    end if;

    if coalesce(cardinality(v_card_ids), 0) = 0 then continue; end if;
    insert into public.section_snapshots (section_id, zone_id, card_ids, captured_at)
    values (v_section, p_zone::text, v_card_ids, now())
    on conflict (section_id, zone_id) do update
      set card_ids = excluded.card_ids,
          captured_at = excluded.captured_at;
    v_written := v_written + 1;
  end loop;
  return v_written;
end;
$$;
revoke all on function public.refresh_zone_section_snapshots(uuid) from public, anon, authenticated;
grant execute on function public.refresh_zone_section_snapshots(uuid) to service_role;

create or replace function public.refresh_all_section_snapshots()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_zone record;
  v_total integer := 0;
begin
  for v_zone in select id from public.zones where is_active loop
    v_total := v_total + public.refresh_zone_section_snapshots(v_zone.id);
  end loop;
  return v_total;
end;
$$;
revoke all on function public.refresh_all_section_snapshots() from public, anon, authenticated;
grant execute on function public.refresh_all_section_snapshots() to service_role;

create or replace function public.refresh_vendor_zone_snapshots()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and old.zone_id is not null and old.zone_id is distinct from new.zone_id then
    perform public.refresh_zone_section_snapshots(old.zone_id);
  end if;
  if new.zone_id is not null then
    perform public.refresh_zone_section_snapshots(new.zone_id);
  end if;
  return new;
end;
$$;
revoke all on function public.refresh_vendor_zone_snapshots() from public, anon, authenticated;

drop trigger if exists vendors_refresh_section_snapshots on public.vendors;
create trigger vendors_refresh_section_snapshots
  after insert or update of is_checked_in, is_store_active, status, zone_id
  on public.vendors
  for each row execute function public.refresh_vendor_zone_snapshots();

create or replace function public.vendor_next_open_at(p_vendor uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with local_clock as (
    select now() as reference_instant,
           now() at time zone 'Africa/Johannesburg' as local_time
  ), openings as (
    select (
      clock.local_time::date
      + ((hours.dow - extract(dow from clock.local_time)::integer + 7) % 7)
      + hours.open_time
    ) at time zone 'Africa/Johannesburg' as opens_at,
    clock.reference_instant
    from public.vendor_hours hours
    cross join local_clock clock
    where hours.vendor_id = p_vendor
  )
  select min(opens_at) from openings where opens_at > reference_instant;
$$;
revoke all on function public.vendor_next_open_at(uuid) from public, anon, authenticated;
grant execute on function public.vendor_next_open_at(uuid) to service_role;

create table if not exists public.ad_campaign_impression_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  event_type text not null check (event_type in ('impression', 'click')),
  created_at timestamptz not null default now()
);
create index if not exists ad_campaign_impression_events_daily_idx
  on public.ad_campaign_impression_events (campaign_id, event_type, created_at);
alter table public.ad_campaign_impression_events enable row level security;
revoke all on public.ad_campaign_impression_events from public, anon, authenticated;
grant select, insert on public.ad_campaign_impression_events to service_role;

alter table public.ad_campaigns
  drop constraint if exists ad_campaigns_placement_check;
alter table public.ad_campaigns
  add constraint ad_campaigns_placement_check
  check (placement in ('hero_carousel', 'mid_banner', 'thin_strip', 'sponsored_listing', 'featured_partner_spotlight'));

create or replace function public.ad_campaign_price(p_placement text, p_duration text)
returns numeric(10,2)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select round(((placement.price_per_day_cents::numeric / 100) * case p_duration
    when '24h' then 1.0
    when '48h' then 1.8
    when '72h' then 2.5
    when '7d' then 5.0
    else null
  end) / 5) * 5
  from public.campaign_placements placement
  where placement.placement_type = p_placement
    and placement.booking_tab = 'campaigns'
    and placement.is_enabled
    and placement.price_per_day_cents > 0
  limit 1;
$$;

create or replace function public.enforce_ad_campaign_slots()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_limit integer;
  v_count integer;
  v_enabled boolean;
begin
  if new.status <> 'active' then return new; end if;
  select max_advertisers, is_enabled into v_limit, v_enabled
  from public.campaign_placements
  where placement_type = new.placement and booking_tab = 'campaigns'
  order by id
  limit 1;
  if not found then
    raise exception 'campaign_placement_not_configured';
  end if;
  if not v_enabled and not (tg_op = 'UPDATE' and old.status = 'active') then
    raise exception 'campaign_placement_disabled';
  end if;
  if new.placement = 'sponsored_listing' then
    select count(*) into v_count
    from public.ad_campaigns
    where status = 'active' and placement = new.placement
      and category_slug is not distinct from new.category_slug and id <> new.id;
  else
    select count(*) into v_count
    from public.ad_campaigns
    where status = 'active' and placement = new.placement and id <> new.id;
  end if;
  if v_count >= v_limit then raise exception 'ad_slot_limit_reached'; end if;
  return new;
end;
$$;

create or replace function public.activate_paid_ad_campaign(p_campaign_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.ad_campaigns;
begin
  select * into v_campaign from public.ad_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'ad_campaign_not_found'; end if;
  if v_campaign.payment_method <> 'paystack' then raise exception 'invalid_ad_campaign_payment_method'; end if;
  if v_campaign.payment_status = 'paid' then return v_campaign.status; end if;
  if v_campaign.payment_status <> 'unpaid'
    or (v_campaign.status <> 'pending_payment'
      and not (v_campaign.status = 'rejected'
        and v_campaign.rejection_reason in ('Payment failed.', 'Payment checkout could not be started.'))) then
    return v_campaign.status;
  end if;
  update public.ad_campaigns
  set payment_status = 'paid', status = 'pending_review',
      rejection_reason = null, approved_at = null, starts_at = null, expires_at = null
  where id = v_campaign.id;
  return 'pending_review';
end;
$$;
revoke all on function public.activate_paid_ad_campaign(uuid) from public, anon, authenticated;
grant execute on function public.activate_paid_ad_campaign(uuid) to service_role;

create or replace function public.purchase_ad_with_earnings(
  p_merchant uuid,
  p_placement text,
  p_template_type text,
  p_duration_code text,
  p_headline text,
  p_subtext text,
  p_cta_label text,
  p_image_url text,
  p_accent_color text,
  p_target_type text,
  p_target_item_id uuid,
  p_category_slug text
)
returns public.ad_campaigns
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_available numeric(10,2);
  v_price numeric(10,2);
  v_hours integer;
  v_campaign public.ad_campaigns;
begin
  select owner_id into v_owner from public.vendors where id = p_merchant for update;
  if not found then raise exception 'merchant_not_found'; end if;
  v_price := public.ad_campaign_price(p_placement, p_duration_code);
  if v_price is null then raise exception 'invalid_campaign'; end if;
  v_hours := case p_duration_code when '24h' then 24 when '48h' then 48 when '72h' then 72 when '7d' then 168 end;
  v_available := public.payout_available_for_request(v_owner, 'vendor');
  if v_price > v_available then raise exception 'insufficient_available_earnings'; end if;

  insert into public.ad_campaigns(
    merchant_id, placement, template_type, duration_code, duration_hours, price,
    headline, subtext, cta_label, image_url, accent_color, target_type,
    target_item_id, category_slug, payment_method, payment_status, status
  ) values (
    p_merchant, p_placement, p_template_type, p_duration_code, v_hours, v_price,
    p_headline, p_subtext, coalesce(nullif(trim(p_cta_label), ''), 'Order Now'),
    p_image_url, coalesce(nullif(trim(p_accent_color), ''), '#FF5722'),
    p_target_type, p_target_item_id, p_category_slug,
    'earnings_balance', 'paid', 'pending_review'
  ) returning * into v_campaign;
  return v_campaign;
end;
$$;
revoke all on function public.purchase_ad_with_earnings(uuid,text,text,text,text,text,text,text,text,text,uuid,text) from public, anon, authenticated;
grant execute on function public.purchase_ad_with_earnings(uuid,text,text,text,text,text,text,text,text,text,uuid,text) to service_role;

create or replace function public.payout_available_for_request(p_user_id uuid, p_user_role text)
returns numeric(10,2)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_earnings numeric(10,2);
  v_reserved numeric(10,2);
  v_debt numeric(10,2) := 0;
  v_advertising_spend numeric(10,2) := 0;
begin
  if p_user_role not in ('vendor', 'driver') then
    raise exception 'invalid_user_role';
  end if;

  if p_user_role = 'vendor' then
    select coalesce(sum(o.food_subtotal), 0)
      into v_earnings
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
    where v.owner_id = p_user_id
      and o.status::text in ('delivered', 'collected')
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id
          and g.payment_status::text in ('paid', 'partially_refunded')
      );

    select coalesce(sum(-entry.amount_cents)::numeric / 100, 0)
      into v_advertising_spend
    from public.ledger_entries entry
    join public.vendors v on v.id = entry.vendor_id
    where v.owner_id = p_user_id
      and entry.type::text = 'boost_purchase'
      and entry.amount_cents < 0
      and entry.voided_at is null;
    v_advertising_spend := v_advertising_spend + coalesce((
      select sum(campaign.price)
      from public.ad_campaigns campaign
      join public.vendors v on v.id = campaign.merchant_id
      where v.owner_id = p_user_id
        and campaign.payment_method = 'earnings_balance'
        and campaign.payment_status = 'paid'
    ), 0);
  else
    select coalesce(sum(o.delivery_fee), 0)
      into v_earnings
    from public.orders o
    where o.driver_id = p_user_id
      and o.status::text = 'delivered'
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id
          and g.payment_status::text in ('paid', 'partially_refunded')
      );

    select coalesce(unremitted_cash_debt, 0)
      into v_debt
    from public.driver_profiles
    where user_id = p_user_id;
  end if;

  select coalesce(sum(pr.amount), 0)
    into v_reserved
  from public.payout_requests pr
  where pr.user_id = p_user_id
    and pr.user_role = p_user_role
    and pr.status in ('pending', 'approved', 'completed');

  return greatest(0, v_earnings - v_reserved - v_debt - v_advertising_spend);
end;
$$;
revoke all on function public.payout_available_for_request(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_available_for_request(uuid, text) to service_role;

create or replace function public.increment_ad_campaign_tracking(p_campaign uuid, p_column text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.ad_campaigns;
  v_cap integer;
  v_today_count integer;
  v_event_type text;
begin
  if p_column not in ('impressions_count', 'clicks_count') then raise exception 'invalid_tracking_column'; end if;
  select * into v_campaign from public.ad_campaigns where id = p_campaign for update;
  if not found or v_campaign.status <> 'active' or v_campaign.starts_at > now() or v_campaign.expires_at <= now() then
    return false;
  end if;
  v_event_type := case p_column when 'impressions_count' then 'impression' else 'click' end;
  if p_column = 'impressions_count' then
    select max_daily_impressions into v_cap
    from public.campaign_placements
    where placement_type = v_campaign.placement and booking_tab = 'campaigns'
    order by id limit 1;
    select count(*) into v_today_count
    from public.ad_campaign_impression_events event
    join public.ad_campaigns advertiser_campaign on advertiser_campaign.id = event.campaign_id
    where advertiser_campaign.merchant_id = v_campaign.merchant_id and event.event_type = 'impression'
      and event.created_at >= date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg';
    if v_cap is not null and v_today_count >= v_cap then return false; end if;
  end if;
  insert into public.ad_campaign_impression_events (campaign_id, event_type) values (p_campaign, v_event_type);
  update public.ad_campaigns
  set impressions_count = impressions_count + case when p_column = 'impressions_count' then 1 else 0 end,
      clicks_count = clicks_count + case when p_column = 'clicks_count' then 1 else 0 end
  where id = p_campaign;
  return true;
end;
$$;
revoke all on function public.increment_ad_campaign_tracking(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_ad_campaign_tracking(uuid, text) to service_role;

create or replace function public.eligible_ad_campaign_ids(p_campaign_ids uuid[])
returns table(campaign_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select campaign.id
  from public.ad_campaigns campaign
  join public.campaign_placements placement
    on placement.placement_type = campaign.placement
   and placement.booking_tab = 'campaigns'
   and placement.is_enabled
  where campaign.id = any(p_campaign_ids)
    and (
      select count(*)
      from public.ad_campaign_impression_events event
      join public.ad_campaigns advertiser_campaign on advertiser_campaign.id = event.campaign_id
      where advertiser_campaign.merchant_id = campaign.merchant_id
        and event.event_type = 'impression'
        and event.created_at >= date_trunc('day', now() at time zone 'Africa/Johannesburg') at time zone 'Africa/Johannesburg'
    ) < placement.max_daily_impressions;
$$;
revoke all on function public.eligible_ad_campaign_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.eligible_ad_campaign_ids(uuid[]) to service_role;

create or replace function public.purchase_shop_visibility_with_earnings(
  p_vendor uuid,
  p_type text,
  p_duration_days integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_daily_price integer;
  v_price integer;
  v_discount numeric(5,2) := 0;
  v_available numeric(10,2);
  v_booking_id uuid;
begin
  if p_type not in ('featured_store_card', 'sponsored_product', 'sponsored_collection')
    or p_duration_days not between 1 and 365
    or (p_duration_days not in (1, 2, 3, 5, 7) and p_duration_days < 8) then
    raise exception 'invalid_shop_visibility_booking';
  end if;

  select owner_id into v_owner
  from public.vendors
  where id = p_vendor and is_store_active and status::text in ('active', 'proxy_approved')
  for update;
  if not found then raise exception 'merchant_not_available'; end if;

  select price_cents into v_daily_price
  from public.shop_visibility_pricing
  where type = p_type and is_active
    and duration_days is not distinct from case when p_duration_days >= 8 then null else p_duration_days end;
  if not found then raise exception 'shop_visibility_pricing_unavailable'; end if;

  if p_duration_days >= 8 then
    select discount_percent into v_discount
    from public.shop_visibility_discount_tiers
    where type = p_type and is_active and discount_from_days <= p_duration_days
    order by discount_from_days desc limit 1;
    v_price := round(v_daily_price * p_duration_days * (1 - coalesce(v_discount, 0) / 100))::integer;
  else
    v_price := v_daily_price;
  end if;

  v_available := public.payout_available_for_request(v_owner, 'vendor');
  if v_price > v_available * 100 then raise exception 'insufficient_available_earnings'; end if;

  insert into public.ledger_entries (vendor_id, type, amount_cents, available_at, memo)
  values (p_vendor, 'boost_purchase', -v_price, now(), 'Shop visibility booking');
  insert into public.shop_visibility_bookings (
    vendor_id, type, duration_days, price_cents, payment_method, payment_status, status
  ) values (
    p_vendor, p_type, p_duration_days, v_price, 'earnings', 'paid', 'pending_review'
  ) returning id into v_booking_id;
  return v_booking_id;
end;
$$;
revoke all on function public.purchase_shop_visibility_with_earnings(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.purchase_shop_visibility_with_earnings(uuid,text,integer) to service_role;

create or replace function public.expire_shop_visibility_bookings()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  update public.shop_visibility_bookings
  set status = 'expired'
  where status = 'active' and ends_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.expire_shop_visibility_bookings() from public, anon, authenticated;
grant execute on function public.expire_shop_visibility_bookings() to service_role;
