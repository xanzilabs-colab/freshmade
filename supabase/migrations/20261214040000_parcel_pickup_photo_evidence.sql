alter table public.parcel_deliveries
  add column pickup_image_paths text[] not null default '{}',
  add constraint parcel_deliveries_pickup_image_paths_check
    check (cardinality(pickup_image_paths) <= 5);

create or replace function public.clear_delivered_parcel_pin()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = 'cancelled' then
    new.pickup_pin_encrypted := null;
    new.dropoff_pin_encrypted := null;
  end if;
  return new;
end;
$$;

drop function public.transition_parcel_delivery(uuid, uuid, text, text);

create function public.transition_parcel_delivery(
  p_parcel_id uuid,
  p_driver_id uuid,
  p_action text,
  p_pin text default null,
  p_pickup_image_paths text[] default '{}'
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

  if p_action <> 'picked_up' and cardinality(p_pickup_image_paths) > 0 then
    raise exception 'parcel_action_invalid';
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
    if cardinality(p_pickup_image_paths) not between 1 and 5 then
      raise exception 'parcel_pickup_photos_required';
    end if;
    if p_pin is null or length(p_pin) <> 6 or encode(digest(p_pin, 'sha256'), 'hex') <> parcel.pickup_pin_hash then
      update public.parcel_deliveries
      set failed_pin_attempts = failed_pin_attempts + 1
      where id = p_parcel_id
      returning * into parcel;
      return parcel;
    end if;
    update public.parcel_deliveries
    set status = 'picked_up',
        picked_up_at = now(),
        pickup_image_paths = p_pickup_image_paths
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

revoke all on function public.transition_parcel_delivery(uuid, uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.transition_parcel_delivery(uuid, uuid, text, text, text[]) to service_role;
