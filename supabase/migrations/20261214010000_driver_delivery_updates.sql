alter table public.orders
  add column driver_arrived_at timestamptz;

alter table public.parcel_deliveries
  add column driver_arrived_at timestamptz,
  add column whatsapp_updates_enabled boolean not null default false,
  add column whatsapp_updates_consented_at timestamptz,
  add column dropoff_pin_encrypted text,
  add column tracking_token text;

update public.parcel_deliveries
set tracking_token = encode(gen_random_bytes(32), 'hex')
where tracking_token is null;

alter table public.parcel_deliveries
  alter column tracking_token set not null;

create unique index parcel_deliveries_tracking_token_idx
  on public.parcel_deliveries(tracking_token);

create or replace function public.clear_delivered_parcel_pin()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status in ('delivered', 'cancelled') then
    new.dropoff_pin_encrypted := null;
  end if;
  return new;
end;
$$;

create trigger parcel_deliveries_clear_dropoff_pin
before update of status on public.parcel_deliveries
for each row
execute function public.clear_delivered_parcel_pin();

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'parcel_deliveries'
  ) then
    alter publication supabase_realtime add table public.parcel_deliveries;
  end if;
end
$$;

create or replace function public.mark_order_driver_outside(
  p_order_id uuid,
  p_driver_id uuid
)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  order_row public.orders%rowtype;
begin
  select * into order_row
  from public.orders
  where id = p_order_id and driver_id = p_driver_id
  for update;
  if not found then
    raise exception 'order_driver_mismatch';
  end if;
  if order_row.status <> 'out_for_delivery' then
    raise exception 'order_transition_invalid';
  end if;

  if order_row.driver_arrived_at is null then
    update public.orders
    set driver_arrived_at = now()
    where id = p_order_id
    returning * into order_row;

    insert into public.order_events (
      order_id, actor_id, actor_role, from_status, to_status, note
    ) values (
      p_order_id, p_driver_id, 'driver', 'out_for_delivery', 'out_for_delivery', 'driver_outside'
    );
  end if;
  return order_row;
end;
$$;
revoke all on function public.mark_order_driver_outside(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mark_order_driver_outside(uuid, uuid) to service_role;

create or replace function public.mark_parcel_driver_outside(
  p_parcel_id uuid,
  p_driver_id uuid
)
returns public.parcel_deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  parcel public.parcel_deliveries%rowtype;
begin
  select * into parcel
  from public.parcel_deliveries
  where id = p_parcel_id and driver_id = p_driver_id
  for update;
  if not found then
    raise exception 'parcel_driver_mismatch';
  end if;
  if parcel.status <> 'out_for_delivery' then
    raise exception 'parcel_transition_invalid';
  end if;

  if parcel.driver_arrived_at is null then
    update public.parcel_deliveries
    set driver_arrived_at = now()
    where id = p_parcel_id
    returning * into parcel;
  end if;
  return parcel;
end;
$$;
revoke all on function public.mark_parcel_driver_outside(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mark_parcel_driver_outside(uuid, uuid) to service_role;
