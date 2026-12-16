create or replace function public.daily_stock_cycle_started_at(p_now timestamptz)
returns timestamptz
language sql
stable
set search_path = public, pg_temp
as $$
with local_clock as (
  select p_now at time zone 'Africa/Johannesburg' as local_timestamp
  )
  select (
  (local_timestamp::date
    - case when local_timestamp::time < time '08:00' then 1 else 0 end
      + time '08:00') at time zone 'Africa/Johannesburg'
  )
from local_clock;
$$;

create or replace function public.daily_stock_confirmation_is_current(
  p_updated_at timestamptz,
  p_now timestamptz
)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select p_updated_at is not null
    and p_updated_at <= p_now
    and p_updated_at >= public.daily_stock_cycle_started_at(p_now);
$$;

revoke all on function public.daily_stock_cycle_started_at(timestamptz) from public, anon, authenticated;
grant execute on function public.daily_stock_cycle_started_at(timestamptz) to anon, authenticated, service_role;
revoke all on function public.daily_stock_confirmation_is_current(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.daily_stock_confirmation_is_current(timestamptz, timestamptz) to anon, authenticated, service_role;

create or replace function public.enforce_livestock_vendor_rules()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.category_is_livestock(new.category_id) then
    new.accepts_delivery := true;
    new.accepts_collection := true;
  end if;

  if tg_op = 'UPDATE'
    and old.category_id is distinct from new.category_id
    and public.vendor_requires_daily_stock(new.id, new.category_id) then
    new.last_stock_update_timestamp := null;
    new.is_checked_in := false;
    new.checked_in_at := null;
  end if;

  if tg_op = 'UPDATE'
    and public.vendor_requires_daily_stock(new.id, new.category_id)
    and old.last_stock_update_timestamp is distinct from new.last_stock_update_timestamp
    and not public.daily_stock_confirmation_is_current(old.last_stock_update_timestamp, now())
  then
    new.is_checked_in := false;
    new.checked_in_at := null;
  end if;

  if public.vendor_requires_daily_stock(new.id, new.category_id)
    and new.is_checked_in
    and not public.daily_stock_confirmation_is_current(new.last_stock_update_timestamp, now())
  then
    if tg_op = 'UPDATE' and old.is_checked_in and old.category_id is distinct from new.category_id then
      new.is_checked_in := false;
      new.checked_in_at := null;
    else
      raise exception 'daily_stock_update_required';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.vendor_business_open_now(p_vendor uuid)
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
        not public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
        or public.daily_stock_confirmation_is_current(vendor.last_stock_update_timestamp, now())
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

create or replace function public.close_stale_daily_stock_vendors()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  closed_count integer;
begin
  update public.vendors as vendor
  set is_checked_in = false,
      checked_in_at = null
  where vendor.is_checked_in
    and public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
    and not public.daily_stock_confirmation_is_current(vendor.last_stock_update_timestamp, now());

  get diagnostics closed_count = row_count;
  return closed_count;
end;
$$;

revoke all on function public.close_stale_daily_stock_vendors() from public, anon, authenticated;
grant execute on function public.close_stale_daily_stock_vendors() to service_role;
