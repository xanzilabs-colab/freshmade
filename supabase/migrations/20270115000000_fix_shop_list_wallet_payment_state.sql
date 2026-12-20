create or replace function public.pay_shop_list_with_wallet(
  p_list_id uuid,
  p_customer_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_list public.shop_lists;
  v_wallet public.customer_wallets;
  v_attempt public.shop_list_payment_attempts;
  v_transaction public.payment_transactions;
  v_reference text;
begin
  if p_idempotency_key is null then raise exception 'idempotency_key_required'; end if;

  select * into v_attempt
  from public.shop_list_payment_attempts
  where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'status', v_attempt.status,
      'paymentTransactionId', v_attempt.payment_transaction_id,
      'idempotent', true
    );
  end if;

  select * into v_list
  from public.shop_lists
  where id = p_list_id and owner_id = p_customer_id
  for update;
  if not found or v_list.status <> 'claimed' or v_list.payment_status not in ('unpaid', 'failed')
    or not exists (
      select 1 from public.shop_runs
      where list_id = p_list_id and status = 'claimed' and driver_id is not null
        and claim_expires_at > now()
    ) then
    raise exception 'shop_list_not_payable';
  end if;
  if v_list.total_cents <= 0 then raise exception 'invalid_shop_list_total'; end if;

  select * into v_wallet
  from public.customer_wallets
  where customer_id = p_customer_id
  for update;
  if not found then raise exception 'wallet_not_found'; end if;
  if v_wallet.balance_cents < v_list.total_cents then
    return jsonb_build_object(
      'status', 'insufficient_balance',
      'balanceCents', v_wallet.balance_cents
    );
  end if;

  v_reference := 'shop-list:' || p_list_id::text || ':' || p_idempotency_key::text;
  insert into public.payment_transactions (
    reference, customer_id, payment_type, shop_list_id, status,
    amount_cents, currency, provider, channel
  ) values (
    v_reference, p_customer_id, 'shop_list', p_list_id, 'initialized',
    v_list.total_cents, 'ZAR', 'paystack', 'wallet'
  )
  returning * into v_transaction;

  insert into public.shop_list_payment_attempts (
    list_id, idempotency_key, payment_transaction_id, amount_cents, status
  ) values (
    p_list_id, p_idempotency_key, v_transaction.id, v_list.total_cents, 'processing'
  );

  update public.customer_wallets
  set balance_cents = balance_cents - v_list.total_cents
  where customer_id = p_customer_id
  returning * into v_wallet;

  insert into public.customer_wallet_transactions (
    customer_id, wallet_id, type, status, amount_cents,
    balance_after_cents, reference, idempotency_key, provider,
    description
  ) values (
    p_customer_id, v_wallet.wallet_id, 'spending', 'completed', v_list.total_cents,
    v_wallet.balance_cents, 'wallet:' || v_reference, p_idempotency_key, 'wallet',
    'Shop List payment'
  );

  update public.payment_transactions
  set status = 'paid', updated_at = now()
  where id = v_transaction.id;
  update public.shop_list_payment_attempts
  set status = 'paid'
  where idempotency_key = p_idempotency_key;
  update public.shop_lists
  set payment_status = 'paid',
      payment_option = 'wallet',
      paid_at = now(),
      checkout_ref = coalesce(checkout_ref, v_reference)
  where id = p_list_id;

  return jsonb_build_object(
    'status', 'paid',
    'paymentTransactionId', v_transaction.id,
    'balanceCents', v_wallet.balance_cents,
    'idempotent', false
  );
end;
$$;
