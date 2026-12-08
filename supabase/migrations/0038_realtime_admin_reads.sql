create policy orders_admin_realtime_read on orders
for select using (auth_role() = 'admin');

create policy tickets_admin_realtime_read on tickets
for select using (auth_role() = 'admin');

create policy ticket_messages_admin_realtime_read on ticket_messages
for select using (auth_role() = 'admin');
