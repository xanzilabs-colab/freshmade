update support_categories
set name = 'Missing items or incorrect order at pickup',
    sort_order = 20
where slug = 'd_items';

insert into support_categories(slug, name, roles, kind, priority, sort_order, is_active)
values ('d_customer', 'Other customer-related problem', '{driver}', 'order', 'normal', 55, true)
on conflict (slug) do update
set name = excluded.name,
    roles = excluded.roles,
    kind = excluded.kind,
    priority = excluded.priority,
    sort_order = excluded.sort_order,
    is_active = true;

create index if not exists tickets_vendor_driver_reports_idx
on tickets(ref_vendor_id, created_at desc)
where kind = 'order' and reporter_role = 'driver' and not opened_by_admin;
