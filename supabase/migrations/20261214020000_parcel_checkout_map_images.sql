alter table public.parcel_deliveries
  add column pickup_lat double precision,
  add column pickup_lng double precision,
  add column dropoff_lat double precision,
  add column dropoff_lng double precision,
  add column image_paths text[] not null default '{}',
  add column pickup_pin_encrypted text,
  add column payment_option text not null default 'cash_delivery',
  add column payment_method text not null default 'cash',
  add column payment_status text not null default 'unpaid',
  add column payment_provider text,
  add column provider_reference text,
  add column payment_collected_at timestamptz,
  add column payment_received_method text;

alter table public.parcel_deliveries
  add constraint parcel_deliveries_pickup_lat_check check (pickup_lat is null or pickup_lat between -90 and 90),
  add constraint parcel_deliveries_pickup_lng_check check (pickup_lng is null or pickup_lng between -180 and 180),
  add constraint parcel_deliveries_dropoff_lat_check check (dropoff_lat is null or dropoff_lat between -90 and 90),
  add constraint parcel_deliveries_dropoff_lng_check check (dropoff_lng is null or dropoff_lng between -180 and 180),
  add constraint parcel_deliveries_pickup_coordinates_check check ((pickup_lat is null) = (pickup_lng is null)),
  add constraint parcel_deliveries_dropoff_coordinates_check check ((dropoff_lat is null) = (dropoff_lng is null)),
  add constraint parcel_deliveries_image_paths_check check (cardinality(image_paths) <= 5),
  add constraint parcel_deliveries_payment_option_check check (payment_option in (
    'apple_pay', 'google_pay', 'card', 'saved_card', 'pay_online', 'cash_delivery', 'card_delivery'
  )),
  add constraint parcel_deliveries_payment_method_check check (payment_method in ('card', 'eft', 'cash')),
  add constraint parcel_deliveries_payment_status_check check (payment_status in ('pending', 'unpaid', 'paid', 'failed', 'refunded')),
  add constraint parcel_deliveries_payment_received_method_check check (
    payment_received_method is null or payment_received_method in ('cash', 'card')
  );

update public.parcel_deliveries
set payment_collected_at = cash_collected_at,
    payment_received_method = case when cash_collected_at is not null then 'cash' else null end,
    payment_status = case when cash_collected_at is not null then 'paid' else 'unpaid' end;

alter table public.payment_transactions
  drop constraint if exists payment_transactions_payment_type_check,
  drop constraint if exists payment_transactions_check;

alter table public.payment_transactions
  add constraint payment_transactions_payment_type_check
    check (payment_type in ('order', 'verification', 'parcel')),
  add constraint payment_transactions_checkout_subject_check
    check (
      (payment_type = 'order' and group_id is not null)
      or (payment_type in ('verification', 'parcel') and group_id is null)
    );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'parcel-images',
  'parcel-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.clear_delivered_parcel_pin()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status in ('picked_up', 'delivered', 'cancelled') then
    new.pickup_pin_encrypted := null;
  end if;
  if new.status in ('delivered', 'cancelled') then
    new.dropoff_pin_encrypted := null;
  end if;
  return new;
end;
$$;
create or replace function public.claim_parcel_delivery(p_parcel_id uuid, p_driver_id uuid)
returns public.parcel_deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  driver_row public.driver_profiles%rowtype;
  parcel public.parcel_deliveries%rowtype;
begin
  select * into driver_row
  from public.driver_profiles
  where user_id = p_driver_id
  for update;
  if not found or driver_row.is_demo then
    raise exception 'parcel_driver_required';
  end if;

  select * into parcel
  from public.parcel_deliveries
  where id = p_parcel_id
  for update;
  if not found
    or parcel.driver_id is not null
    or parcel.status <> 'requested'
    or (parcel.payment_option not in ('cash_delivery', 'card_delivery') and parcel.payment_status <> 'paid') then
    raise exception 'parcel_unavailable';
  end if;
  if parcel.payment_option = 'cash_delivery'
    and (not driver_row.is_cod_enabled or driver_row.unremitted_cash_debt >= 500) then
    raise exception 'cod_unavailable';
  end if;

  update public.parcel_deliveries
  set driver_id = p_driver_id,
      status = 'assigned',
      assigned_at = now()
  where id = p_parcel_id
  returning * into parcel;
  return parcel;
end;
$$;
revoke all on function public.claim_parcel_delivery(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_parcel_delivery(uuid, uuid) to service_role;

create or replace function public.transition_parcel_delivery(
  p_parcel_id uuid,
  p_driver_id uuid,
  p_action text,
  p_pin text default null
)
returns public.parcel_deliveries
language plpgsql
security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  parcel public.parcel_deliveries%rowtype;
  received_method text;
begin
  select * into parcel
  from public.parcel_deliveries
  where id = p_parcel_id and driver_id = p_driver_id
  for update;
  if not found then
    raise exception 'parcel_driver_mismatch';
  end if;
  if parcel.failed_pin_attempts >= 10 then
    raise exception 'parcel_pin_locked';
  end if;

  if p_action in ('collect_cash', 'collect_card') then
    received_method := case when p_action = 'collect_cash' then 'cash' else 'card' end;
    if (received_method = 'cash' and parcel.payment_option <> 'cash_delivery')
      or (received_method = 'card' and parcel.payment_option <> 'card_delivery') then
      raise exception 'parcel_action_invalid';
    end if;
    if not (
      (parcel.payer = 'sender' and parcel.status = 'assigned')
      or (parcel.payer = 'recipient' and parcel.status = 'out_for_delivery')
    ) or parcel.payment_status = 'paid' then
      raise exception 'parcel_transition_invalid';
    end if;
    update public.parcel_deliveries
    set payment_status = 'paid',
        payment_collected_at = now(),
        payment_received_method = received_method,
        cash_collected_at = case when received_method = 'cash' then now() else null end
    where id = p_parcel_id
    returning * into parcel;
  elsif p_action = 'picked_up' then
    if parcel.status <> 'assigned' then
      raise exception 'parcel_transition_invalid';
    end if;
    if parcel.payment_option in ('cash_delivery', 'card_delivery')
      and parcel.payer = 'sender'
      and parcel.payment_status <> 'paid' then
      raise exception 'parcel_payment_required';
    end if;
    if parcel.payment_option not in ('cash_delivery', 'card_delivery')
      and parcel.payment_status <> 'paid' then
      raise exception 'parcel_payment_required';
    end if;
    if p_pin is null or length(p_pin) <> 6 or encode(digest(p_pin, 'sha256'), 'hex') <> parcel.pickup_pin_hash then
      update public.parcel_deliveries
      set failed_pin_attempts = failed_pin_attempts + 1
      where id = p_parcel_id
      returning * into parcel;
      return parcel;
    end if;
    update public.parcel_deliveries
    set status = 'picked_up', picked_up_at = now()
    where id = p_parcel_id
    returning * into parcel;
  elsif p_action = 'on_the_way' then
    if parcel.status <> 'picked_up' then
      raise exception 'parcel_transition_invalid';
    end if;
    update public.parcel_deliveries
    set status = 'out_for_delivery', out_for_delivery_at = now()
    where id = p_parcel_id
    returning * into parcel;
  elsif p_action = 'delivered' then
    if parcel.status <> 'out_for_delivery' then
      raise exception 'parcel_transition_invalid';
    end if;
    if parcel.payment_status <> 'paid' then
      raise exception 'parcel_payment_required';
    end if;
    if p_pin is null or length(p_pin) <> 6 or encode(digest(p_pin, 'sha256'), 'hex') <> parcel.dropoff_pin_hash then
      update public.parcel_deliveries
      set failed_pin_attempts = failed_pin_attempts + 1
      where id = p_parcel_id
      returning * into parcel;
      return parcel;
    end if;
    update public.parcel_deliveries
    set status = 'delivered', delivered_at = now()
    where id = p_parcel_id
    returning * into parcel;
  else
    raise exception 'parcel_action_invalid';
  end if;
  return parcel;
end;
$$;
revoke all on function public.transition_parcel_delivery(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.transition_parcel_delivery(uuid, uuid, text, text) to service_role;

create or replace function public.record_parcel_delivery_earnings()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  debt numeric(10,2);
begin
  if new.status <> 'delivered'
    or old.status is not distinct from new.status
    or new.driver_id is null
    or new.payment_status <> 'paid' then
    return new;
  end if;

  insert into public.driver_ledger_entries(driver_id, parcel_id, amount_cents, available_at, memo)
  values (
    new.driver_id, new.id, new.parcel_price_cents, now(),
    'Parcel fare · ' || new.id
  ) on conflict do nothing;

  if new.payment_received_method = 'cash' then
    insert into public.driver_cash_ledger(driver_id, parcel_id, amount, kind, reference)
    values (
      new.driver_id, new.id, new.service_fee_cents::numeric / 100, 'cod_debt',
      'Parcel service fee · ' || new.id
    ) on conflict do nothing;

    select coalesce(sum(amount), 0) into debt
    from public.driver_cash_ledger
    where driver_id = new.driver_id;
    update public.driver_profiles
    set unremitted_cash_debt = greatest(0, debt),
        is_cod_enabled = greatest(0, debt) < 500
    where user_id = new.driver_id;
  end if;
  return new;
end;
$$;
