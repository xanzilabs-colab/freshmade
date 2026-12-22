alter table public.order_items
  add column if not exists fulfillment_status text not null default 'pending'
    check (fulfillment_status in ('pending', 'found', 'not_found')),
  add column if not exists found_qty integer
    check (found_qty is null or found_qty >= 0),
  add column if not exists checked_at timestamptz;

create index if not exists order_items_fulfillment_status_idx
  on public.order_items (order_id, fulfillment_status);

comment on column public.order_items.fulfillment_status is
  'Shop order item checklist state: pending, found, or not_found.';
