create table public.vendor_payout_schedules (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  frequency text not null check (frequency in ('weekly', 'monthly')),
  weekly_day smallint,
  monthly_day smallint,
  enabled boolean not null default true,
  next_run_at timestamptz not null,
  last_attempt_at timestamptz,
  last_request_id uuid references public.payout_requests(id) on delete set null,
  last_result text check (
    last_result is null or last_result in (
      'requested',
      'no_balance',
      'bank_details_required',
      'vendor_inactive',
      'not_eligible'
    )
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (frequency = 'weekly' and weekly_day between 1 and 7 and monthly_day is null)
    or (frequency = 'monthly' and weekly_day is null and monthly_day between 1 and 31)
  )
);

create index vendor_payout_schedules_due_idx
  on public.vendor_payout_schedules(next_run_at)
  where enabled;

create trigger vendor_payout_schedules_updated
  before update on public.vendor_payout_schedules
  for each row execute function public.set_updated_at();

alter table public.vendor_payout_schedules enable row level security;
revoke all on public.vendor_payout_schedules from public, anon, authenticated;
grant select, insert, update, delete on public.vendor_payout_schedules to service_role;

create or replace function public.next_vendor_payout_run(
  p_frequency text,
  p_weekly_day integer,
  p_monthly_day integer,
  p_after timestamptz
)
returns timestamptz
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_local_now timestamp without time zone := p_after at time zone 'Africa/Johannesburg';
  v_month date;
  v_date date;
  v_candidate timestamp without time zone;
  v_last_day integer;
begin
  if p_frequency = 'weekly' then
    if p_weekly_day is null or p_weekly_day not between 1 and 7 or p_monthly_day is not null then
      raise exception 'invalid_payout_schedule';
    end if;
    v_date := v_local_now::date
      + ((p_weekly_day - extract(isodow from v_local_now)::integer + 7) % 7);
    v_candidate := v_date + time '09:00';
    if v_candidate <= v_local_now then
      v_candidate := v_candidate + interval '7 days';
    end if;
  elsif p_frequency = 'monthly' then
    if p_monthly_day is null or p_monthly_day not between 1 and 31 or p_weekly_day is not null then
      raise exception 'invalid_payout_schedule';
    end if;
    v_month := date_trunc('month', v_local_now)::date;
    v_last_day := extract(day from (v_month + interval '1 month' - interval '1 day'))::integer;
    v_date := v_month + (least(p_monthly_day, v_last_day) - 1);
    v_candidate := v_date + time '09:00';
    if v_candidate <= v_local_now then
      v_month := (v_month + interval '1 month')::date;
      v_last_day := extract(day from (v_month + interval '1 month' - interval '1 day'))::integer;
      v_date := v_month + (least(p_monthly_day, v_last_day) - 1);
      v_candidate := v_date + time '09:00';
    end if;
  else
    raise exception 'invalid_payout_schedule';
  end if;

  return v_candidate at time zone 'Africa/Johannesburg';
end;
$$;

create or replace function public.save_vendor_payout_schedule(
  p_vendor_id uuid,
  p_frequency text,
  p_weekly_day integer,
  p_monthly_day integer
)
returns public.vendor_payout_schedules
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor record;
  v_operating_since timestamptz;
  v_schedule public.vendor_payout_schedules;
begin
  if p_frequency is null
    or p_frequency not in ('weekly', 'monthly')
    or (p_frequency = 'weekly' and (p_weekly_day is null or p_weekly_day not between 1 and 7 or p_monthly_day is not null))
    or (p_frequency = 'monthly' and (p_monthly_day is null or p_monthly_day not between 1 and 31 or p_weekly_day is not null)) then
    raise exception 'invalid_payout_schedule';
  end if;

  select status::text, is_demo, created_at, status_changed_at, proxy_approved_at
    into v_vendor
  from public.vendors
  where id = p_vendor_id
  for update;
  if not found then
    raise exception 'vendor_not_found';
  end if;
  if v_vendor.is_demo then
    raise exception 'vendor_not_eligible';
  end if;
  if v_vendor.status not in ('active', 'proxy_approved') then
    raise exception 'vendor_inactive';
  end if;

  v_operating_since := greatest(
    coalesce(v_vendor.status_changed_at, v_vendor.created_at),
    coalesce(v_vendor.proxy_approved_at, v_vendor.created_at)
  );
  if v_operating_since >= now() - interval '30 days' then
    raise exception 'vendor_not_eligible';
  end if;

  insert into public.vendor_payout_schedules(
    vendor_id, frequency, weekly_day, monthly_day, enabled, next_run_at,
    last_attempt_at, last_request_id, last_result
  ) values (
    p_vendor_id, p_frequency, p_weekly_day, p_monthly_day, true,
    public.next_vendor_payout_run(p_frequency, p_weekly_day, p_monthly_day, now()),
    null, null, null
  )
  on conflict (vendor_id) do update set
    frequency = excluded.frequency,
    weekly_day = excluded.weekly_day,
    monthly_day = excluded.monthly_day,
    enabled = true,
    next_run_at = excluded.next_run_at,
    last_attempt_at = null,
    last_request_id = null,
    last_result = null
  returning * into v_schedule;

  return v_schedule;
end;
$$;

create or replace function public.process_due_vendor_payouts()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule record;
  v_operating_since timestamptz;
  v_available numeric(10,2);
  v_request public.payout_requests;
  v_next_run_at timestamptz;
  v_requested integer := 0;
  v_result text;
begin
  for v_schedule in
    select
      schedule.vendor_id,
      schedule.frequency,
      schedule.weekly_day,
      schedule.monthly_day,
      vendor.owner_id,
      vendor.status::text as status,
      vendor.is_demo,
      vendor.created_at,
      vendor.status_changed_at,
      vendor.proxy_approved_at,
      vendor.bank_name,
      vendor.account_holder_name,
      vendor.account_number
    from public.vendor_payout_schedules schedule
    join public.vendors vendor on vendor.id = schedule.vendor_id
    where schedule.enabled
      and schedule.next_run_at <= now()
    order by schedule.next_run_at
    for update of schedule skip locked
  loop
    v_next_run_at := public.next_vendor_payout_run(
      v_schedule.frequency,
      v_schedule.weekly_day,
      v_schedule.monthly_day,
      now()
    );
    v_result := null;
    v_request := null;

    v_operating_since := greatest(
      coalesce(v_schedule.status_changed_at, v_schedule.created_at),
      coalesce(v_schedule.proxy_approved_at, v_schedule.created_at)
    );

    if v_schedule.is_demo or v_schedule.status not in ('active', 'proxy_approved') then
      v_result := 'vendor_inactive';
    elsif v_operating_since >= now() - interval '30 days' then
      v_result := 'not_eligible';
    elsif coalesce(v_schedule.bank_name, '') = ''
      or coalesce(v_schedule.account_holder_name, '') = ''
      or coalesce(v_schedule.account_number, '') = '' then
      v_result := 'bank_details_required';
    else
      v_available := public.payout_available_for_request(v_schedule.owner_id, 'vendor');
      if v_available <= 0 then
        v_result := 'no_balance';
      else
        v_request := public.request_payout(v_schedule.owner_id, 'vendor', v_available);
        v_result := 'requested';
        v_requested := v_requested + 1;
      end if;
    end if;

    update public.vendor_payout_schedules
    set next_run_at = v_next_run_at,
        last_attempt_at = now(),
        last_request_id = v_request.id,
        last_result = v_result
    where vendor_id = v_schedule.vendor_id;
  end loop;

  return v_requested;
end;
$$;

revoke all on function public.next_vendor_payout_run(text, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.save_vendor_payout_schedule(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.process_due_vendor_payouts() from public, anon, authenticated;
grant execute on function public.next_vendor_payout_run(text, integer, integer, timestamptz) to service_role;
grant execute on function public.save_vendor_payout_schedule(uuid, text, integer, integer) to service_role;
grant execute on function public.process_due_vendor_payouts() to service_role;
