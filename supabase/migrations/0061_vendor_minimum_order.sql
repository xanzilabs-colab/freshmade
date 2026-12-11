alter table vendors
  add column minimum_order_cents integer not null default 4000
  constraint vendors_minimum_order_cents_check check (minimum_order_cents >= 0);
