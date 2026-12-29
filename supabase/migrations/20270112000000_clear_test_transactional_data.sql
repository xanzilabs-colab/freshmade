-- DESTRUCTIVE: removes all order, Shop List, errand, parcel, and vendor campaign history.
-- Campaign pricing, placement configuration, discount promotions, and platform banners are retained.
do $$
declare
  order_ids uuid[];
  checkout_group_ids uuid[];
  shop_list_ids uuid[];
  parcel_ids uuid[];
  refund_ids uuid[];
begin
  select coalesce(array_agg(id), '{}'::uuid[])
  into order_ids
  from public.orders;

  select coalesce(array_agg(distinct group_id), '{}'::uuid[])
  into checkout_group_ids
  from public.orders;

  select coalesce(array_agg(id), '{}'::uuid[])
  into shop_list_ids
  from public.shop_lists;

  select coalesce(array_agg(id), '{}'::uuid[])
  into parcel_ids
  from public.parcel_deliveries;

  select coalesce(array_agg(id), '{}'::uuid[])
  into refund_ids
  from public.refunds
  where order_id = any(order_ids)
     or group_id = any(checkout_group_ids)
     or shop_list_id = any(shop_list_ids);

  delete from public.customer_notifications
  where order_id = any(order_ids)
     or refund_id = any(refund_ids);

  delete from public.notification_outbox
  where payload->>'shopListId' = any(array(select unnest(shop_list_ids)::text))
     or payload->>'parcelId' = any(array(select unnest(parcel_ids)::text));

  delete from public.tickets
  where order_id = any(order_ids);

  delete from public.ledger_entries
  where order_id = any(order_ids);

  delete from public.driver_ledger_entries
  where order_id = any(order_ids)
     or parcel_id = any(parcel_ids);

  delete from public.driver_cash_ledger
  where order_id = any(order_ids)
     or parcel_id = any(parcel_ids);

  delete from public.payment_confirmations
  where order_id = any(order_ids);

  delete from public.shop_list_payment_attempts
  where list_id = any(shop_list_ids);

  delete from public.payment_transactions
  where (payment_type = 'order' and group_id = any(checkout_group_ids))
     or (payment_type = 'shop_list' and shop_list_id = any(shop_list_ids))
     or (payment_type = 'parcel' and reference = any(array(select unnest(parcel_ids)::text)));

  delete from public.payment_events;

  delete from public.refunds
  where id = any(refund_ids);

  delete from public.shop_runs
  where list_id = any(shop_list_ids);

  delete from public.shop_lists
  where id = any(shop_list_ids);

  delete from public.parcel_deliveries
  where id = any(parcel_ids);

  delete from public.orders
  where id = any(order_ids);

  delete from public.checkout_groups
  where id = any(checkout_group_ids);

  update public.driver_profiles as driver
  set unremitted_cash_debt = greatest(0, coalesce(ledger.total_debt, 0)),
      is_cod_enabled = greatest(0, coalesce(ledger.total_debt, 0)) < 500
  from (
    select profile.user_id, coalesce(sum(entry.amount), 0) as total_debt
    from public.driver_profiles as profile
    left join public.driver_cash_ledger as entry
      on entry.driver_id = profile.user_id
    group by profile.user_id
  ) as ledger
  where driver.user_id = ledger.user_id;
end
$$;

delete from public.vendor_campaigns;
delete from public.ad_campaigns;
delete from public.shop_visibility_bookings;
delete from public.vendor_boosts;
