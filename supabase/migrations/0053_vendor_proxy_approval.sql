alter type public.vendor_status add value if not exists 'proxy_approved';
alter type public.vendor_status add value if not exists 'rejected';

alter table public.vendors
  add column if not exists proxy_approved_at timestamptz;

drop index if exists public.vendors_proxy_approval_deadline_idx;
create index vendors_proxy_approval_deadline_idx
  on public.vendors(proxy_approved_at);

create or replace function public.enforce_vendor_legal_acceptance()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not coalesce(new.is_demo, false)
    and new.status::text in ('pending_review', 'proxy_approved', 'active')
    and not (
      new.agreed_to_vendor_terms
      and new.agreed_to_food_safety
      and new.legal_signature_timestamp is not null
    ) then
    raise exception 'vendor_legal_agreements_required';
  end if;
  return new;
end;
$$;

create or replace function public.submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  approval_started_at timestamptz := now();
begin
  if not exists (
    select 1 from vendors v
    where v.id = p_vendor and v.status::text = 'draft'
      and (
        coalesce(v.is_demo, false)
        or (
          v.agreed_to_vendor_terms
          and v.agreed_to_food_safety
          and v.legal_signature_timestamp is not null
        )
      )
  ) then
    if exists (select 1 from vendors v where v.id = p_vendor and v.status::text = 'draft') then
      raise exception 'vendor_legal_agreements_required';
    end if;
    raise exception 'vendor_not_draft';
  end if;

  if not exists (
    select 1 from vendors v
    join vendor_private vp on vp.vendor_id = v.id
    where v.id = p_vendor and v.status::text = 'draft'
      and vp.location_confirmed_at is not null
      and vp.bank_name is not null and vp.account_type is not null
      and vp.account_holder is not null and vp.account_number_enc is not null
      and vp.branch_code is not null and vp.id_doc_path is not null
      and vp.selfie_path is not null and vp.bank_proof_path is not null
  ) or not exists (
    select 1 from vendor_hours where vendor_id = p_vendor
  ) or not exists (
    select 1 from products p join product_images pi on pi.product_id = p.id
    where p.vendor_id = p_vendor and p.deleted_at is null and p.is_available
  ) then
    raise exception 'setup_incomplete';
  end if;

  update vendors
  set status = 'proxy_approved',
      is_checked_in = false,
      checked_in_at = null,
      proxy_approved_at = approval_started_at,
      status_changed_at = approval_started_at,
      status_reason = null
  where id = p_vendor and status::text = 'draft';
  if not found then raise exception 'vendor_not_draft'; end if;
  insert into admin_audit(actor_id, action, target, details)
  values (
    p_actor,
    'vendor_proxy_approved',
    p_vendor::text,
    jsonb_build_object('review_deadline_at', approval_started_at + interval '7 days')
  );
end;
$$;
revoke all on function public.submit_vendor_for_review(uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_vendor_for_review(uuid, uuid) to service_role;

create or replace function public.expire_proxy_approved_vendors()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expired_count integer;
begin
  update public.vendors
  set status = 'pending_review',
      is_checked_in = false,
      checked_in_at = null,
      status_changed_at = now(),
      status_reason = 'Temporary approval expired after 7 days. Awaiting FreshMade review.'
  where status::text = 'proxy_approved'
    and proxy_approved_at <= now() - interval '7 days';

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;
revoke all on function public.expire_proxy_approved_vendors() from public, anon, authenticated;
grant execute on function public.expire_proxy_approved_vendors() to service_role;

create or replace function public.vendor_is_open_now(p_vendor uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and (
        vendor.status::text = 'active'
        or (
          vendor.status::text = 'proxy_approved'
          and vendor.proxy_approved_at > now() - interval '7 days'
        )
      )
      and vendor.is_checked_in
      and (
        coalesce(vendor.is_demo, false)
        or (
          vendor.agreed_to_vendor_terms
          and vendor.agreed_to_food_safety
          and vendor.legal_signature_timestamp is not null
        )
      )
      and (
        not public.category_is_livestock(vendor.category_id)
        or (
          vendor.last_stock_update_timestamp is not null
          and (vendor.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            = (now() at time zone 'Africa/Johannesburg')::date
        )
      )
      and (
        not exists (select 1 from public.vendor_hours hours where hours.vendor_id = vendor.id)
        or exists (
          select 1
          from public.vendor_hours hours
          where hours.vendor_id = vendor.id
            and hours.dow = extract(dow from (now() at time zone 'Africa/Johannesburg'))::int
            and (now() at time zone 'Africa/Johannesburg')::time between hours.open_time and hours.close_time
        )
      )
  );
$$;

drop policy if exists vendors_public on public.vendors;
create policy vendors_public on public.vendors for select using (
  status::text in ('active', 'proxy_approved') or owner_id = auth.uid()
);

drop policy if exists vendor_hours_read on public.vendor_hours;
create policy vendor_hours_read on public.vendor_hours for select using (
  exists (
    select 1 from public.vendors v
    where v.id = vendor_id and (v.status::text in ('active', 'proxy_approved') or v.owner_id = auth.uid())
  )
);

drop policy if exists products_read on public.products;
create policy products_read on public.products for select using (
  deleted_at is null
  and exists (
    select 1 from public.vendors v
    where v.id = vendor_id and (v.status::text in ('active', 'proxy_approved') or v.owner_id = auth.uid())
  )
);

drop policy if exists product_images_read on public.product_images;
create policy product_images_read on public.product_images for select using (
  exists (
    select 1 from public.products p
    join public.vendors v on v.id = p.vendor_id
    where p.id = product_id and p.deleted_at is null
      and (v.status::text in ('active', 'proxy_approved') or v.owner_id = auth.uid())
  )
);

drop policy if exists promotions_read on public.promotions;
create policy promotions_read on public.promotions for select using (
  vendor_id = my_vendor_id()
  or (
    is_active and starts_at <= now() and (ends_at is null or ends_at > now())
    and exists (
      select 1 from public.vendors v
      where v.id = vendor_id and v.status::text in ('active', 'proxy_approved')
    )
  )
);

create or replace function public.nearby_vendors(
  p_lat double precision,
  p_lng double precision,
  p_radius_m int default 6000,
  p_category uuid default null
)
returns table (vendor_id uuid, distance_m int, is_open boolean)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography as g
  ),
  v as (
    select vendor.id, vendor.category_id,
      case when vendor.hide_exact_location then vp.approx_location else vp.location end as loc
    from public.vendors vendor
    join public.vendor_private vp on vp.vendor_id = vendor.id
    where vendor.status::text in ('active', 'proxy_approved')
      and vp.location_confirmed_at is not null
  )
  select v.id,
    (round(st_distance(v.loc, me.g) / 100) * 100)::int,
    public.vendor_is_open_now(v.id)
  from v, me
  where v.loc is not null
    and (p_category is null or v.category_id = p_category)
    and st_dwithin(v.loc, me.g, p_radius_m)
  order by 3 desc, 2 asc;
$$;
revoke all on function public.nearby_vendors(double precision, double precision, int, uuid) from public, anon, authenticated;
grant execute on function public.nearby_vendors(double precision, double precision, int, uuid) to service_role;

create or replace function public.admin_platform_metrics()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'customer_count', (
      select count(*) from public.profiles p
      where p.role = 'customer'
        and (not p.is_guest or (p.phone_verified and p.phone_e164 is not null))
    ),
    'vendor_count', (select count(*) from public.vendors where not is_demo),
    'active_vendor_count', (select count(*) from public.vendors where not is_demo and status::text = 'active'),
    'proxy_approved_vendor_count', (select count(*) from public.vendors where not is_demo and status::text = 'proxy_approved'),
    'pending_vendor_count', (select count(*) from public.vendors where not is_demo and status::text = 'pending_review'),
    'suspended_vendor_count', (select count(*) from public.vendors where not is_demo and status::text = 'suspended'),
    'revoked_vendor_count', (select count(*) from public.vendors where not is_demo and status::text = 'revoked'),
    'rejected_vendor_count', (select count(*) from public.vendors where not is_demo and status::text = 'rejected'),
    'order_count', (
      select count(*) from public.orders o join public.vendors v on v.id = o.vendor_id where not v.is_demo
    ),
    'completed_order_count', (
      select count(*) from public.orders o join public.vendors v on v.id = o.vendor_id
      where not v.is_demo and o.status::text in ('delivered', 'collected')
    ),
    'completed_sales_cents', (
      select coalesce(sum(greatest(0, o.subtotal_cents - o.discount_cents)), 0)
      from public.orders o join public.vendors v on v.id = o.vendor_id
      where not v.is_demo and o.status::text in ('delivered', 'collected')
    )
  );
$$;
