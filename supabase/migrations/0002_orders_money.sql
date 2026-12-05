create table checkout_groups (
  id                 uuid primary key default gen_random_uuid(),
  customer_id        uuid not null references profiles(id),
  public_code        text unique not null,                  -- e.g. FM-7K2Q9A, used to link WhatsApp
  fulfilment         fulfilment_type not null,
  payment_method     payment_method not null,
  contact_name       text not null,
  contact_phone_e164 text not null,
  delivery_location  geography(point,4326),
  delivery_landmark  text,
  delivery_note      text,
  subtotal_cents     int not null default 0,
  discount_cents     int not null default 0,
  delivery_fee_cents int not null default 0,
  service_fee_cents  int not null default 0,
  total_cents        int not null default 0,
  payment_status     payment_status not null default 'unpaid',
  provider           text,
  provider_reference text,
  paid_at            timestamptz,
  expires_at         timestamptz not null,
  created_at         timestamptz not null default now()
);
create index checkout_groups_customer_idx on checkout_groups(customer_id, created_at desc);

create table orders (
  id                    uuid primary key default gen_random_uuid(),
  number                bigint generated always as identity,
  group_id              uuid not null references checkout_groups(id) on delete cascade,
  vendor_id             uuid not null references vendors(id),
  customer_id           uuid not null references profiles(id),
  status                order_status not null,
  fulfilment            fulfilment_type not null,
  is_immediate          boolean not null default false,
  subtotal_cents        int not null,
  discount_cents        int not null default 0,
  delivery_fee_cents    int not null default 0,
  total_cents           int not null,
  vendor_earnings_cents int not null,
  prep_minutes          int,
  awaiting_since        timestamptz,
  vendor_reminded_at    timestamptz,
  accepted_at           timestamptz,
  ready_eta             timestamptz,
  ready_at              timestamptz,
  picked_up_at          timestamptz,
  out_for_delivery_at   timestamptz,
  delivered_at          timestamptz,
  cancelled_at          timestamptz,
  cancel_reason         text,
  driver_id             uuid references profiles(id),
  driver_claimed_at     timestamptz,
  stock_released        boolean not null default false,
  ref                   text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create trigger orders_updated before update on orders for each row execute function set_updated_at();
create index orders_vendor_idx   on orders(vendor_id, created_at desc);
create index orders_customer_idx on orders(customer_id, created_at desc);
create index orders_board_idx    on orders(status) where driver_id is null;
create index orders_group_idx    on orders(group_id);

create table order_items (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references orders(id) on delete cascade,
  product_id       uuid not null references products(id),
  name_snapshot    text not null,
  unit_price_cents int  not null,
  quantity         int  not null check (quantity > 0),
  discount_cents   int  not null default 0,
  line_total_cents int  not null,
  promotion_id     uuid,
  unique (order_id, product_id)
);

create table order_events (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references orders(id) on delete cascade,
  actor_id    uuid,
  actor_role  text not null,
  from_status order_status,
  to_status   order_status not null,
  note        text,
  created_at  timestamptz not null default now()
);
create index order_events_order_idx on order_events(order_id, created_at);

create table payment_events (
  id                uuid primary key default gen_random_uuid(),
  provider          text not null,
  provider_event_id text not null,
  group_id          uuid references checkout_groups(id),
  payload           jsonb not null,
  processed_at      timestamptz,
  created_at        timestamptz not null default now(),
  unique (provider, provider_event_id)       -- idempotency key
);

create table refunds (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid references orders(id),
  group_id     uuid references checkout_groups(id),
  amount_cents int not null check (amount_cents > 0),
  reason       text,
  provider_ref text,
  status       text not null default 'pending' check (status in ('pending','done','failed')),
  created_at   timestamptz not null default now()
);

-- ---------- ledger ----------
create table payouts (
  id           uuid primary key default gen_random_uuid(),
  vendor_id    uuid not null references vendors(id),
  amount_cents int  not null check (amount_cents > 0),
  status       payout_status not null default 'requested',
  method       text not null default 'eft_manual',
  reference    text,
  requested_at timestamptz not null default now(),
  paid_at      timestamptz,
  processed_by uuid references profiles(id),
  note         text
);

create table ledger_entries (
  id           uuid primary key default gen_random_uuid(),
  vendor_id    uuid not null references vendors(id),
  order_id     uuid references orders(id),
  payout_id    uuid references payouts(id),
  type         ledger_type not null,
  amount_cents int not null,                -- signed: + credit to vendor, - debit
  available_at timestamptz,                 -- null = pending
  voided_at    timestamptz,
  memo         text,
  created_at   timestamptz not null default now()
);
create index ledger_vendor_idx on ledger_entries(vendor_id, created_at desc);
create unique index ledger_one_sale_per_order on ledger_entries(order_id) where type = 'sale' and voided_at is null;

create or replace function vendor_wallet(p_vendor uuid)
returns table (available_cents bigint, pending_cents bigint, paid_out_cents bigint)
language sql stable as $$
  select
    coalesce(sum(amount_cents) filter (where voided_at is null and available_at is not null and available_at <= now()), 0),
    coalesce(sum(amount_cents) filter (where voided_at is null and amount_cents > 0 and (available_at is null or available_at > now())), 0),
    coalesce(-sum(amount_cents) filter (where voided_at is null and type = 'payout'), 0)
  from ledger_entries where vendor_id = p_vendor;
$$;

-- ---------- promotions ----------
create table promotions (
  id                uuid primary key default gen_random_uuid(),
  vendor_id         uuid not null references vendors(id) on delete cascade,
  name              text not null,
  type              promo_type not null,
  percent_off       int check (percent_off between 1 and 90),
  amount_off_cents  int check (amount_off_cents > 0),
  bundle_price_cents int check (bundle_price_cents > 0),
  starts_at         timestamptz not null default now(),
  ends_at           timestamptz,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  constraint promo_shape check (
    (type='percent' and percent_off is not null) or
    (type='amount'  and amount_off_cents is not null) or
    (type='bundle'  and bundle_price_cents is not null))
);
create table promotion_items (
  promotion_id uuid not null references promotions(id) on delete cascade,
  product_id   uuid not null references products(id) on delete cascade,
  quantity     int not null default 1 check (quantity > 0),
  primary key (promotion_id, product_id)
);

