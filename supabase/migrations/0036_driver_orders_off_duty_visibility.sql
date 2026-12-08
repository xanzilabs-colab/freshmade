drop policy if exists driver_order_board_read on orders;

create policy driver_order_board_read on orders
for select using (
  auth_role() = 'driver'
  and driver_id is null
  and status in ('preparing', 'ready')
  and fulfilment = 'delivery'
  and is_demo = my_driver_is_demo()
  and (not is_demo or customer_id = auth.uid())
);
