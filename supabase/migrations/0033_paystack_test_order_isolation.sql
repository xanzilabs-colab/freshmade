create or replace function mark_group_paid(p_group uuid, p_provider text, p_reference text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g checkout_groups%rowtype;
  n_dead int;
begin
  select * into g from checkout_groups where id = p_group for update;
  if not found then return 'not_found'; end if;
  if g.payment_status = 'paid' then return 'already_paid'; end if;

  update checkout_groups
  set payment_status = 'paid', provider = p_provider,
      provider_reference = p_reference, paid_at = now()
  where id = p_group;

  select count(*) into n_dead
  from orders
  where group_id = p_group and status <> 'pending_payment';
  if n_dead > 0 then return 'late'; end if;

  update orders
  set status = 'awaiting_vendor', awaiting_since = now()
  where group_id = p_group and status = 'pending_payment';

  if p_provider <> 'paystack_test' then
    insert into ledger_entries(vendor_id, order_id, type, amount_cents, memo)
    select vendor_id, id, 'sale', vendor_earnings_cents, 'Order #' || number
    from orders
    where group_id = p_group;
  end if;

  insert into order_events(order_id, actor_role, from_status, to_status, note)
  select id, 'system', 'pending_payment', 'awaiting_vendor', 'payment received'
  from orders
  where group_id = p_group;

  return 'ok';
end;
$$;

revoke all on function mark_group_paid(uuid, text, text) from public, anon, authenticated;
grant execute on function mark_group_paid(uuid, text, text) to service_role;

create or replace function public.credit_driver_delivery_earning()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'delivered'
     and old.status is distinct from new.status
     and new.fulfilment = 'delivery'
     and new.driver_id is not null
     and not coalesce(new.is_demo, false)
     and new.delivery_fee_cents > 0
     and exists (
       select 1 from public.checkout_groups
       where id = new.group_id
         and payment_status = 'paid'
         and provider <> 'paystack_test'
     ) then
    insert into public.driver_ledger_entries(
      driver_id, order_id, amount_cents, available_at, memo
    ) values (
      new.driver_id, new.id, new.delivery_fee_cents, now(),
      'Delivery fee · order #' || new.number
    ) on conflict do nothing;
  end if;
  return new;
end;
$$;
