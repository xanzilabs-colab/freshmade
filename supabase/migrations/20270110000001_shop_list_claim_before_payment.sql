alter table public.shop_runs
  add column if not exists claim_expires_at timestamptz;

create index if not exists shop_runs_unpaid_claim_expiry_idx
  on public.shop_runs (claim_expires_at)
  where status = 'claimed' and claim_expires_at is not null;

create or replace function public.create_shop_run_for_submitted_list()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  insert into public.shop_runs (list_id, status)
  values (new.id, 'open')
  on conflict (list_id) do nothing;
  return new;
end;
$$;

drop trigger if exists shop_lists_create_run_after_submission on public.shop_lists;
create trigger shop_lists_create_run_after_submission
  after update of status on public.shop_lists
  for each row
  when (new.status = 'submitted')
  execute function public.create_shop_run_for_submitted_list();

create or replace function public.notify_customer_shop_run_claimed()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_owner_id uuid;
  v_list_name text;
  v_customer_name text;
  v_phone text;
  v_dedupe text;
  v_body text;
  v_url text;
begin
  if new.status <> 'claimed' or old.status <> 'open' or new.driver_id is null then
    return new;
  end if;

  select l.owner_id, l.name, p.full_name, p.phone_e164
    into v_owner_id, v_list_name, v_customer_name, v_phone
  from public.shop_lists l
  join public.profiles p on p.id = l.owner_id
  where l.id = new.list_id;
  if not found then
    raise exception 'shop_list_customer_not_found';
  end if;

  v_dedupe := 'shop-list-claimed:' || new.id::text || ':' || new.claimed_at::text;
  v_body := coalesce(nullif(v_customer_name, ''), 'Hi') || ', a shopper accepted "' || v_list_name
    || '". Please pay in Fetcha within 15 minutes so shopping can start.';
  v_url := '/shop-lists/' || new.list_id::text;

  insert into public.notification_outbox (channel, user_id, event, payload, dedupe_key)
  values (
    'push',
    v_owner_id,
    'shop_list_claimed',
    jsonb_build_object(
      'title', 'Your shopper accepted',
      'body', 'Please pay for "' || v_list_name || '" within 15 minutes so shopping can start.',
      'url', v_url,
      'shopListId', new.list_id
    ),
    'push:' || v_dedupe
  )
  on conflict (dedupe_key) do nothing;

  if v_phone is not null then
    insert into public.notification_outbox (channel, phone_e164, event, payload, dedupe_key)
    values (
      'whatsapp',
      v_phone,
      'shop_list_claimed',
      jsonb_build_object(
        'text', v_body || ' Open your Shop List: ' || v_url,
        'shopListId', new.list_id
      ),
      'wa:' || v_dedupe
    )
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists shop_runs_notify_customer_on_claim on public.shop_runs;
create trigger shop_runs_notify_customer_on_claim
  after update of status on public.shop_runs
  for each row
  execute function public.notify_customer_shop_run_claimed();

create or replace function public.claim_shop_run(
  p_run_id uuid,
  p_driver_id uuid
)
returns public.shop_runs
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_run public.shop_runs;
  v_list public.shop_lists;
begin
  if not exists (
    select 1
    from public.profiles p
    join public.driver_profiles d on d.user_id = p.id
    where p.id = p_driver_id and p.role = 'driver'
  ) then
    raise exception 'shop_run_driver_required';
  end if;

  select * into v_run
  from public.shop_runs
  where id = p_run_id
  for update;
  if not found or v_run.status <> 'open' or v_run.driver_id is not null then
    raise exception 'shop_run_unavailable';
  end if;

  select * into v_list
  from public.shop_lists
  where id = v_run.list_id
  for update;
  if not found
    or not (
      (v_list.status = 'submitted' and v_list.payment_status in ('unpaid', 'failed'))
      or (v_list.status = 'paid' and v_list.payment_status = 'paid')
    ) then
    raise exception 'shop_list_not_claimable';
  end if;

  update public.shop_lists
  set status = 'claimed'
  where id = v_list.id;

  update public.shop_runs
  set driver_id = p_driver_id,
      status = 'claimed',
      claimed_at = now(),
      claim_expires_at = case
        when v_list.payment_status = 'paid' then null
        else now() + interval '15 minutes'
      end
  where id = p_run_id
  returning * into v_run;
  return v_run;
end;
$$;

create or replace function public.start_shop_run(
  p_run_id uuid,
  p_driver_id uuid,
  p_mode public.shop_run_mode,
  p_partner_id uuid default null
)
returns public.shop_runs
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_run public.shop_runs;
begin
  select * into v_run
  from public.shop_runs
  where id = p_run_id and driver_id = p_driver_id
  for update;
  if not found or v_run.status <> 'claimed' then
    raise exception 'shop_run_not_startable';
  end if;
  if not exists (
    select 1 from public.shop_lists
    where id = v_run.list_id and status = 'claimed' and payment_status = 'paid'
  ) then
    raise exception 'shop_run_payment_required';
  end if;
  if p_mode = 'partner_pickup' and not exists (
    select 1 from public.shop_run_partners
    where id = p_partner_id and is_enabled and agreement_signed_at is not null
  ) then
    raise exception 'shop_run_partner_unavailable';
  end if;
  if p_mode = 'in_store' and p_partner_id is not null then
    raise exception 'shop_run_unexpected_partner';
  end if;

  update public.shop_runs
  set mode = p_mode,
      partner_id = p_partner_id,
      status = 'shopping',
      started_at = now(),
      claim_expires_at = null
  where id = p_run_id
  returning * into v_run;
  update public.shop_lists
  set status = 'shopping'
  where id = v_run.list_id and status = 'claimed' and payment_status = 'paid';
  if not found then raise exception 'shop_run_payment_required'; end if;
  insert into public.shop_run_carts (run_id)
  values (p_run_id)
  on conflict (run_id) do nothing;
  insert into public.shop_run_events (run_id, event_type, actor_id, payload)
  values (p_run_id, 'started', p_driver_id, jsonb_build_object('mode', p_mode, 'partner_id', p_partner_id));
  return v_run;
end;
$$;

create or replace function public.sync_shop_list_payment_transaction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.payment_type <> 'shop_list' or new.shop_list_id is null
    or old.status is not distinct from new.status then
    return new;
  end if;
  if new.status = 'paid' then
    update public.shop_list_payment_attempts
    set status = 'paid'
    where payment_transaction_id = new.id;
    update public.shop_lists
    set status = case when status = 'submitted' then 'paid' else status end,
        payment_status = 'paid',
        paid_at = coalesce(paid_at, now()),
        checkout_ref = coalesce(checkout_ref, new.reference)
    where id = new.shop_list_id and owner_id = new.customer_id;
  elsif new.status = 'failed' then
    update public.shop_list_payment_attempts
    set status = 'failed'
    where payment_transaction_id = new.id;
    update public.shop_lists
    set payment_status = 'failed'
    where id = new.shop_list_id and owner_id = new.customer_id
      and status in ('submitted', 'claimed');
  end if;
  return new;
end;
$$;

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

create or replace function public.release_expired_shop_run_claims()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_released integer;
begin
  with expired as (
    select r.id, r.list_id
    from public.shop_runs r
    join public.shop_lists l on l.id = r.list_id
    where r.status = 'claimed'
      and r.claim_expires_at <= now()
      and l.status = 'claimed'
      and l.payment_status <> 'paid'
    for update of r skip locked
  ),
  reset_lists as (
    update public.shop_lists l
    set status = 'submitted'
    from expired e
    where l.id = e.list_id and l.status = 'claimed' and l.payment_status <> 'paid'
    returning l.id
  ),
  reopened_runs as (
    update public.shop_runs r
    set status = 'open',
        driver_id = null,
        claimed_at = null,
        claim_expires_at = null
    from expired e
    join reset_lists l on l.id = e.list_id
    where r.id = e.id and r.status = 'claimed'
    returning r.id
  )
  select count(*) into v_released from reopened_runs;
  return v_released;
end;
$$;

revoke all on function public.release_expired_shop_run_claims() from public, anon, authenticated;
grant execute on function public.release_expired_shop_run_claims() to service_role;
