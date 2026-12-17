do $$
begin
  if not exists (select 1 from pg_type where typname = 'boost_option_type') then
    execute 'create type boost_option_type as enum (''hours'', ''days'', ''bundle'', ''custom_per_day'')';
  end if;
end
$$;

create table if not exists public.boost_pricing (
  id uuid primary key default gen_random_uuid(),
  option_type boost_option_type not null,
  label text not null,
  duration_hours int check (duration_hours is null or duration_hours > 0),
  duration_days int check (duration_days is null or duration_days > 0),
  price_cents bigint not null default 0 check (price_cents >= 0),
  discount_from_days int,
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  is_active boolean not null default false,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

insert into public.boost_pricing (option_type, label, duration_hours, duration_days, is_active)
select * from (values
  ('hours'::boost_option_type, '24 hours', 24, null::int, false),
  ('days'::boost_option_type, '2 days', null::int, 2, false),
  ('bundle'::boost_option_type, '3 days', null::int, 3, false),
  ('bundle'::boost_option_type, '5 days', null::int, 5, false),
  ('bundle'::boost_option_type, '7 days', null::int, 7, false),
  ('custom_per_day'::boost_option_type, 'Custom days', null::int, null::int, false)
) v(option_type, label, duration_hours, duration_days, is_active)
where not exists (select 1 from public.boost_pricing);

alter table public.boost_pricing enable row level security;

drop policy if exists "vendors read active boost pricing" on public.boost_pricing;
create policy "vendors read active boost pricing"
on public.boost_pricing for select using (
  is_active and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'vendor'
  )
);

drop policy if exists "admins manage boost pricing" on public.boost_pricing;
create policy "admins manage boost pricing"
on public.boost_pricing for all using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  )
) with check (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  )
);
