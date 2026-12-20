alter table public.shop_runs
  add column if not exists driver_arrived_at timestamptz;

create table public.shop_run_pins (
  run_id uuid primary key references public.shop_runs(id) on delete cascade,
  pin text not null check (pin ~ '^[0-9]{6}$'),
  attempts integer not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now()
);

insert into public.shop_run_pins (run_id, pin)
select r.id,
  lpad((
    (
      (get_byte(pin_bytes, 0)::bigint << 24)
      + (get_byte(pin_bytes, 1)::bigint << 16)
      + (get_byte(pin_bytes, 2)::bigint << 8)
      + get_byte(pin_bytes, 3)::bigint
    ) % 1000000
  )::text, 6, '0')
from (
  select id, extensions.gen_random_bytes(4) as pin_bytes
  from public.shop_runs
  where status = 'out_for_delivery'
) r
on conflict (run_id) do nothing;

alter table public.shop_run_pins enable row level security;
revoke all on public.shop_run_pins from public, anon, authenticated;
grant all privileges on public.shop_run_pins to service_role;

create or replace function public.mark_shop_run_driver_outside(
  p_run_id uuid,
  p_driver_id uuid
)
returns public.shop_runs
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_run public.shop_runs;
begin
  select * into v_run
  from public.shop_runs
  where id = p_run_id and driver_id = p_driver_id
  for update;
  if not found or v_run.status <> 'out_for_delivery' then
    raise exception 'shop_run_transition_invalid';
  end if;

  if v_run.driver_arrived_at is null then
    update public.shop_runs
    set driver_arrived_at = now()
    where id = p_run_id
    returning * into v_run;
    insert into public.shop_run_events (run_id, event_type, actor_id)
    values (p_run_id, 'driver_outside', p_driver_id);
  end if;
  return v_run;
end;
$$;

revoke all on function public.mark_shop_run_driver_outside(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.mark_shop_run_driver_outside(uuid, uuid)
  to service_role;

create or replace function public.shop_run_driver_location(
  p_list_id uuid,
  p_customer_id uuid
)
returns table (lat double precision, lng double precision, last_seen_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
  select st_y(dp.last_location::geometry), st_x(dp.last_location::geometry), dp.last_seen_at
  from public.shop_runs r
  join public.shop_lists l on l.id = r.list_id
  join public.driver_profiles dp on dp.user_id = r.driver_id
  where r.list_id = p_list_id
    and l.owner_id = p_customer_id
    and r.status = 'out_for_delivery'
    and dp.is_on_duty
    and not dp.is_demo
    and dp.last_location is not null
    and dp.last_seen_at > now() - interval '2 minutes'
  limit 1;
$$;

revoke all on function public.shop_run_driver_location(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.shop_run_driver_location(uuid, uuid)
  to service_role;
