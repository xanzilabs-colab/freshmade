create table public.parcel_tracking_updates (
  parcel_id uuid primary key references public.parcel_deliveries(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('requested', 'assigned', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled')),
  updated_at timestamptz not null
);

alter table public.parcel_tracking_updates enable row level security;
revoke all on public.parcel_tracking_updates from public, anon, authenticated;
grant select on public.parcel_tracking_updates to authenticated;

create policy parcel_tracking_updates_customer_read
  on public.parcel_tracking_updates for select to authenticated
  using (customer_id = auth.uid());

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'parcel_tracking_updates'
  ) then
    alter publication supabase_realtime add table public.parcel_tracking_updates;
  end if;
end;
$$;

create or replace function public.sync_parcel_tracking_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  insert into public.parcel_tracking_updates (parcel_id, customer_id, status, updated_at)
  values (new.id, new.customer_id, new.status, new.updated_at)
  on conflict (parcel_id) do update
    set customer_id = excluded.customer_id,
        status = excluded.status,
        updated_at = excluded.updated_at;
  return new;
end;
$$;

revoke all on function public.sync_parcel_tracking_update() from public, anon, authenticated;

create trigger parcel_deliveries_sync_tracking_update
  after insert or update of status on public.parcel_deliveries
  for each row execute function public.sync_parcel_tracking_update();

insert into public.parcel_tracking_updates (parcel_id, customer_id, status, updated_at)
select id, customer_id, status, updated_at
from public.parcel_deliveries
on conflict (parcel_id) do update
  set customer_id = excluded.customer_id,
      status = excluded.status,
      updated_at = excluded.updated_at;
