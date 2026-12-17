do $$
begin
  if not exists (select 1 from pg_type where typname = 'boost_status') then
    execute 'create type boost_status as enum (''active'', ''ended'', ''cancelled'')';
  end if;
  if not exists (select 1 from pg_type where typname = 'boost_payment_method') then
    execute 'create type boost_payment_method as enum (''earnings'', ''paystack'')';
  end if;
end
$$;

create table if not exists public.vendor_boosts (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  duration_days int,
  duration_hours int,
  price_cents bigint not null check (price_cents >= 0),
  payment_method boost_payment_method not null,
  payment_reference text,
  status boost_status not null default 'active',
  created_at timestamptz not null default now(),
  constraint boost_dates check (ends_at > starts_at)
);

create index if not exists vendor_boosts_active_idx
  on public.vendor_boosts (vendor_id, ends_at)
  where status = 'active';

alter table public.vendor_boosts enable row level security;

drop policy if exists "vendor reads own boosts" on public.vendor_boosts;
create policy "vendor reads own boosts"
on public.vendor_boosts for select using (
  exists (
    select 1 from public.vendors v
    where v.id = vendor_id and v.owner_id = auth.uid()
  )
);

drop policy if exists "admins read boosts" on public.vendor_boosts;
create policy "admins read boosts"
on public.vendor_boosts for select using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  )
);

create or replace function public.vendor_is_boosted(v_id uuid, at_time timestamptz default now())
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.vendor_boosts b
    where b.vendor_id = v_id
      and b.status = 'active'
      and at_time >= b.starts_at
      and at_time < b.ends_at
  );
$$;

create or replace function public.extend_or_start_boost(
  v_id uuid,
  add_interval interval,
  p_price bigint,
  p_method boost_payment_method,
  p_ref text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  current_end timestamptz;
  new_id uuid;
  start_at timestamptz;
  v_dept department;
begin
  select department into v_dept
  from public.vendors
  where id = v_id;

  if v_dept is distinct from 'shop'::department then
    raise exception 'Only shop-department vendors can buy a boost';
  end if;

  select max(ends_at) into current_end
  from public.vendor_boosts
  where vendor_id = v_id and status = 'active';

  start_at := greatest(now(), coalesce(current_end, now()));

  insert into public.vendor_boosts (
    vendor_id, starts_at, ends_at, price_cents, payment_method, payment_reference
  )
  values (
    v_id, start_at, start_at + add_interval, p_price, p_method, p_ref
  )
  returning id into new_id;

  return new_id;
end;
$$;
