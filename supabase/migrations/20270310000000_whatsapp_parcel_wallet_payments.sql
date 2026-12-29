alter table public.parcel_deliveries
  drop constraint if exists parcel_deliveries_payment_option_check;

alter table public.parcel_deliveries
  add constraint parcel_deliveries_payment_option_check check (payment_option in (
    'apple_pay', 'google_pay', 'card', 'saved_card', 'pay_online', 'cash_delivery', 'card_delivery', 'wallet'
  ));

create or replace function public.pay_parcel_with_wallet(p_customer uuid, p_parcel uuid)
returns public.parcel_deliveries
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_parcel public.parcel_deliveries%rowtype;
  v_wallet public.customer_wallets%rowtype;
  v_balance_after integer;
begin
  select * into v_parcel
  from public.parcel_deliveries
  where id = p_parcel and customer_id = p_customer
  for update;
  if not found then
    raise exception 'parcel_not_found';
  end if;
  if v_parcel.payment_option <> 'wallet' then
    raise exception 'parcel_payment_option_invalid';
  end if;
  if v_parcel.payment_status = 'paid' and v_parcel.payment_provider = 'wallet' then
    return v_parcel;
  end if;
  if v_parcel.status <> 'requested' or v_parcel.payment_status not in ('pending', 'unpaid') then
    raise exception 'parcel_payment_not_available';
  end if;

  select * into v_wallet
  from public.customer_wallets
  where customer_id = p_customer
  for update;
  if not found then
    raise exception 'wallet_not_found';
  end if;
  if v_wallet.balance_cents - v_wallet.demo_balance_cents < v_parcel.fare_cents then
    raise exception 'wallet_insufficient_funds';
  end if;

  v_balance_after := v_wallet.balance_cents - v_parcel.fare_cents;
  update public.customer_wallets
  set balance_cents = v_balance_after
  where customer_id = p_customer;

  insert into public.customer_wallet_transactions (
    customer_id, wallet_id, type, status, amount_cents, balance_after_cents,
    reference, provider, provider_reference, is_demo, description
  ) values (
    p_customer, v_wallet.wallet_id, 'spending', 'completed', v_parcel.fare_cents,
    v_balance_after, 'parcel-wallet:' || v_parcel.id::text, 'wallet',
    v_parcel.id::text, false, 'Parcel fare - ' || v_parcel.service_number
  );

  update public.parcel_deliveries
  set payment_status = 'paid',
      payment_provider = 'wallet',
      provider_reference = 'wallet:' || v_parcel.id::text
  where id = v_parcel.id
  returning * into v_parcel;
  return v_parcel;
end;
$$;

revoke all on function public.pay_parcel_with_wallet(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pay_parcel_with_wallet(uuid, uuid) to service_role;
