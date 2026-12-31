begin;

create or replace function public.claim_delivery_order(
  p_order_id uuid,
  p_driver_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  driver_row public.driver_profiles%rowtype;
  order_row public.orders%rowtype;
  active_order_exists boolean;
begin
  select * into driver_row
  from public.driver_profiles
  where user_id = p_driver_id
  for update;
  if not found then raise exception 'driver_not_found'; end if;

  select * into order_row
  from public.orders
  where id = p_order_id
  for update;
  if not found
    or order_row.driver_id is not null
    or order_row.fulfilment <> 'delivery'
    or order_row.status not in ('preparing','ready')
    or order_row.is_demo is distinct from driver_row.is_demo
  then raise exception 'delivery_unavailable'; end if;

  if order_row.payment_option = 'cash_delivery'
    and (not driver_row.is_cod_enabled or driver_row.unremitted_cash_debt >= 500)
  then raise exception 'cod_unavailable'; end if;

  if order_row.is_livestock_order
    and (not driver_row.is_livestock_courier or driver_row.vehicle_type <> 'van')
  then raise exception 'livestock_van_required'; end if;

  if order_row.delivery_mode = 'own' then
    if not exists (
      select 1
      from public.store_drivers
      where driver_id = p_driver_id
        and vendor_id = order_row.vendor_id
        and status = 'approved'
    ) then raise exception 'own_delivery_store_mismatch'; end if;
  else
    if exists (
      select 1
      from public.store_drivers
      where driver_id = p_driver_id
        and status = 'approved'
    ) then raise exception 'platform_order_store_driver'; end if;
  end if;

  select exists (
    select 1
    from public.orders active_order
    where active_order.driver_id = p_driver_id
      and active_order.id <> p_order_id
      and active_order.status in ('preparing','ready','picked_up','out_for_delivery')
      and (active_order.is_livestock_order or order_row.is_livestock_order)
  ) into active_order_exists;
  if active_order_exists then raise exception 'livestock_direct_delivery_only'; end if;

  update public.orders
  set driver_id = p_driver_id,
      driver_claimed_at = now()
  where id = p_order_id
  returning * into order_row;

  return to_jsonb(order_row);
end $$;

revoke all on function public.claim_delivery_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_delivery_order(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
