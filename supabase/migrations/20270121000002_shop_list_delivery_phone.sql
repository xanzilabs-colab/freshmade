alter table public.shop_lists
  add column if not exists delivery_phone_e164 text;

create index if not exists shop_lists_delivery_phone_idx
  on public.shop_lists(delivery_phone_e164)
  where delivery_phone_e164 is not null;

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
  select l.owner_id, l.name,
         coalesce(l.delivery_phone_e164, p.phone_e164)
    into v_owner_id, v_name, v_phone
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
