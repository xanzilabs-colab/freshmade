do $$
declare
  v_table text;
begin
  foreach v_table in array array['shop_lists', 'shop_runs', 'shop_list_items'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;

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
  v_payment_status text;
  v_dedupe text;
  v_body text;
  v_url text;
begin
  if new.status <> 'claimed' or old.status <> 'open' or new.driver_id is null then
    return new;
  end if;

  select l.owner_id, l.name, l.payment_status, p.full_name, p.phone_e164
    into v_owner_id, v_list_name, v_payment_status, v_customer_name, v_phone
  from public.shop_lists l
  join public.profiles p on p.id = l.owner_id
  where l.id = new.list_id;
  if not found then raise exception 'shop_list_customer_not_found'; end if;

  v_dedupe := 'shop-list-claimed:' || new.id::text || ':' || new.claimed_at::text;
  v_url := '/shop-lists/' || new.list_id::text;
  if v_payment_status = 'paid' then
    v_body := coalesce(nullif(v_customer_name, ''), 'Hi') || ', a shopper accepted "' || v_list_name
      || '". Your payment is confirmed, so they can start shopping.';
  else
    v_body := coalesce(nullif(v_customer_name, ''), 'Hi') || ', a shopper accepted "' || v_list_name
      || '". Please pay in Fetcha within 15 minutes so shopping can start.';
  end if;

  insert into public.notification_outbox (channel, user_id, event, payload, dedupe_key)
  values (
    'push',
    v_owner_id,
    'shop_list_claimed',
    jsonb_build_object(
      'title', 'Your shopper accepted',
      'body', case when v_payment_status = 'paid'
        then 'Payment is confirmed. Your shopper can start "' || v_list_name || '".'
        else 'Please pay for "' || v_list_name || '" within 15 minutes so shopping can start.'
      end,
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
      jsonb_build_object('text', v_body || ' Open your Shop List: ' || v_url, 'shopListId', new.list_id),
      'wa:' || v_dedupe
    )
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.notify_customer_shop_list_payment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_name text;
  v_phone text;
  v_run_status text;
  v_dedupe text;
  v_title text;
  v_body text;
  v_url text;
begin
  if new.payment_status is not distinct from old.payment_status then return new; end if;
  if new.payment_status not in ('paid', 'failed') then return new; end if;

  select p.full_name, p.phone_e164 into v_name, v_phone
  from public.profiles p where p.id = new.owner_id;
  select r.status into v_run_status from public.shop_runs r where r.list_id = new.id;
  v_url := '/shop-lists/' || new.id::text;
  if new.payment_status = 'paid' then
    v_title := 'Shop List payment confirmed';
    v_body := case when v_run_status = 'claimed'
      then 'Payment is confirmed. Your shopper can start "' || new.name || '".'
      else 'Payment is confirmed for "' || new.name || '". We’ll update you when a shopper accepts.'
    end;
  else
    v_title := 'Shop List payment unsuccessful';
    v_body := 'Payment for "' || new.name || '" did not complete. Open your Shop List to review the status and try again.';
  end if;
  v_dedupe := 'shop-list-payment:' || new.id::text || ':' || new.payment_status || ':' || coalesce(new.paid_at::text, new.updated_at::text);

  insert into public.notification_outbox (channel, user_id, event, payload, dedupe_key)
  values (
    'push', new.owner_id, 'shop_list_payment_' || new.payment_status,
    jsonb_build_object('title', v_title, 'body', v_body, 'url', v_url, 'shopListId', new.id),
    'push:' || v_dedupe
  )
  on conflict (dedupe_key) do nothing;
  if v_phone is not null then
    insert into public.notification_outbox (channel, phone_e164, event, payload, dedupe_key)
    values (
      'whatsapp', v_phone, 'shop_list_payment_' || new.payment_status,
      jsonb_build_object('text', coalesce(nullif(v_name, ''), 'Hi') || ', ' || v_body || ' ' || v_url, 'shopListId', new.id),
      'wa:' || v_dedupe
    )
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists shop_lists_notify_customer_payment on public.shop_lists;
create trigger shop_lists_notify_customer_payment
  after update of payment_status on public.shop_lists
  for each row execute function public.notify_customer_shop_list_payment();

create or replace function public.notify_customer_shop_run_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_owner_id uuid;
  v_name text;
  v_phone text;
  v_title text;
  v_body text;
  v_dedupe text;
  v_url text;
begin
  if new.status is not distinct from old.status or new.status = 'claimed' then return new; end if;
  if new.status not in ('shopping', 'packed', 'out_for_delivery', 'delivered', 'open') then return new; end if;
  select l.owner_id, l.name, p.phone_e164 into v_owner_id, v_name, v_phone
  from public.shop_lists l
  join public.profiles p on p.id = l.owner_id
  where l.id = new.list_id;
  if not found then raise exception 'shop_list_customer_not_found'; end if;
  if new.status = 'open' and old.status = 'claimed' then
    v_title := 'Your Shop List is available again';
    v_body := 'The payment window ended before payment was confirmed. "' || v_name || '" is available for another shopper.';
  elsif new.status = 'shopping' then
    v_title := 'Shopping has started';
    v_body := 'Your shopper has started shopping for "' || v_name || '".';
  elsif new.status = 'packed' then
    v_title := 'Your Shop List is packed';
    v_body := 'Shopping is complete for "' || v_name || '". It is waiting for delivery.';
  elsif new.status = 'out_for_delivery' then
    v_title := 'Your Shop List is on its way';
    v_body := 'Your shopper is on the way with "' || v_name || '".';
  else
    v_title := 'Your Shop List was delivered';
    v_body := '"' || v_name || '" has been delivered.';
  end if;
  v_url := '/shop-lists/' || new.list_id::text;
  v_dedupe := 'shop-list-run:' || new.id::text || ':' || new.status || ':' || coalesce(new.claimed_at::text, new.updated_at::text);

  insert into public.notification_outbox (channel, user_id, event, payload, dedupe_key)
  values (
    'push', v_owner_id, 'shop_list_' || new.status,
    jsonb_build_object('title', v_title, 'body', v_body, 'url', v_url, 'shopListId', new.list_id),
    'push:' || v_dedupe
  )
  on conflict (dedupe_key) do nothing;
  if v_phone is not null then
    insert into public.notification_outbox (channel, phone_e164, event, payload, dedupe_key)
    values (
      'whatsapp', v_phone, 'shop_list_' || new.status,
      jsonb_build_object('text', v_body || ' ' || v_url, 'shopListId', new.list_id),
      'wa:' || v_dedupe
    )
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists shop_runs_notify_customer_status on public.shop_runs;
create trigger shop_runs_notify_customer_status
  after update of status on public.shop_runs
  for each row execute function public.notify_customer_shop_run_status();
