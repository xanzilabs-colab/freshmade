begin;

alter table public.vendors
  add column if not exists store_code text,
  add column if not exists uses_own_drivers boolean not null default false;

create or replace function public.new_store_code() returns text
language sql volatile set search_path = public, pg_temp as $$
  select 'FX-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
$$;

update public.vendors
set store_code = public.new_store_code()
where store_code is null;

alter table public.vendors alter column store_code set not null;

create unique index if not exists vendors_store_code_key
  on public.vendors(store_code);

create or replace function public.set_store_code() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.store_code := public.new_store_code();
  else
    new.store_code := old.store_code;
  end if;
  return new;
end $$;

drop trigger if exists vendors_store_code on public.vendors;
create trigger vendors_store_code before insert or update on public.vendors
for each row execute function public.set_store_code();

create table if not exists public.store_drivers (
  driver_id uuid primary key references public.driver_profiles(user_id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved')),
  created_at timestamptz not null default now()
);

alter table public.store_drivers enable row level security;
revoke all on public.store_drivers from public, anon, authenticated;
grant select on public.store_drivers to authenticated;

drop policy if exists store_drivers_read on public.store_drivers;
create policy store_drivers_read on public.store_drivers
for select to authenticated
using (
  driver_id = auth.uid()
  or exists (
    select 1
    from public.vendors v
    where v.id = vendor_id
      and v.owner_id = auth.uid()
  )
);

create or replace function public.join_store(p_code text) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_active boolean;
begin
  if not exists (
    select 1 from public.driver_profiles where user_id = auth.uid()
  ) then raise exception 'Not a driver'; end if;

  select exists (
    select 1
    from public.orders
    where driver_id = auth.uid()
      and status in ('preparing','ready','picked_up','out_for_delivery')
  ) into v_active;
  if v_active then raise exception 'Active delivery'; end if;

  select id into v_id
  from public.vendors
  where store_code = upper(trim(coalesce(p_code,'')))
    and uses_own_drivers;
  if v_id is null then raise exception 'Invalid store ID'; end if;

  insert into public.store_drivers(driver_id, vendor_id)
  values (auth.uid(), v_id)
  on conflict (driver_id) do update
  set vendor_id = excluded.vendor_id,
      status = 'pending',
      created_at = now();
end $$;

revoke all on function public.join_store(text) from public, anon, authenticated;
grant execute on function public.join_store(text) to authenticated;

create or replace function public.leave_store() returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_active boolean;
begin
  select exists (
    select 1
    from public.orders
    where driver_id = auth.uid()
      and status in ('preparing','ready','picked_up','out_for_delivery')
  ) into v_active;
  if v_active then raise exception 'Active delivery'; end if;

  delete from public.store_drivers where driver_id = auth.uid();
end $$;

revoke all on function public.leave_store() from public, anon, authenticated;
grant execute on function public.leave_store() to authenticated;

create or replace function public.review_store_driver(p_driver uuid, p_approve boolean)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_owner_exists boolean;
begin
  select exists (
    select 1
    from public.store_drivers s
    join public.vendors v on v.id = s.vendor_id
    where s.driver_id = p_driver
      and v.owner_id = auth.uid()
  ) into v_owner_exists;
  if not v_owner_exists then raise exception 'Not allowed'; end if;

  if p_approve then
    update public.store_drivers
    set status = 'approved'
    where driver_id = p_driver;
  else
    delete from public.store_drivers where driver_id = p_driver;
  end if;
end $$;

revoke all on function public.review_store_driver(uuid, boolean) from public, anon, authenticated;
grant execute on function public.review_store_driver(uuid, boolean) to authenticated;

alter table public.orders
  add column if not exists delivery_mode text not null default 'platform'
  check (delivery_mode in ('platform','own'));

create or replace function public.set_delivery_mode() returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    new.delivery_mode := old.delivery_mode;
  elsif new.vendor_id is not null then
    new.delivery_mode := case
      when exists (
        select 1
        from public.vendors
        where id = new.vendor_id
          and uses_own_drivers
      ) then 'own'
      else 'platform'
    end;
  else
    new.delivery_mode := 'platform';
  end if;
  return new;
end $$;

drop trigger if exists orders_delivery_mode on public.orders;
create trigger orders_delivery_mode before insert or update on public.orders
for each row execute function public.set_delivery_mode();

create or replace function public.driver_can_take(p_vendor uuid, p_mode text)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select case
    when p_vendor is null then true
    when not exists (
      select 1 from public.driver_profiles where user_id = auth.uid()
    ) then true
    when exists (
      select 1
      from public.store_drivers
      where driver_id = auth.uid()
        and status = 'approved'
    ) then
      p_mode = 'own'
      and exists (
        select 1
        from public.store_drivers
        where driver_id = auth.uid()
          and vendor_id = p_vendor
          and status = 'approved'
      )
    else p_mode = 'platform'
  end;
$$;

revoke all on function public.driver_can_take(uuid, text) from public, anon, authenticated;
grant execute on function public.driver_can_take(uuid, text) to authenticated;

drop policy if exists orders_store_driver_scope on public.orders;
create policy orders_store_driver_scope on public.orders
as restrictive for all to authenticated
using (
  customer_id = auth.uid()
  or driver_id = auth.uid()
  or exists (
    select 1
    from public.vendors v
    where v.id = vendor_id
      and v.owner_id = auth.uid()
  )
  or public.driver_can_take(vendor_id, delivery_mode)
)
with check (
  customer_id = auth.uid()
  or driver_id = auth.uid()
  or exists (
    select 1
    from public.vendors v
    where v.id = vendor_id
      and v.owner_id = auth.uid()
  )
  or public.driver_can_take(vendor_id, delivery_mode)
);

notify pgrst, 'reload schema';
commit;
