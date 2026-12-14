alter table public.profiles
  add column if not exists fetcha_id text;

create or replace function public.assign_fetcha_id()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if old.fetcha_id is not null then
      new.fetcha_id := old.fetcha_id;
    end if;
  end if;
  if new.fetcha_id is null or btrim(new.fetcha_id) = '' then
    new.fetcha_id := 'FT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_assign_fetcha_id on public.profiles;
create trigger profiles_assign_fetcha_id
  before insert or update of fetcha_id on public.profiles
  for each row execute function public.assign_fetcha_id();

update public.profiles
set fetcha_id = 'FT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
where fetcha_id is null;

alter table public.profiles alter column fetcha_id set not null;
create unique index if not exists profiles_fetcha_id_idx on public.profiles(fetcha_id);

alter table public.checkout_groups
  drop constraint if exists checkout_groups_payment_option_check;
alter table public.checkout_groups
  add constraint checkout_groups_payment_option_check check (payment_option in (
    'apple_pay','google_pay','card','saved_card','pay_online',
    'cash_delivery','card_delivery','cash_collection','card_collection','wallet'
  ));

alter table public.orders
  drop constraint if exists orders_payment_option_check;
alter table public.orders
  add constraint orders_payment_option_check check (payment_option in (
    'apple_pay','google_pay','card','saved_card','pay_online',
    'cash_delivery','card_delivery','cash_collection','card_collection','wallet'
  ));

create table public.customer_wallets (
  customer_id uuid primary key references public.profiles(id) on delete cascade,
  wallet_id text not null unique default ('FW-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  balance_cents integer not null default 0 check (balance_cents >= 0),
  demo_balance_cents integer not null default 0 check (demo_balance_cents >= 0 and demo_balance_cents <= balance_cents),
  pin_hash text,
  pin_failed_attempts smallint not null default 0 check (pin_failed_attempts between 0 and 5),
  pin_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger customer_wallets_updated
  before update on public.customer_wallets
  for each row execute function public.set_updated_at();

create table public.customer_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  wallet_id text not null references public.customer_wallets(wallet_id),
  type text not null check (type in ('deposit', 'spending', 'transfer_sent', 'transfer_received', 'refund', 'credit')),
  status text not null default 'completed' check (status in ('pending', 'completed', 'failed', 'refunded')),
  amount_cents integer not null check (amount_cents > 0),
  demo_amount_cents integer not null default 0 check (demo_amount_cents between 0 and amount_cents),
  balance_after_cents integer check (balance_after_cents is null or balance_after_cents >= 0),
  reference text unique,
  idempotency_key uuid unique,
  provider text not null check (provider in ('paystack', 'mock', 'wallet', 'system')),
  provider_reference text,
  related_wallet_id text references public.customer_wallets(wallet_id),
  transfer_id uuid,
  is_demo boolean not null default false,
  description text not null,
  created_at timestamptz not null default now()
);

create index customer_wallet_transactions_history_idx
  on public.customer_wallet_transactions(customer_id, created_at desc);
create index customer_wallet_transactions_transfer_idx
  on public.customer_wallet_transactions(transfer_id)
  where transfer_id is not null;

create or replace function public.ensure_customer_wallet()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.role = 'customer' then
    insert into public.customer_wallets(customer_id)
    values (new.id)
    on conflict (customer_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_ensure_customer_wallet on public.profiles;
create trigger profiles_ensure_customer_wallet
  after insert or update of role on public.profiles
  for each row execute function public.ensure_customer_wallet();

insert into public.customer_wallets(customer_id)
select id from public.profiles where role = 'customer'
on conflict (customer_id) do nothing;

alter table public.customer_wallets enable row level security;
alter table public.customer_wallet_transactions enable row level security;
revoke all on public.customer_wallets, public.customer_wallet_transactions from public, anon, authenticated;
grant select (customer_id, wallet_id, balance_cents, created_at, updated_at)
  on public.customer_wallets to authenticated;
grant select on public.customer_wallet_transactions to authenticated;

create policy customer_wallets_owner_read
  on public.customer_wallets for select to authenticated
  using (customer_id = auth.uid());
create policy customer_wallet_transactions_owner_read
  on public.customer_wallet_transactions for select to authenticated
  using (customer_id = auth.uid());

create or replace function public.create_customer_wallet_deposit(
  p_customer uuid,
  p_amount_cents integer,
  p_reference text,
  p_provider text,
  p_is_demo boolean
)
returns public.customer_wallet_transactions
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_wallet public.customer_wallets;
  v_transaction public.customer_wallet_transactions;
  v_profile public.profiles;
begin
  if p_amount_cents not between 1000 and 5000000 then
    raise exception 'invalid_wallet_deposit_amount';
  end if;
  if p_provider not in ('paystack', 'mock') then
    raise exception 'invalid_wallet_payment_provider';
  end if;
  select * into v_profile from public.profiles
  where id = p_customer and role = 'customer' and not is_guest;
  if not found then raise exception 'saved_customer_account_required'; end if;
  select * into v_wallet from public.customer_wallets
  where customer_id = p_customer for update;
  if not found then raise exception 'wallet_not_found'; end if;

  insert into public.customer_wallet_transactions(
    customer_id, wallet_id, type, status, amount_cents, reference, provider, is_demo, description
  ) values (
    p_customer, v_wallet.wallet_id, 'deposit', 'pending', p_amount_cents,
    p_reference, p_provider, p_is_demo, 'Wallet deposit'
  ) returning * into v_transaction;
  return v_transaction;
end;
$$;

create or replace function public.settle_customer_wallet_deposit(
  p_reference text,
  p_provider_reference text,
  p_paid boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_transaction public.customer_wallet_transactions;
  v_wallet public.customer_wallets;
begin
  select * into v_transaction from public.customer_wallet_transactions
  where reference = p_reference and type = 'deposit' for update;
  if not found then raise exception 'wallet_deposit_not_found'; end if;

  select * into v_wallet from public.customer_wallets
  where customer_id = v_transaction.customer_id for update;
  if not found then raise exception 'wallet_not_found'; end if;

  if v_transaction.status = 'completed' then
    return jsonb_build_object('status', 'completed', 'balanceCents', v_wallet.balance_cents);
  end if;
  if v_transaction.status <> 'pending' then
    return jsonb_build_object('status', v_transaction.status, 'balanceCents', v_wallet.balance_cents);
  end if;

  if p_paid is distinct from true then
    update public.customer_wallet_transactions
    set status = 'failed', provider_reference = p_provider_reference
    where id = v_transaction.id;
    return jsonb_build_object('status', 'failed', 'balanceCents', v_wallet.balance_cents);
  end if;

  update public.customer_wallets
  set balance_cents = balance_cents + v_transaction.amount_cents,
      demo_balance_cents = demo_balance_cents
        + case when v_transaction.is_demo then v_transaction.amount_cents else 0 end
  where customer_id = v_wallet.customer_id
  returning * into v_wallet;

  update public.customer_wallet_transactions
  set status = 'completed',
      demo_amount_cents = case when is_demo then amount_cents else 0 end,
      balance_after_cents = v_wallet.balance_cents,
      provider_reference = p_provider_reference
  where id = v_transaction.id;

  return jsonb_build_object('status', 'completed', 'balanceCents', v_wallet.balance_cents);
end;
$$;

create or replace function public.set_customer_wallet_pin(
  p_customer uuid,
  p_pin text,
  p_current_pin text default null
)
returns text
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_wallet public.customer_wallets;
begin
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then raise exception 'invalid_wallet_pin'; end if;
  select * into v_wallet from public.customer_wallets
  where customer_id = p_customer for update;
  if not found then raise exception 'wallet_not_found'; end if;
  if v_wallet.pin_locked_until is not null and v_wallet.pin_locked_until > now() then
    return 'pin_locked';
  end if;

  if v_wallet.pin_hash is not null then
    if p_current_pin is null or p_current_pin !~ '^[0-9]{6}$'
      or crypt(p_current_pin, v_wallet.pin_hash) <> v_wallet.pin_hash then
      update public.customer_wallets
      set pin_failed_attempts = least(pin_failed_attempts + 1, 5),
          pin_locked_until = case when pin_failed_attempts + 1 >= 5 then now() + interval '15 minutes' else pin_locked_until end
      where customer_id = p_customer;
      return 'invalid_current_pin';
    end if;
  elsif p_current_pin is not null then
    return 'pin_not_set';
  end if;

  update public.customer_wallets
  set pin_hash = crypt(p_pin, gen_salt('bf', 12)),
      pin_failed_attempts = 0,
      pin_locked_until = null
  where customer_id = p_customer;
  return 'saved';
end;
$$;

create or replace function public.transfer_customer_wallet(
  p_sender uuid,
  p_recipient_wallet_id text,
  p_amount_cents integer,
  p_pin text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_sender public.customer_wallets;
  v_recipient public.customer_wallets;
  v_prior public.customer_wallet_transactions;
  v_transfer_id uuid := gen_random_uuid();
  v_demo_spend integer;
  v_recipient_profile public.profiles;
begin
  select * into v_prior from public.customer_wallet_transactions
  where idempotency_key = p_idempotency_key and customer_id = p_sender and type = 'transfer_sent';
  if found then
    select p.* into v_recipient_profile
    from public.profiles p
    join public.customer_wallets w on w.customer_id = p.id
    where w.wallet_id = v_prior.related_wallet_id;
    return jsonb_build_object(
      'status', 'completed', 'transferId', v_prior.transfer_id,
      'balanceCents', v_prior.balance_after_cents, 'recipientWalletId', v_prior.related_wallet_id,
      'recipientName', v_recipient_profile.full_name, 'recipientPhone', v_recipient_profile.phone_e164,
      'amountCents', v_prior.amount_cents, 'idempotent', true
    );
  end if;

  if p_amount_cents not between 100 and 500000 then
    return jsonb_build_object('status', 'invalid_amount');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then return jsonb_build_object('status', 'invalid_pin'); end if;

  select * into v_sender from public.customer_wallets
  where customer_id = p_sender;
  if not found then raise exception 'wallet_not_found'; end if;
  if v_sender.pin_locked_until is not null and v_sender.pin_locked_until > now() then
    return jsonb_build_object('status', 'pin_locked');
  end if;
  if v_sender.pin_hash is null then return jsonb_build_object('status', 'pin_not_set'); end if;

  select * into v_recipient from public.customer_wallets
  where wallet_id = upper(btrim(p_recipient_wallet_id));
  if not found then return jsonb_build_object('status', 'wallet_not_found'); end if;
  if v_recipient.customer_id = p_sender then return jsonb_build_object('status', 'cannot_transfer_to_self'); end if;

  perform 1 from public.customer_wallets
  where customer_id in (p_sender, v_recipient.customer_id)
  order by customer_id
  for update;

  select * into v_sender from public.customer_wallets where customer_id = p_sender;
  select * into v_recipient from public.customer_wallets where customer_id = v_recipient.customer_id;

  if v_sender.pin_locked_until is not null and v_sender.pin_locked_until > now() then
    return jsonb_build_object('status', 'pin_locked');
  end if;
  if crypt(p_pin, v_sender.pin_hash) <> v_sender.pin_hash then
    update public.customer_wallets
    set pin_failed_attempts = least(pin_failed_attempts + 1, 5),
        pin_locked_until = case when pin_failed_attempts + 1 >= 5 then now() + interval '15 minutes' else pin_locked_until end
    where customer_id = p_sender
    returning * into v_sender;
    return jsonb_build_object(
      'status', case when v_sender.pin_locked_until > now() then 'pin_locked' else 'invalid_pin' end
    );
  end if;

  select * into v_recipient_profile from public.profiles
  where id = v_recipient.customer_id and role = 'customer'
    and phone_verified and phone_e164 is not null;
  if not found then return jsonb_build_object('status', 'recipient_phone_unverified'); end if;
  if v_sender.balance_cents < p_amount_cents then
    return jsonb_build_object('status', 'insufficient_balance', 'balanceCents', v_sender.balance_cents);
  end if;

  v_demo_spend := least(v_sender.demo_balance_cents, p_amount_cents);
  update public.customer_wallets
  set balance_cents = balance_cents - p_amount_cents,
      demo_balance_cents = demo_balance_cents - v_demo_spend,
      pin_failed_attempts = 0,
      pin_locked_until = null
  where customer_id = p_sender returning * into v_sender;
  update public.customer_wallets
  set balance_cents = balance_cents + p_amount_cents,
      demo_balance_cents = demo_balance_cents + v_demo_spend
  where customer_id = v_recipient.customer_id returning * into v_recipient;

  insert into public.customer_wallet_transactions(
    customer_id, wallet_id, type, status, amount_cents, demo_amount_cents, balance_after_cents,
    idempotency_key, provider, related_wallet_id, transfer_id, is_demo, description
  ) values (
    p_sender, v_sender.wallet_id, 'transfer_sent', 'completed', p_amount_cents, v_demo_spend,
    v_sender.balance_cents, p_idempotency_key, 'wallet', v_recipient.wallet_id,
    v_transfer_id, v_demo_spend > 0, 'Wallet transfer sent'
  );
  insert into public.customer_wallet_transactions(
    customer_id, wallet_id, type, status, amount_cents, demo_amount_cents, balance_after_cents,
    provider, related_wallet_id, transfer_id, is_demo, description
  ) values (
    v_recipient.customer_id, v_recipient.wallet_id, 'transfer_received', 'completed',
    p_amount_cents, v_demo_spend, v_recipient.balance_cents, 'wallet', v_sender.wallet_id,
    v_transfer_id, v_demo_spend > 0, 'Wallet transfer received'
  );

  return jsonb_build_object(
    'status', 'completed', 'transferId', v_transfer_id, 'balanceCents', v_sender.balance_cents,
    'recipientWalletId', v_recipient.wallet_id, 'recipientName', v_recipient_profile.full_name,
    'recipientPhone', v_recipient_profile.phone_e164, 'amountCents', p_amount_cents
  );
end;
$$;

create or replace function public.pay_checkout_with_wallet(p_customer uuid, p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_group public.checkout_groups;
  v_wallet public.customer_wallets;
  v_existing public.customer_wallet_transactions;
  v_result text;
  v_demo_spend integer;
begin
  select * into v_group from public.checkout_groups
  where id = p_group and customer_id = p_customer for update;
  if not found then raise exception 'checkout_not_found'; end if;

  select * into v_existing from public.customer_wallet_transactions
  where reference = 'checkout:' || p_group::text and type = 'spending';
  if found then
    select * into v_wallet from public.customer_wallets where customer_id = p_customer;
    return jsonb_build_object('status', 'already_paid', 'balanceCents', v_wallet.balance_cents);
  end if;
  if v_group.payment_status <> 'unpaid' then raise exception 'checkout_not_payable'; end if;

  select * into v_wallet from public.customer_wallets
  where customer_id = p_customer for update;
  if not found then raise exception 'wallet_not_found'; end if;
  if v_wallet.balance_cents < v_group.total_cents then
    return jsonb_build_object('status', 'insufficient_balance', 'balanceCents', v_wallet.balance_cents);
  end if;

  v_demo_spend := least(v_wallet.demo_balance_cents, v_group.total_cents);
  update public.customer_wallets
  set balance_cents = balance_cents - v_group.total_cents,
      demo_balance_cents = demo_balance_cents - v_demo_spend
  where customer_id = p_customer returning * into v_wallet;

  update public.checkout_groups set payment_option = 'wallet' where id = p_group;
  update public.orders
  set payment_option = 'wallet',
      is_demo = is_demo or v_demo_spend > 0
  where group_id = p_group;
  v_result := public.mark_group_paid(
    p_group,
    case when v_demo_spend > 0 then 'paystack_test' else 'wallet' end,
    'wallet:' || p_group::text
  );
  if v_result <> 'ok' then raise exception 'wallet_checkout_%', v_result; end if;
  update public.checkout_groups set provider = 'wallet' where id = p_group;

  insert into public.customer_wallet_transactions(
    customer_id, wallet_id, type, status, amount_cents, demo_amount_cents, balance_after_cents,
    reference, provider, is_demo, description
  ) values (
    p_customer, v_wallet.wallet_id, 'spending', 'completed', v_group.total_cents,
    v_demo_spend, v_wallet.balance_cents, 'checkout:' || p_group::text, 'wallet',
    v_demo_spend > 0, 'Order payment'
  );

  return jsonb_build_object('status', 'paid', 'balanceCents', v_wallet.balance_cents);
end;
$$;

create or replace function public.refund_customer_wallet_order(
  p_order uuid,
  p_amount_cents integer,
  p_reason text,
  p_admin uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_order public.orders;
  v_group public.checkout_groups;
  v_wallet public.customer_wallets;
  v_spending public.customer_wallet_transactions;
  v_refund public.refunds;
  v_already_refunded integer;
  v_demo_refunded integer;
  v_demo_to_refund integer;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.payment_status <> 'paid' then
    raise exception 'wallet_refund_order_not_payable';
  end if;
  select * into v_group from public.checkout_groups
  where id = v_order.group_id and customer_id = v_order.customer_id for update;
  if not found or v_group.provider <> 'wallet' then
    raise exception 'order_not_paid_from_wallet';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_order.total_cents then
    raise exception 'invalid_wallet_refund_amount';
  end if;

  select coalesce(sum(amount_cents), 0)::integer into v_already_refunded
  from public.refunds where order_id = v_order.id and status <> 'failed';
  if v_already_refunded + p_amount_cents > v_order.total_cents then
    raise exception 'wallet_refund_exceeds_order_total';
  end if;

  select * into v_wallet from public.customer_wallets
  where customer_id = v_order.customer_id for update;
  if not found then raise exception 'wallet_not_found'; end if;
  select * into v_spending from public.customer_wallet_transactions
  where reference = 'checkout:' || v_order.group_id::text and type = 'spending';
  select coalesce(sum(t.demo_amount_cents), 0)::integer into v_demo_refunded
  from public.customer_wallet_transactions t
  join public.refunds r on t.reference = 'refund:' || r.id::text
  where r.order_id = v_order.id and t.type = 'refund';
  v_demo_to_refund := least(p_amount_cents, greatest(coalesce(v_spending.demo_amount_cents, 0) - v_demo_refunded, 0));

  insert into public.refunds(
    order_id, group_id, amount_cents, reason, status, method, initiated_by
  ) values (
    v_order.id, v_order.group_id, p_amount_cents, p_reason, 'done', 'wallet', p_admin
  ) returning * into v_refund;

  update public.customer_wallets
  set balance_cents = balance_cents + p_amount_cents,
      demo_balance_cents = demo_balance_cents + v_demo_to_refund
  where customer_id = v_order.customer_id returning * into v_wallet;

  insert into public.customer_wallet_transactions(
    customer_id, wallet_id, type, status, amount_cents, demo_amount_cents, balance_after_cents,
    reference, provider, is_demo, description
  ) values (
    v_order.customer_id, v_wallet.wallet_id, 'refund', 'completed', p_amount_cents,
    v_demo_to_refund, v_wallet.balance_cents, 'refund:' || v_refund.id::text, 'wallet',
    v_demo_to_refund > 0, 'Refund for order #' || v_order.number
  );

  return jsonb_build_object('refundId', v_refund.id, 'balanceCents', v_wallet.balance_cents);
end;
$$;

revoke all on function public.assign_fetcha_id() from public, anon, authenticated;
revoke all on function public.ensure_customer_wallet() from public, anon, authenticated;
revoke all on function public.create_customer_wallet_deposit(uuid, integer, text, text, boolean) from public, anon, authenticated;
revoke all on function public.settle_customer_wallet_deposit(text, text, boolean) from public, anon, authenticated;
revoke all on function public.set_customer_wallet_pin(uuid, text, text) from public, anon, authenticated;
revoke all on function public.transfer_customer_wallet(uuid, text, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.pay_checkout_with_wallet(uuid, uuid) from public, anon, authenticated;
revoke all on function public.refund_customer_wallet_order(uuid, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.create_customer_wallet_deposit(uuid, integer, text, text, boolean) to service_role;
grant execute on function public.settle_customer_wallet_deposit(text, text, boolean) to service_role;
grant execute on function public.set_customer_wallet_pin(uuid, text, text) to service_role;
grant execute on function public.transfer_customer_wallet(uuid, text, integer, text, uuid) to service_role;
grant execute on function public.pay_checkout_with_wallet(uuid, uuid) to service_role;
grant execute on function public.refund_customer_wallet_order(uuid, integer, text, uuid) to service_role;
