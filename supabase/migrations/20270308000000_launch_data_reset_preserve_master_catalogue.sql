-- Destructive launch reset for Supabase project ydlwbvxpxjpehxvlslqp.
-- Preserve every admin profile, the specified driver, and the master catalogue.
-- Do not apply to a different project. Storage objects are not deleted by this SQL.

begin;

do $$
begin
  if not exists (
    select 1
    from public.profiles p
    join public.driver_profiles d on d.user_id = p.id
    where p.id = 'ab27f5fe-0b51-46aa-8cad-b3cf421cc7e9'::uuid
      and p.role = 'driver'
  ) then
    raise exception 'Launch reset aborted: specified retained driver is missing or is not a driver.';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = 'f380632e-be57-4162-982f-b03318764f1a'::uuid
      and role = 'admin'
  ) then
    raise exception 'Launch reset aborted: specified retained admin is missing or is not an admin.';
  end if;

  if exists (
    select 1
    from public.vendor_subscriptions
    where provider_mode = 'live'
      and status in ('active', 'past_due')
  ) then
    raise exception 'Launch reset aborted: cancel live Paystack vendor subscriptions before clearing local records.';
  end if;

  if exists (
    select 1 from public.payouts
    where status in ('requested', 'processing') and transfer_code is not null
  ) or exists (
    select 1 from public.driver_payouts
    where status in ('requested', 'processing') and transfer_code is not null
  ) then
    raise exception 'Launch reset aborted: resolve in-flight payout transfers before clearing local records.';
  end if;

  if exists (
    select 1 from public.refunds
    where status in ('pending', 'processing')
  ) then
    raise exception 'Launch reset aborted: resolve pending or processing refunds before clearing local records.';
  end if;

  if exists (
    select 1 from public.customer_wallet_transactions
    where status = 'pending'
      and provider = 'paystack'
      and not is_demo
  ) then
    raise exception 'Launch reset aborted: resolve pending Paystack wallet deposits before clearing local records.';
  end if;
end;
$$;

create temporary table launch_reset_keep_users (
  user_id uuid primary key
) on commit drop;

insert into launch_reset_keep_users (user_id)
select id from public.profiles where role = 'admin'
on conflict do nothing;

insert into launch_reset_keep_users (user_id)
values
  ('ab27f5fe-0b51-46aa-8cad-b3cf421cc7e9'::uuid),
  ('f380632e-be57-4162-982f-b03318764f1a'::uuid)
on conflict do nothing;

delete from public.notification_attachments;
delete from public.notification_messages;
delete from public.customer_notifications;
delete from public.app_notifications;
delete from public.notification_outbox;
delete from public.push_subscriptions;
delete from public.push_tokens;

delete from public.ticket_attachments;
delete from public.ticket_messages;
delete from public.ticket_events;
delete from public.tickets;

delete from public.wa_messages;
delete from public.wa_sessions;
delete from public.wa_contacts;
delete from public.whatsapp_login_attempts;
delete from public.whatsapp_login_events;
delete from public.pending_logins;
delete from public.login_codes;

delete from public.admin_audit;
delete from public.vendor_location_audit;
delete from public.manual_driver_audit;
delete from public.driver_applications;
delete from public.driver_onboarding_documents;
delete from public.driver_legal_acceptances;
delete from public.driver_demo_wallet_entries;
delete from public.customer_addresses;

delete from public.market_listing_engagement_events;
delete from public.market_listing_ranking_snapshots;
delete from public.market_listing_ranking_days;
delete from public.market_shop_popular_ranking_snapshots;
delete from public.market_shop_popular_ranking_days;

delete from public.ad_campaign_impression_events;
delete from public.marketplace_promotion_banners;
delete from public.discount_code_redemptions;
delete from public.discount_code_campaigns;

delete from public.payment_confirmations;
delete from public.refunds;
delete from public.driver_ledger_entries;
delete from public.driver_cash_ledger;
delete from public.driver_cash_settlements;
delete from public.merchant_payout_settlements;
delete from public.ledger_entries;
delete from public.payout_requests;
delete from public.driver_payouts;
delete from public.payouts;
delete from public.vendor_subscriptions;
delete from public.merchant_subscriptions;

delete from public.shop_list_payment_attempts;
delete from public.payment_transactions;
delete from public.payment_methods;
delete from public.shop_run_cart_lines;
delete from public.shop_run_receipts;
delete from public.shop_run_events;
delete from public.shop_run_pins;
delete from public.shop_run_carts;
delete from public.shop_runs;
delete from public.shop_list_items;
delete from public.shop_list_groups;
delete from public.shop_lists;
delete from public.shop_catalogue_partner_products;
delete from public.shop_run_partners;

delete from public.customer_favorite_products;
delete from public.customer_favorite_vendors;
delete from public.product_reviews;
delete from public.shop_reviews;

delete from public.vendor_campaigns;
delete from public.vendor_boosts;
delete from public.shop_visibility_bookings;
delete from public.vendor_payout_schedules;
delete from public.vendor_category_assignments;
delete from public.vendor_legal_acceptances;
delete from public.local_market_requests;
delete from public.local_market_listings;

delete from public.order_tracking_locations;
delete from public.parcel_tracking_updates;
delete from public.parcel_deliveries;
delete from public.payment_events;
delete from public.customer_bank_details;
delete from public.customer_wallet_transactions;
delete from public.orders;
delete from public.checkout_groups;

delete from public.ad_campaigns;
delete from public.vendors;

update public.customer_wallets
set balance_cents = 0,
    demo_balance_cents = 0,
    pin_hash = null,
    pin_failed_attempts = 0,
    pin_locked_until = null;

update public.driver_profiles
set is_on_duty = false,
    last_location = null,
    last_seen_at = null,
    unremitted_cash_debt = 0,
    is_cod_enabled = true
where user_id in (select user_id from launch_reset_keep_users);

update public.driver_private
set paystack_recipient_code = null,
    paystack_recipient_mode = null
where driver_id in (select user_id from launch_reset_keep_users);

update public.routing_settings
set updated_by = null
where updated_by not in (select user_id from launch_reset_keep_users);

do $$
begin
  if to_regclass('public.boost_pricing') is not null then
    execute '
      update public.boost_pricing
      set updated_by = null
      where updated_by not in (select user_id from launch_reset_keep_users)
    ';
  end if;
end;
$$;

update public.homepage_sections
set updated_by = null
where updated_by not in (select user_id from launch_reset_keep_users);

update public.campaign_placements
set updated_by = null
where updated_by not in (select user_id from launch_reset_keep_users);

update public.shop_visibility_pricing
set updated_by = null
where updated_by not in (select user_id from launch_reset_keep_users);

update public.shop_visibility_discount_tiers
set updated_by = null
where updated_by not in (select user_id from launch_reset_keep_users);

delete from public.driver_private
where driver_id not in (select user_id from launch_reset_keep_users);

delete from auth.users
where id not in (select user_id from launch_reset_keep_users);

alter table public.checkout_groups
  drop constraint if exists checkout_groups_payment_option_check;
alter table public.checkout_groups
  add constraint checkout_groups_payment_option_check
  check (payment_option in (
    'apple_pay', 'google_pay', 'card', 'saved_card', 'pay_online', 'wallet', 'cash_delivery'
  ));

alter table public.orders
  drop constraint if exists orders_payment_option_check;
alter table public.orders
  add constraint orders_payment_option_check
  check (payment_option in (
    'apple_pay', 'google_pay', 'card', 'saved_card', 'pay_online', 'wallet', 'cash_delivery'
  ));

alter table public.parcel_deliveries
  drop constraint if exists parcel_deliveries_payment_option_check;
alter table public.parcel_deliveries
  add constraint parcel_deliveries_payment_option_check
  check (payment_option in (
    'apple_pay', 'google_pay', 'card', 'saved_card', 'pay_online', 'cash_delivery'
  ));

do $$
begin
  if exists (
    select 1 from auth.users
    where id not in (select user_id from launch_reset_keep_users)
  ) then
    raise exception 'Launch reset aborted: non-retained auth accounts remain.';
  end if;

  if exists (select 1 from public.vendors)
     or exists (select 1 from public.orders)
     or exists (select 1 from public.parcel_deliveries)
     or exists (select 1 from public.checkout_groups) then
    raise exception 'Launch reset aborted: transactional or vendor data remains.';
  end if;
end;
$$;

commit;
