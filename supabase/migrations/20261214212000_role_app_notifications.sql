create table public.app_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references public.profiles(id) on delete cascade,
  recipient_role text not null check (recipient_role in ('vendor', 'driver')),
  vendor_id uuid references public.vendors(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  parcel_id uuid references public.parcel_deliveries(id) on delete cascade,
  ticket_id uuid references public.tickets(id) on delete cascade,
  event text not null,
  title text not null,
  body text not null,
  url text not null,
  dedupe_key text not null unique,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check ((recipient_role = 'vendor' and vendor_id is not null) or (recipient_role = 'driver' and vendor_id is null))
);

create index app_notifications_recipient_idx
  on public.app_notifications (recipient_user_id, created_at desc);
create index app_notifications_unread_idx
  on public.app_notifications (recipient_user_id, recipient_role)
  where read_at is null;

alter table public.app_notifications enable row level security;
revoke all on public.app_notifications from public, anon, authenticated;
grant select on public.app_notifications to authenticated;

create policy "Users can read their own role notifications"
  on public.app_notifications for select to authenticated
  using (
    recipient_user_id = auth.uid()
    and recipient_role::user_role = public.auth_role()
    and (
      (recipient_role = 'vendor' and exists (
        select 1 from public.vendors v
        where v.id = vendor_id and v.owner_id = auth.uid()
      ))
      or (recipient_role = 'driver' and exists (
        select 1 from public.driver_profiles d where d.user_id = auth.uid()
      ))
    )
  );
