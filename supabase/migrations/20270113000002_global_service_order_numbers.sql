create table public.service_order_number_registry (
  sequence_number bigint primary key,
  prefix text not null check (prefix in ('FE', 'FS', 'FP', 'FG')),
  entity_kind text not null check (entity_kind in ('checkout_group', 'order', 'parcel')),
  entity_id uuid not null,
  service_number text generated always as (
    prefix || '-' || lpad(sequence_number::text, 6, '0')
  ) stored,
  created_at timestamptz not null default now(),
  constraint service_order_number_sequence_range check (sequence_number between 1 and 999999),
  constraint service_order_number_number_unique unique (service_number),
  constraint service_order_number_entity_unique unique (entity_kind, entity_id)
);

alter table public.service_order_number_registry enable row level security;
revoke all on public.service_order_number_registry from public, anon, authenticated, service_role;

alter table public.orders add column service_number text;
alter table public.checkout_groups add column service_number text;
alter table public.parcel_deliveries add column service_number text;

alter table public.orders
  add constraint orders_service_number_unique unique (service_number),
  add constraint orders_service_number_registry_fk
    foreign key (service_number) references public.service_order_number_registry(service_number);

alter table public.checkout_groups
  add constraint checkout_groups_service_number_unique unique (service_number),
  add constraint checkout_groups_service_number_registry_fk
    foreign key (service_number) references public.service_order_number_registry(service_number);

alter table public.parcel_deliveries
  add constraint parcel_deliveries_service_number_unique unique (service_number),
  add constraint parcel_deliveries_service_number_registry_fk
    foreign key (service_number) references public.service_order_number_registry(service_number);

create or replace function public.allocate_service_order_number(
  p_prefix text,
  p_entity_kind text,
  p_entity_id uuid,
  p_sequence_number bigint default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  sequence_name text;
  allocated_sequence bigint;
  existing public.service_order_number_registry%rowtype;
begin
  if p_prefix not in ('FE', 'FS', 'FP', 'FG')
    or p_entity_kind not in ('checkout_group', 'order', 'parcel')
    or p_entity_id is null then
    raise exception 'invalid_service_order_number';
  end if;

  select * into existing
  from public.service_order_number_registry
  where entity_kind = p_entity_kind and entity_id = p_entity_id;
  if found then
    if existing.prefix <> p_prefix
      or (p_sequence_number is not null and existing.sequence_number <> p_sequence_number) then
      raise exception 'service_order_number_conflict';
    end if;
    return existing.service_number;
  end if;

  if p_sequence_number is null then
    sequence_name := pg_get_serial_sequence('public.orders', 'number');
    if sequence_name is null then raise exception 'orders_number_sequence_not_found'; end if;
    allocated_sequence := nextval(sequence_name::regclass);
  else
    allocated_sequence := p_sequence_number;
  end if;
  if allocated_sequence < 1 or allocated_sequence > 999999 then
    raise exception 'service_order_number_sequence_exhausted';
  end if;

  insert into public.service_order_number_registry(sequence_number, prefix, entity_kind, entity_id)
  values (allocated_sequence, p_prefix, p_entity_kind, p_entity_id);

  select * into existing
  from public.service_order_number_registry
  where entity_kind = p_entity_kind and entity_id = p_entity_id;
  return existing.service_number;
end;
$$;
revoke all on function public.allocate_service_order_number(text, text, uuid, bigint)
  from public, anon, authenticated, service_role;

create or replace function public.assign_order_service_number()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  vendor_department text;
  service_prefix text;
  group_number text;
begin
  if new.service_number is not null then
    raise exception 'service_order_number_is_database_managed';
  end if;

  select department::text into vendor_department
  from public.vendors
  where id = new.vendor_id;
  if not found then raise exception 'vendor_not_found'; end if;
  service_prefix := case when vendor_department = 'shop' then 'FS' else 'FE' end;

  group_number := public.allocate_service_order_number('FG', 'checkout_group', new.group_id);
  update public.checkout_groups
  set service_number = group_number
  where id = new.group_id and service_number is null;
  if not found and not exists (
    select 1 from public.checkout_groups
    where id = new.group_id and service_number = group_number
  ) then
    raise exception 'checkout_group_service_number_conflict';
  end if;

  new.service_number := public.allocate_service_order_number(
    service_prefix, 'order', new.id, new.number
  );
  return new;
end;
$$;
revoke all on function public.assign_order_service_number() from public, anon, authenticated, service_role;

create trigger orders_assign_service_number
before insert on public.orders
for each row execute function public.assign_order_service_number();

create or replace function public.assign_parcel_service_number()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.service_number is not null then
    raise exception 'service_order_number_is_database_managed';
  end if;
  new.service_number := public.allocate_service_order_number('FP', 'parcel', new.id);
  return new;
end;
$$;
revoke all on function public.assign_parcel_service_number() from public, anon, authenticated, service_role;

create trigger parcel_deliveries_assign_service_number
before insert on public.parcel_deliveries
for each row execute function public.assign_parcel_service_number();

create or replace function public.prevent_service_order_number_change()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.service_number is distinct from old.service_number then
    raise exception 'service_order_number_is_immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_service_order_number_change() from public, anon, authenticated, service_role;

create trigger orders_service_number_immutable
before update of service_number on public.orders
for each row execute function public.prevent_service_order_number_change();

create trigger checkout_groups_service_number_immutable
before update of service_number on public.checkout_groups
for each row execute function public.prevent_service_order_number_change();

create trigger parcel_deliveries_service_number_immutable
before update of service_number on public.parcel_deliveries
for each row execute function public.prevent_service_order_number_change();
