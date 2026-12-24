alter table public.campaign_placements
  drop constraint if exists campaign_placements_anchor_section_id_check;

alter table public.campaign_placements
  add constraint campaign_placements_anchor_section_id_check
  check (anchor_section_id in (
    'hero', 'quick_picks', 'popular_near_you', 'popular_shops_near_you',
    'featured_stores', 'current_offers', 'mid_banner_anchor', 'featured_partner',
    'food_near_you', 'kotas_near_you', 'sponsored_strip_anchor', 'from_local_menus',
    'wings', 'sponsored_collection_anchor', 'fresh_bakes', 'service_cards',
    'gardens_local_market', 'all_stores'
  ));

insert into public.campaign_placements (
  id, booking_tab, placement_type, anchor_section_id, anchor_position,
  max_advertisers, rotation_seconds, price_per_day_cents, is_enabled
)
values (
  'popular_shops_near_you', 'shop_visibility', 'featured_store_card',
  'popular_shops_near_you', 'inside', 2, 0, 0, true
)
on conflict (id) do update set
  booking_tab = excluded.booking_tab,
  placement_type = excluded.placement_type,
  anchor_section_id = excluded.anchor_section_id,
  anchor_position = excluded.anchor_position,
  max_advertisers = excluded.max_advertisers,
  is_enabled = excluded.is_enabled,
  updated_at = now();

create table public.market_shop_popular_ranking_days (
  ranking_date date primary key,
  created_at timestamptz not null default now()
);

create table public.market_shop_popular_ranking_snapshots (
  ranking_date date not null references public.market_shop_popular_ranking_days(ranking_date) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  local_order_volume bigint not null check (local_order_volume >= 0),
  shop_rating numeric(3, 2) not null check (shop_rating between 0 and 5),
  on_time_prep_percentage numeric(5, 2) not null check (on_time_prep_percentage between 0 and 100),
  primary key (ranking_date, vendor_id)
);

create index market_shop_popular_ranking_vendor_idx
  on public.market_shop_popular_ranking_snapshots (vendor_id, ranking_date desc);

alter table public.market_shop_popular_ranking_days enable row level security;
alter table public.market_shop_popular_ranking_snapshots enable row level security;

revoke all on public.market_shop_popular_ranking_days from public, anon, authenticated;
revoke all on public.market_shop_popular_ranking_snapshots from public, anon, authenticated;
grant select, insert, delete on public.market_shop_popular_ranking_days to service_role;
grant select, insert, delete on public.market_shop_popular_ranking_snapshots to service_role;

create or replace function public.refresh_market_shop_popular_rankings()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  local_now timestamp without time zone;
  ranking_day date;
  claimed_day date;
  inserted_count integer;
begin
  local_now := now() at time zone 'Africa/Johannesburg';
  if local_now::time < time '08:00' then
    return 0;
  end if;

  ranking_day := local_now::date;
  perform pg_advisory_xact_lock(hashtextextended('market-popular-shops:' || ranking_day::text, 0));

  insert into public.market_shop_popular_ranking_days (ranking_date)
  values (ranking_day)
  on conflict do nothing
  returning ranking_date into claimed_day;

  if claimed_day is null then
    return 0;
  end if;

  with recent_orders as (
    select order_row.vendor_id, count(distinct order_row.id)::bigint as local_order_volume
    from public.orders order_row
    join public.vendors vendor on vendor.id = order_row.vendor_id
    where order_row.status in ('delivered', 'collected')
      and order_row.created_at >= now() - interval '7 days'
      and not vendor.is_demo
    group by order_row.vendor_id
  ),
  prep_results as (
    select order_row.vendor_id,
      count(*)::bigint as completed_orders,
      count(*) filter (
        where order_row.ready_at is not null
          and order_row.ready_at <= coalesce(order_row.accepted_at, order_row.created_at)
            + make_interval(mins => greatest(0, coalesce(order_row.prep_minutes, vendor.default_prep_minutes)))
      )::bigint as on_time_orders
    from public.orders order_row
    join public.vendors vendor on vendor.id = order_row.vendor_id
    where order_row.status in ('delivered', 'collected')
      and not vendor.is_demo
    group by order_row.vendor_id
  ),
  shop_ratings as (
    select review.vendor_id, avg(review.rating)::numeric as shop_rating
    from public.shop_reviews review
    group by review.vendor_id
  )
  insert into public.market_shop_popular_ranking_snapshots (
    ranking_date, vendor_id, local_order_volume, shop_rating, on_time_prep_percentage
  )
  select ranking_day,
    vendor.id,
    coalesce(recent_orders.local_order_volume, 0),
    coalesce(round(shop_ratings.shop_rating, 2), 0),
    case
      when coalesce(prep_results.completed_orders, 0) > 0 then round(
        100::numeric * prep_results.on_time_orders / prep_results.completed_orders,
        2
      )
      else 0::numeric
    end
  from public.vendors vendor
  left join recent_orders on recent_orders.vendor_id = vendor.id
  left join prep_results on prep_results.vendor_id = vendor.id
  left join shop_ratings on shop_ratings.vendor_id = vendor.id
  where vendor.status in ('active', 'proxy_approved')
    and vendor.is_store_active
    and not vendor.is_demo;

  get diagnostics inserted_count = row_count;

  delete from public.market_shop_popular_ranking_days
  where ranking_date < ranking_day - 7;

  return inserted_count;
end;
$$;

create or replace function public.market_current_shop_popular_metrics(p_vendor_ids uuid[])
returns table (
  vendor_id uuid,
  local_order_volume bigint,
  shop_rating numeric,
  on_time_prep_percentage numeric,
  ranking_date date
)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  with current_day as (
    select max(day.ranking_date) as ranking_date
    from public.market_shop_popular_ranking_days day
  )
  select snapshot.vendor_id,
    snapshot.local_order_volume,
    snapshot.shop_rating,
    snapshot.on_time_prep_percentage,
    snapshot.ranking_date
  from public.market_shop_popular_ranking_snapshots snapshot
  join current_day on current_day.ranking_date = snapshot.ranking_date
  where snapshot.vendor_id = any(coalesce(p_vendor_ids, '{}'::uuid[]));
$$;

revoke all on function public.refresh_market_shop_popular_rankings() from public, anon, authenticated;
revoke all on function public.market_current_shop_popular_metrics(uuid[]) from public, anon, authenticated;
grant execute on function public.refresh_market_shop_popular_rankings() to service_role;
grant execute on function public.market_current_shop_popular_metrics(uuid[]) to service_role;
