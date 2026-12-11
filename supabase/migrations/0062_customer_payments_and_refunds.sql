alter table public.checkout_groups
  add column if not exists payment_option text;

update public.checkout_groups
set payment_option = case
  when payment_method = 'cash' and fulfilment = 'delivery' then 'cash_delivery'
  when payment_method = 'cash' then 'cash_collection'
  when payment_method = 'eft' then 'pay_online'
  else 'card'
end
where payment_option is null;

alter table public.checkout_groups
  alter column payment_option set not null,
  add constraint checkout_groups_payment_option_check check (payment_option in (
    'apple_pay','google_pay','card','saved_card','pay_online',
    'cash_delivery','card_delivery','cash_collection','card_collection'
  ));

alter table public.orders
  add column if not exists payment_method text,
  add column if not exists payment_option text,
  add column if not exists payment_status text not null default 'unpaid',
  add column if not exists amount_received int not null default 0,
  add column if not exists change_given int not null default 0,
  add column if not exists confirmed_by uuid references public.profiles(id),
  add column if not exists confirmed_at timestamptz,
  add column if not exists confirmed_method text,
  add column if not exists payment_note text,
  add constraint orders_payment_status_check check (payment_status in (
    'pending_collection','paid','unpaid','partially_paid'
  )),
  add constraint orders_amount_received_check check (amount_received >= 0 and change_given >= 0);

update public.orders o
set payment_method = g.payment_method::text,
    payment_option = g.payment_option,
    payment_status = case
      when g.payment_method = 'cash' then 'pending_collection'
      when g.payment_status = 'paid' then 'paid'
      else 'unpaid'
    end
from public.checkout_groups g
where o.group_id = g.id;

alter table public.orders
  alter column payment_method set not null,
  alter column payment_option set not null,
  add constraint orders_payment_method_check check (payment_method in ('card','eft','cash')),
  add constraint orders_payment_option_check check (payment_option in (
    'apple_pay','google_pay','card','saved_card','pay_online',
    'cash_delivery','card_delivery','cash_collection','card_collection'
  ));

create or replace function public.set_checkout_payment_option()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.payment_option is null then
    new.payment_option := case
      when new.payment_method = 'cash' and new.fulfilment = 'delivery' then 'cash_delivery'
      when new.payment_method = 'cash' then 'cash_collection'
      when new.payment_method = 'eft' then 'pay_online'
      else 'card'
    end;
  end if;
  return new;
end;
$$;
create trigger checkout_groups_payment_option_before_insert
  before insert on public.checkout_groups
  for each row execute function public.set_checkout_payment_option();

create or replace function public.set_order_payment_fields()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_group public.checkout_groups%rowtype;
begin
  select * into v_group from public.checkout_groups where id = new.group_id;
  if found then
    new.payment_method := v_group.payment_method::text;
    new.payment_option := v_group.payment_option;
    new.payment_status := case
      when v_group.payment_option in ('cash_delivery','card_delivery','cash_collection','card_collection')
        then 'pending_collection'
      when v_group.payment_status = 'paid' then 'paid'
      else 'unpaid'
    end;
  end if;
  return new;
end;
$$;
create trigger orders_payment_fields_before_insert
  before insert on public.orders
  for each row execute function public.set_order_payment_fields();

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null default 'paystack' check (provider = 'paystack'),
  provider_mode text not null check (provider_mode in ('test','live')),
  authorization_code_enc text not null,
  customer_code text not null,
  brand text,
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  exp_month text,
  exp_year text,
  bank text,
  signature text not null,
  nickname text not null default 'My card' check (char_length(nickname) between 1 and 40),
  reusable boolean not null default true check (reusable),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (customer_id, signature)
);
create unique index payment_methods_one_default_per_customer
  on public.payment_methods(customer_id) where is_default;
create index payment_methods_customer_created_idx
  on public.payment_methods(customer_id, created_at desc);
alter table public.payment_methods enable row level security;
revoke all on public.payment_methods from public, anon, authenticated;
create policy payment_methods_customer_read on public.payment_methods
  for select using (customer_id = auth.uid());

create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.checkout_groups(id) on delete set null,
  payment_method_id uuid references public.payment_methods(id) on delete set null,
  payment_type text not null check (payment_type in ('order','verification')),
  status text not null default 'initialized'
    check (status in ('initialized','pending','paid','processing_refund','refunded','failed')),
  amount_cents int not null check (amount_cents > 0),
  currency text not null default 'ZAR' check (currency = 'ZAR'),
  provider text not null default 'paystack' check (provider = 'paystack'),
  provider_reference text,
  channel text,
  save_card boolean not null default false,
  card_nickname text,
  refund_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((payment_type = 'order' and group_id is not null) or (payment_type = 'verification' and group_id is null))
);
create index payment_transactions_customer_idx
  on public.payment_transactions(customer_id, created_at desc);
create index payment_transactions_group_idx on public.payment_transactions(group_id);
create trigger payment_transactions_updated
  before update on public.payment_transactions
  for each row execute function public.set_updated_at();
alter table public.payment_transactions enable row level security;
revoke all on public.payment_transactions from public, anon, authenticated;
create policy payment_transactions_customer_read on public.payment_transactions
  for select using (customer_id = auth.uid());

create table public.customer_bank_details (
  customer_id uuid primary key references public.profiles(id) on delete cascade,
  bank_name text not null,
  bank_code text not null,
  account_holder text not null,
  account_number_enc text not null,
  updated_at timestamptz not null default now()
);
alter table public.customer_bank_details enable row level security;
revoke all on public.customer_bank_details from public, anon, authenticated;
grant select, insert, update, delete on public.customer_bank_details to service_role;

alter table public.refunds
  add column if not exists payment_transaction_id uuid references public.payment_transactions(id) on delete set null,
  add column if not exists initiated_by uuid references public.profiles(id),
  add column if not exists transfer_code text,
  add column if not exists method text not null default 'paystack',
  add column if not exists updated_at timestamptz not null default now();
alter table public.refunds drop constraint if exists refunds_status_check;
alter table public.refunds
  add constraint refunds_status_check check (status in ('pending','processing','processed','done','failed'));
create index refunds_status_created_idx on public.refunds(status, created_at desc);
create index refunds_payment_transaction_idx
  on public.refunds(payment_transaction_id) where payment_transaction_id is not null and status <> 'failed';
alter table public.refunds enable row level security;
create policy refunds_admin_read on public.refunds
  for select using (public.auth_role() = 'admin');

create table public.payment_confirmations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  idempotency_key uuid not null unique,
  confirmed_by uuid not null references public.profiles(id),
  confirmer_role text not null check (confirmer_role in ('vendor','driver','admin')),
  outcome text not null check (outcome in ('paid','partially_paid','not_collected')),
  method text check (method in ('cash','card')),
  amount_received int not null default 0 check (amount_received >= 0),
  change_given int not null default 0 check (change_given >= 0),
  note text,
  receipt_reference text,
  created_at timestamptz not null default now()
);
create index payment_confirmations_order_idx on public.payment_confirmations(order_id, created_at desc);
alter table public.payment_confirmations enable row level security;
revoke all on public.payment_confirmations from public, anon, authenticated;
grant select, insert on public.payment_confirmations to service_role;
create policy payment_confirmations_party_read on public.payment_confirmations
  for select using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (o.customer_id = auth.uid() or o.driver_id = auth.uid()
          or o.vendor_id = public.my_vendor_id() or public.auth_role() = 'admin')
    )
  );

create table public.customer_notifications (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  refund_id uuid references public.refunds(id) on delete set null,
  subject text not null check (char_length(subject) between 1 and 120),
  body text not null check (char_length(body) between 1 and 4000),
  reply_allowed boolean not null default false,
  closed_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_notifications_inbox_idx
  on public.customer_notifications(customer_id, created_at desc);
create trigger customer_notifications_updated
  before update on public.customer_notifications
  for each row execute function public.set_updated_at();
alter table public.customer_notifications enable row level security;
revoke all on public.customer_notifications from public, anon, authenticated;
grant select on public.customer_notifications to authenticated;
create policy customer_notifications_owner_read on public.customer_notifications
  for select using (customer_id = auth.uid() or public.auth_role() = 'admin');

create table public.notification_messages (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.customer_notifications(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  author_role text not null check (author_role in ('admin','customer','system')),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index notification_messages_thread_idx
  on public.notification_messages(notification_id, created_at);
alter table public.notification_messages enable row level security;
revoke all on public.notification_messages from public, anon, authenticated;
grant select on public.notification_messages to authenticated;
create policy notification_messages_party_read on public.notification_messages
  for select using (
    exists (
      select 1 from public.customer_notifications n
      where n.id = notification_id
        and (n.customer_id = auth.uid() or public.auth_role() = 'admin')
    )
  );

create table public.notification_attachments (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.customer_notifications(id) on delete cascade,
  message_id uuid not null references public.notification_messages(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes int not null check (size_bytes between 1 and 5242880),
  created_at timestamptz not null default now()
);
create index notification_attachments_message_idx on public.notification_attachments(message_id);
alter table public.notification_attachments enable row level security;
revoke all on public.notification_attachments from public, anon, authenticated;
grant select on public.notification_attachments to authenticated;
create policy notification_attachments_party_read on public.notification_attachments
  for select using (
    exists (
      select 1 from public.customer_notifications n
      where n.id = notification_id
        and (n.customer_id = auth.uid() or public.auth_role() = 'admin')
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'notification-files','notification-files',false,5242880,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do nothing;

update public.payment_events
set payload = payload #- '{data,authorization,authorization_code}'
where payload #> '{data,authorization}' is not null;

create or replace function public.confirm_collection_payment(
  p_order uuid,
  p_actor uuid,
  p_actor_role text,
  p_idempotency_key uuid,
  p_outcome text,
  p_method text,
  p_amount_received int,
  p_change_given int,
  p_note text,
  p_receipt_reference text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
  v_net int;
  v_total int;
  v_status text;
  v_other_due int;
begin
  if p_idempotency_key is null then raise exception 'idempotency_key_required'; end if;
  if exists (select 1 from public.payment_confirmations where idempotency_key = p_idempotency_key) then
    return 'already_processed';
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'order_not_found'; end if;
  if o.payment_option not in ('cash_delivery','card_delivery','cash_collection','card_collection') then
    raise exception 'not_manual_payment';
  end if;
  if p_actor_role = 'vendor' and not exists (
    select 1 from public.vendors where id = o.vendor_id and owner_id = p_actor
  ) then raise exception 'not_order_vendor'; end if;
  if p_actor_role = 'driver' and (o.driver_id is distinct from p_actor or o.fulfilment <> 'delivery') then
    raise exception 'not_order_driver';
  end if;
  if p_actor_role not in ('vendor','driver','admin') then raise exception 'invalid_actor_role'; end if;
  if p_actor_role = 'admin' and not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'not_admin';
  end if;
  if o.payment_status = 'paid' then return 'already_paid'; end if;

  if p_outcome = 'not_collected' then
    if coalesce(length(trim(p_note)), 0) < 3 then raise exception 'reason_required'; end if;
    v_status := 'unpaid';
    v_net := 0;
  else
    if p_outcome <> 'paid' or p_method not in ('cash','card') then raise exception 'invalid_confirmation'; end if;
    if coalesce(p_amount_received, 0) <= 0 or coalesce(p_change_given, 0) < 0
      or p_change_given > p_amount_received then raise exception 'invalid_amount'; end if;
    if p_method = 'card' and p_change_given <> 0 then raise exception 'card_change_not_allowed'; end if;
    v_net := p_amount_received - p_change_given;
    v_total := o.amount_received + v_net;
    v_status := case when v_total >= o.total_cents then 'paid' else 'partially_paid' end;
    if v_status = 'partially_paid' and coalesce(length(trim(p_note)), 0) < 3 then
      raise exception 'partial_payment_reason_required';
    end if;

    if p_outcome = 'not_collected' or v_status = 'partially_paid' then
      insert into public.customer_notifications(
        customer_id,order_id,subject,body,reply_allowed
      )
      select
        o.customer_id,o.id,
        case when p_outcome = 'not_collected' then 'Payment not collected' else 'Partially paid order' end,
        case when p_outcome = 'not_collected'
          then 'Your order could not be completed because payment was not collected. An admin will contact you.'
          else 'Your order was received with a partial payment. An admin will contact you to resolve the balance.'
        end,
        true;
    end if;
  end if;

  insert into public.payment_confirmations(
    order_id,idempotency_key,confirmed_by,confirmer_role,outcome,method,
    amount_received,change_given,note,receipt_reference
  ) values (
    p_order,p_idempotency_key,p_actor,p_actor_role,v_status,
    case when p_outcome = 'not_collected' then null else p_method end,
    coalesce(p_amount_received,0),coalesce(p_change_given,0),nullif(trim(p_note),''),nullif(trim(p_receipt_reference),'')
  );

  update public.orders
  set payment_status = v_status,
      payment_method = case when p_outcome = 'not_collected' then payment_method else p_method end,
      amount_received = amount_received + v_net,
      change_given = change_given + coalesce(p_change_given,0),
      confirmed_by = p_actor,
      confirmed_at = now(),
      confirmed_method = case when p_outcome = 'not_collected' then confirmed_method else p_method end,
      payment_note = nullif(trim(p_note),'')
  where id = p_order;

  select count(*) into v_other_due from public.orders
  where group_id = o.group_id and payment_status <> 'paid';
  if v_other_due = 0 then
    update public.checkout_groups
    set payment_status = 'paid', paid_at = coalesce(paid_at, now())
    where id = o.group_id;
    insert into public.ledger_entries(vendor_id,order_id,type,amount_cents,memo)
    select vendor_id,id,'sale',vendor_earnings_cents,'Order #' || number
    from public.orders where group_id = o.group_id and not is_demo
    on conflict do nothing;
  end if;

  return v_status;
end;
$$;
revoke all on function public.confirm_collection_payment(uuid,uuid,text,uuid,text,text,int,int,text,text)
  from public, anon, authenticated;
grant execute on function public.confirm_collection_payment(uuid,uuid,text,uuid,text,text,int,int,text,text)
  to service_role;

create or replace function public.mark_group_paid(p_group uuid, p_provider text, p_reference text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  g public.checkout_groups%rowtype;
  n_dead int;
begin
  select * into g from public.checkout_groups where id = p_group for update;
  if not found then return 'not_found'; end if;
  if g.payment_status = 'paid' then return 'already_paid'; end if;

  update public.checkout_groups
  set payment_status = 'paid', provider = p_provider,
      provider_reference = p_reference, paid_at = now()
  where id = p_group;

  select count(*) into n_dead
  from public.orders
  where group_id = p_group and status <> 'pending_payment';
  if n_dead > 0 then return 'late'; end if;

  update public.orders
  set status = 'awaiting_vendor', payment_status = 'paid',
      awaiting_since = now()
  where group_id = p_group and status = 'pending_payment';

  if p_provider <> 'paystack_test' then
    insert into public.ledger_entries(vendor_id, order_id, type, amount_cents, memo)
    select vendor_id, id, 'sale', vendor_earnings_cents, 'Order #' || number
    from public.orders where group_id = p_group
    on conflict do nothing;
  end if;

  insert into public.order_events(order_id, actor_role, from_status, to_status, note)
  select id, 'system', 'pending_payment', 'awaiting_vendor', 'payment received'
  from public.orders where group_id = p_group;
  return 'ok';
end;
$$;
revoke all on function public.mark_group_paid(uuid,text,text) from public, anon, authenticated;
grant execute on function public.mark_group_paid(uuid,text,text) to service_role;
