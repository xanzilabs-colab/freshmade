insert into public.platform_settings(key, value)
values ('service_fee_cents', to_jsonb(300))
on conflict (key) do update
set value = excluded.value, updated_at = now();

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
         and payment_status in ('paid', 'partially_refunded')
         and provider is distinct from 'paystack_test'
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

insert into public.driver_ledger_entries(
  driver_id, order_id, amount_cents, available_at, memo
)
select
  o.driver_id,
  o.id,
  o.delivery_fee_cents,
  coalesce(o.delivered_at, o.updated_at, now()),
  'Delivery fee · order #' || o.number
from public.orders o
join public.checkout_groups g on g.id = o.group_id
where o.status = 'delivered'
  and o.fulfilment = 'delivery'
  and o.driver_id is not null
  and not coalesce(o.is_demo, false)
  and o.delivery_fee_cents > 0
  and g.payment_status in ('paid', 'partially_refunded')
  and g.provider is distinct from 'paystack_test'
on conflict do nothing;
