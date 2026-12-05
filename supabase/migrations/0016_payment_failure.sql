create or replace function fail_group_payment(p_group uuid, p_provider text, p_reference text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g checkout_groups%rowtype;
  r record;
begin
  select * into g from checkout_groups where id = p_group for update;
  if not found then return 'not_found'; end if;
  if g.payment_status = 'paid' then return 'already_paid'; end if;
  if g.payment_status <> 'unpaid' then return 'already_processed'; end if;

  update checkout_groups
  set payment_status = 'failed', provider = p_provider, provider_reference = p_reference
  where id = p_group;

  for r in
    update orders
    set status = 'expired', cancelled_at = now(), cancel_reason = 'payment failed'
    where group_id = p_group and status = 'pending_payment'
    returning id
  loop
    perform release_order_stock(r.id);
    insert into order_events(order_id, actor_role, from_status, to_status, note)
    values (r.id, 'system', 'pending_payment', 'expired', 'payment failed');
  end loop;

  return 'ok';
end;
$$;

revoke all on function fail_group_payment(uuid, text, text) from public, anon, authenticated;
grant execute on function fail_group_payment(uuid, text, text) to service_role;
