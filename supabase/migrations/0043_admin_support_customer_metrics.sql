create or replace function public.admin_platform_metrics()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'customer_count', (
      select count(*) from profiles p
      where p.role = 'customer'
        and (not p.is_guest or (p.phone_verified and p.phone_e164 is not null))
    ),
    'vendor_count', (select count(*) from vendors where not is_demo),
    'active_vendor_count', (select count(*) from vendors where not is_demo and status = 'active'),
    'pending_vendor_count', (select count(*) from vendors where not is_demo and status = 'pending_review'),
    'suspended_vendor_count', (select count(*) from vendors where not is_demo and status = 'suspended'),
    'revoked_vendor_count', (select count(*) from vendors where not is_demo and status::text = 'revoked'),
    'order_count', (
      select count(*) from orders o join vendors v on v.id = o.vendor_id where not v.is_demo
    ),
    'completed_order_count', (
      select count(*) from orders o join vendors v on v.id = o.vendor_id
      where not v.is_demo and o.status::text in ('delivered', 'collected')
    ),
    'completed_sales_cents', (
      select coalesce(sum(greatest(0, o.subtotal_cents - o.discount_cents)), 0)
      from orders o join vendors v on v.id = o.vendor_id
      where not v.is_demo and o.status::text in ('delivered', 'collected')
    )
  );
$$;

create or replace function public.admin_customer_metrics(
  p_search text default null,
  p_sort text default 'recent',
  p_filter text default 'all',
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  full_name text,
  phone_e164 text,
  phone_verified boolean,
  created_at timestamptz,
  order_count bigint,
  completed_order_count bigint,
  completed_spend_cents bigint,
  completion_rate numeric,
  last_order_at timestamptz,
  total_count bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  with customer_stats as (
    select
      o.customer_id,
      count(*)::bigint as order_count,
      (count(*) filter (where o.status::text in ('delivered', 'collected')))::bigint as completed_order_count,
      coalesce(sum(greatest(0, o.subtotal_cents - o.discount_cents))
        filter (where o.status::text in ('delivered', 'collected')), 0)::bigint as completed_spend_cents,
      max(o.created_at) as last_order_at
    from orders o
    join vendors v on v.id = o.vendor_id and not v.is_demo
    group by o.customer_id
  ),
  customers as (
    select
      p.id,
      p.full_name,
      p.phone_e164,
      p.phone_verified,
      p.created_at,
      coalesce(s.order_count, 0)::bigint as order_count,
      coalesce(s.completed_order_count, 0)::bigint as completed_order_count,
      coalesce(s.completed_spend_cents, 0)::bigint as completed_spend_cents,
      coalesce(round(100.0 * s.completed_order_count / nullif(s.order_count, 0), 1), 0) as completion_rate,
      s.last_order_at
    from profiles p
    left join customer_stats s on s.customer_id = p.id
    where p.role = 'customer'
      and (not p.is_guest or (p.phone_verified and p.phone_e164 is not null))
      and (
        p_filter = 'all'
        or (p_filter = 'with_orders' and coalesce(s.order_count, 0) > 0)
        or (p_filter = 'no_orders' and coalesce(s.order_count, 0) = 0)
        or (p_filter = 'verified' and p.phone_verified)
        or (p_filter = 'unverified' and not p.phone_verified)
      )
      and (
        nullif(trim(p_search), '') is null
        or coalesce(p.full_name, '') ilike '%' || trim(p_search) || '%'
        or coalesce(p.phone_e164, '') ilike '%' || trim(p_search) || '%'
      )
  )
  select
    c.id,
    c.full_name,
    c.phone_e164,
    c.phone_verified,
    c.created_at,
    c.order_count,
    c.completed_order_count,
    c.completed_spend_cents,
    c.completion_rate,
    c.last_order_at,
    count(*) over ()::bigint
  from customers c
  order by
    case when p_sort = 'orders' then c.order_count end desc nulls last,
    case when p_sort = 'spend' then c.completed_spend_cents end desc nulls last,
    case when p_sort = 'recent' then c.last_order_at end desc nulls last,
    case when p_sort = 'name' then c.full_name end asc nulls last,
    c.created_at desc,
    c.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.admin_support_metrics()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'open_count', (
      select count(*) from tickets
      where status::text in ('open', 'in_progress', 'waiting_on_user')
    ),
    'unread_count', (
      select count(*)
      from tickets t
      where t.status::text in ('open', 'in_progress', 'waiting_on_user')
        and exists (
          select 1
          from ticket_messages m
          where m.ticket_id = t.id
            and m.author_role in ('customer', 'vendor', 'driver')
            and not m.internal
            and (t.admin_last_read_at is null or m.created_at > t.admin_last_read_at)
        )
    )
  );
$$;

create or replace function public.support_unread_ticket_count(p_reporter_id uuid)
returns bigint
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select count(*)::bigint
  from tickets t
  where t.reporter_id = p_reporter_id
    and exists (
      select 1
      from ticket_messages m
      where m.ticket_id = t.id
        and m.author_role = 'admin'
        and not m.internal
        and (t.reporter_last_read_at is null or m.created_at > t.reporter_last_read_at)
    );
$$;

revoke all on function public.admin_platform_metrics() from public, anon, authenticated;
revoke all on function public.admin_customer_metrics(text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_support_metrics() from public, anon, authenticated;
revoke all on function public.support_unread_ticket_count(uuid) from public, anon, authenticated;

grant execute on function public.admin_platform_metrics() to service_role;
grant execute on function public.admin_customer_metrics(text, text, text, integer, integer) to service_role;
grant execute on function public.admin_support_metrics() to service_role;
grant execute on function public.support_unread_ticket_count(uuid) to service_role;
