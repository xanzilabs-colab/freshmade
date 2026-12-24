create table public.market_listing_engagement_events (
  business_date date not null,
  entity_type text not null check (entity_type in ('product', 'vendor')),
  entity_id uuid not null,
  event_type text not null check (event_type in ('view', 'tap')),
  session_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (business_date, entity_type, entity_id, event_type, session_id)
);

create index market_listing_engagement_lookup_idx
  on public.market_listing_engagement_events (entity_type, business_date desc, entity_id)
  include (event_type);

create table public.market_listing_ranking_days (
  ranking_date date primary key,
  created_at timestamptz not null default now()
);

create table public.market_listing_ranking_snapshots (
  ranking_date date not null references public.market_listing_ranking_days(ranking_date) on delete cascade,
  entity_type text not null check (entity_type in ('product', 'vendor')),
  entity_id uuid not null,
  rank integer not null check (rank > 0),
  score numeric(20, 8) not null,
  orders_7d bigint not null check (orders_7d >= 0),
  views_7d bigint not null check (views_7d >= 0),
  taps_7d bigint not null check (taps_7d >= 0),
  conversion_rate numeric(20, 8) not null check (conversion_rate between 0 and 1),
  prep_minutes integer not null check (prep_minutes >= 0),
  primary key (ranking_date, entity_type, entity_id)
);

create index market_listing_ranking_entity_idx
  on public.market_listing_ranking_snapshots (entity_type, entity_id, ranking_date desc);

alter table public.market_listing_engagement_events enable row level security;
alter table public.market_listing_ranking_days enable row level security;
alter table public.market_listing_ranking_snapshots enable row level security;

revoke all on public.market_listing_engagement_events from public, anon, authenticated;
revoke all on public.market_listing_ranking_days from public, anon, authenticated;
revoke all on public.market_listing_ranking_snapshots from public, anon, authenticated;
grant select, insert, delete on public.market_listing_engagement_events to service_role;
grant select, insert, delete on public.market_listing_ranking_days to service_role;
grant select, insert, delete on public.market_listing_ranking_snapshots to service_role;

create or replace function public.record_market_listing_engagement(
  p_session_id uuid,
  p_events jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  local_day date;
  inserted_count integer;
begin
  if p_session_id is null or jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'Invalid market listing engagement batch.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_events) < 1 or jsonb_array_length(p_events) > 100 then
    raise exception 'Invalid market listing engagement batch.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_events) as entry(entity_type text, entity_id uuid, event_type text)
    where (entry.entity_type is distinct from 'product'
       and entry.entity_type is distinct from 'vendor')
       or (entry.event_type is distinct from 'view'
       and entry.event_type is distinct from 'tap')
       or entry.entity_id is null
  ) then
    raise exception 'Invalid market listing engagement event.' using errcode = '22023';
  end if;

  local_day := (now() at time zone 'Africa/Johannesburg' - interval '8 hours')::date;

  insert into public.market_listing_engagement_events (
    business_date, entity_type, entity_id, event_type, session_id
  )
  select distinct
    local_day,
    entry.entity_type,
    entry.entity_id,
    entry.event_type,
    p_session_id
  from jsonb_to_recordset(p_events) as entry(entity_type text, entity_id uuid, event_type text)
  where (entry.entity_type = 'product' and exists (
      select 1
      from public.products product
      join public.vendors vendor on vendor.id = product.vendor_id
      where product.id = entry.entity_id and product.deleted_at is null
        and vendor.status in ('active', 'proxy_approved')
        and vendor.is_store_active and not vendor.is_demo
    ))
    or (entry.entity_type = 'vendor' and exists (
      select 1 from public.vendors vendor
      where vendor.id = entry.entity_id
        and vendor.status in ('active', 'proxy_approved')
        and vendor.is_store_active and not vendor.is_demo
    ))
  on conflict do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

create or replace function public.refresh_market_listing_rankings()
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
  perform pg_advisory_xact_lock(hashtextextended('market-listing-rankings:' || ranking_day::text, 0));

  insert into public.market_listing_ranking_days (ranking_date)
  values (ranking_day)
  on conflict do nothing
  returning ranking_date into claimed_day;

  if claimed_day is null then
    return 0;
  end if;

  with item_orders as (
    select item.product_id, count(distinct order_row.id)::bigint as orders_7d
    from public.order_items item
    join public.orders order_row on order_row.id = item.order_id
    join public.vendors vendor on vendor.id = order_row.vendor_id
    where order_row.status in ('delivered', 'collected')
      and order_row.created_at >= now() - interval '7 days'
      and not vendor.is_demo
    group by item.product_id
  ),
  item_engagement as (
    select activity.entity_id as product_id,
      count(*) filter (where activity.event_type = 'view')::bigint as views_7d,
      count(*) filter (where activity.event_type = 'tap')::bigint as taps_7d
    from public.market_listing_engagement_events activity
    where activity.entity_type = 'product'
      and activity.business_date between ranking_day - 6 and ranking_day
    group by activity.entity_id
  ),
  product_metrics as (
    select product.id as entity_id,
      coalesce(item_orders.orders_7d, 0)::bigint as orders_7d,
      coalesce(item_engagement.views_7d, 0)::bigint as views_7d,
      coalesce(item_engagement.taps_7d, 0)::bigint as taps_7d,
      coalesce(product.prep_minutes, vendor.default_prep_minutes, 0)::integer as prep_minutes,
      case
        when coalesce(item_engagement.views_7d, 0) > 0 then least(
          coalesce(item_orders.orders_7d, 0)::numeric / item_engagement.views_7d,
          1::numeric
        )
        else 0::numeric
      end as measured_conversion_rate,
      product.name as listing_name
    from public.products product
    join public.vendors vendor on vendor.id = product.vendor_id
    left join item_orders on item_orders.product_id = product.id
    left join item_engagement on item_engagement.product_id = product.id
    where product.deleted_at is null
      and vendor.status in ('active', 'proxy_approved')
      and vendor.is_store_active
      and not vendor.is_demo
  ),
  product_scores as (
    select 'product'::text as entity_type,
      entity_id,
      orders_7d,
      views_7d,
      taps_7d,
      coalesce(measured_conversion_rate, 0)::numeric as conversion_rate,
      prep_minutes,
      round(
        orders_7d::numeric * 0.5
        + coalesce(measured_conversion_rate, 0)::numeric * 0.3
        - prep_minutes::numeric * 0.2,
        8
      ) as score,
      listing_name
    from product_metrics
  ),
  vendor_orders as (
    select order_row.vendor_id, count(distinct order_row.id)::bigint as orders_7d
    from public.orders order_row
    join public.vendors vendor on vendor.id = order_row.vendor_id
    where order_row.status in ('delivered', 'collected')
      and order_row.created_at >= now() - interval '7 days'
      and not vendor.is_demo
    group by order_row.vendor_id
  ),
  vendor_engagement as (
    select activity.entity_id as vendor_id,
      count(*) filter (where activity.event_type = 'view')::bigint as views_7d,
      count(*) filter (where activity.event_type = 'tap')::bigint as taps_7d
    from public.market_listing_engagement_events activity
    where activity.entity_type = 'vendor'
      and activity.business_date between ranking_day - 6 and ranking_day
    group by activity.entity_id
  ),
  vendor_metrics as (
    select vendor.id as entity_id,
      coalesce(vendor_orders.orders_7d, 0)::bigint as orders_7d,
      coalesce(vendor_engagement.views_7d, 0)::bigint as views_7d,
      coalesce(vendor_engagement.taps_7d, 0)::bigint as taps_7d,
      vendor.default_prep_minutes as prep_minutes,
      case
        when coalesce(vendor_engagement.views_7d, 0) > 0 then least(
          coalesce(vendor_orders.orders_7d, 0)::numeric / vendor_engagement.views_7d,
          1::numeric
        )
        else 0::numeric
      end as measured_conversion_rate,
      vendor.business_name as listing_name
    from public.vendors vendor
    left join vendor_orders on vendor_orders.vendor_id = vendor.id
    left join vendor_engagement on vendor_engagement.vendor_id = vendor.id
    where vendor.status in ('active', 'proxy_approved')
      and vendor.is_store_active
      and not vendor.is_demo
  ),
  vendor_scores as (
    select 'vendor'::text as entity_type,
      entity_id,
      orders_7d,
      views_7d,
      taps_7d,
      coalesce(measured_conversion_rate, 0)::numeric as conversion_rate,
      prep_minutes,
      round(
        orders_7d::numeric * 0.5
        + coalesce(measured_conversion_rate, 0)::numeric * 0.3
        - prep_minutes::numeric * 0.2,
        8
      ) as score,
      listing_name
    from vendor_metrics
  ),
  all_scores as (
    select * from product_scores
    union all
    select * from vendor_scores
  ),
  ranked as (
    select all_scores.*,
      row_number() over (
        partition by entity_type
        order by score desc, orders_7d desc, conversion_rate desc, prep_minutes asc, listing_name asc, entity_id
      )::integer as rank
    from all_scores
  )
  insert into public.market_listing_ranking_snapshots (
    ranking_date, entity_type, entity_id, rank, score,
    orders_7d, views_7d, taps_7d, conversion_rate, prep_minutes
  )
  select ranking_day, entity_type, entity_id, rank, score,
    orders_7d, views_7d, taps_7d, conversion_rate, prep_minutes
  from ranked;

  get diagnostics inserted_count = row_count;

  delete from public.market_listing_engagement_events
  where business_date < ranking_day - 30;
  delete from public.market_listing_ranking_days
  where ranking_date < ranking_day - 7;

  return inserted_count;
end;
$$;

create or replace function public.market_current_listing_rankings(
  p_product_ids uuid[],
  p_vendor_ids uuid[]
)
returns table (
  entity_type text,
  entity_id uuid,
  ranking_score numeric,
  rank integer,
  orders_7d bigint,
  views_7d bigint,
  taps_7d bigint,
  conversion_rate numeric,
  prep_minutes integer,
  ranking_date date
)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  with current_day as (
    select max(day.ranking_date) as ranking_date
    from public.market_listing_ranking_days day
  )
  select snapshot.entity_type,
    snapshot.entity_id,
    snapshot.score,
    snapshot.rank,
    snapshot.orders_7d,
    snapshot.views_7d,
    snapshot.taps_7d,
    snapshot.conversion_rate,
    snapshot.prep_minutes,
    snapshot.ranking_date
  from public.market_listing_ranking_snapshots snapshot
  join current_day on current_day.ranking_date = snapshot.ranking_date
  where (snapshot.entity_type = 'product' and snapshot.entity_id = any(coalesce(p_product_ids, '{}'::uuid[])))
     or (snapshot.entity_type = 'vendor' and snapshot.entity_id = any(coalesce(p_vendor_ids, '{}'::uuid[])));
$$;

revoke all on function public.record_market_listing_engagement(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.refresh_market_listing_rankings() from public, anon, authenticated;
revoke all on function public.market_current_listing_rankings(uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.record_market_listing_engagement(uuid, jsonb) to service_role;
grant execute on function public.refresh_market_listing_rankings() to service_role;
grant execute on function public.market_current_listing_rankings(uuid[], uuid[]) to service_role;
