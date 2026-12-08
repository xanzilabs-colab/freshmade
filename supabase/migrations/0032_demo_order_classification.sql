update orders o
set is_demo = v.is_demo
from vendors v
where v.id = o.vendor_id
  and o.is_demo is distinct from v.is_demo;

create or replace function set_order_demo_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select coalesce(is_demo, false) into new.is_demo
  from vendors
  where id = new.vendor_id;

  if not found then
    raise exception 'order_vendor_not_found';
  end if;

  return new;
end $$;

revoke all on function set_order_demo_flag() from public, anon, authenticated;

drop trigger if exists orders_set_demo_flag on orders;
create trigger orders_set_demo_flag
before insert or update of vendor_id on orders
for each row execute function set_order_demo_flag();
