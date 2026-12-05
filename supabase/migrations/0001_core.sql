create extension if not exists postgis;
create extension if not exists pgcrypto;

-- ---------- enums ----------
create type user_role       as enum ('customer','vendor','driver','admin');
create type vendor_status   as enum ('draft','pending_review','active','suspended');
create type fulfilment_type as enum ('delivery','collection');
create type payment_method  as enum ('card','eft','cash');
create type payment_status  as enum ('unpaid','paid','failed','refunded','partially_refunded','not_applicable');
create type order_status    as enum ('pending_payment','awaiting_vendor','preparing','ready','picked_up',
                                     'out_for_delivery','delivered','collected','declined','cancelled','expired','refunded');
create type ledger_type     as enum ('sale','fee','refund','payout','adjustment');
create type payout_status   as enum ('requested','processing','paid','failed','cancelled');
create type promo_type      as enum ('percent','amount','bundle');
create type fee_plan        as enum ('free','daily_pass','commission');

-- ---------- helpers ----------
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ---------- profiles ----------
create table profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  role           user_role not null default 'customer',
  full_name      text,
  phone_e164     text unique,
  phone_verified boolean not null default false,
  is_guest       boolean not null default false,
  deletion_requested_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger profiles_updated before update on profiles for each row execute function set_updated_at();

-- SECURITY: role is NEVER taken from client-supplied metadata. Everyone starts as 'customer'.
-- Server code promotes vendor/driver/admin using the service role.
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, role, full_name, is_guest)
  values (new.id, 'customer', new.raw_user_meta_data->>'full_name', coalesce(new.is_anonymous,false))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create or replace function auth_role() returns user_role language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

-- ---------- settings ----------
create table platform_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
insert into platform_settings(key, value) values
  ('service_fee_cents',            '400'),
  ('delivery_bands',               '[{"max_m":2000,"fee_cents":1500},{"max_m":4000,"fee_cents":2200},{"max_m":6000,"fee_cents":3000}]'),
  ('extra_stop_fee_cents',         '700'),
  ('max_delivery_m',               '6000'),
  ('discovery_radius_m',           '6000'),
  ('service_area',                 '{"lat":-24.2,"lng":29.5,"radius_m":20000}'),  -- approximate Lebowakgomo centre. VERIFY.
  ('low_stock_threshold',          '5'),
  ('vendor_accept_timeout_s',      '180'),
  ('unpaid_expiry_minutes',        '15'),
  ('refund_window_minutes',        '60'),
  ('payout_min_cents',             '5000'),
  ('free_launch',                  'true'),
  ('vendor_daily_pass_cents',      '1200'),
  ('vendor_commission_pct',        '7'),
  ('max_cash_order_cents',         '30000'),
  ('checkin_prompt_hour_sast',     '8'),
  ('auto_payout_hour_sast',        '19');

-- ---------- categories ----------
create table categories (
  id         uuid primary key default gen_random_uuid(),
  slug       text unique not null,
  name       text not null,
  emoji      text,
  sort_order int not null default 0,
  is_active  boolean not null default true
);
-- PLACEHOLDERS: replace with your 4 real categories.
insert into categories(slug,name,emoji,sort_order) values
  ('hot-plates','Hot Plates','🔥',1),
  ('fresh-bakes','Fresh Bakes','🧁',2),
  ('garden-fresh','Garden Fresh','🥬',3),
  ('drinks-snacks','Drinks & Snacks','🥤',4);

-- ---------- vendors ----------
create table vendors (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid unique references profiles(id) on delete set null,
  slug                 text unique not null,
  business_name        text not null,
  description          text,
  category_id          uuid references categories(id),
  logo_path            text,
  cover_path           text,
  whatsapp_e164        text unique not null,
  email                text,
  status               vendor_status not null default 'draft',
  is_checked_in        boolean not null default false,
  checked_in_at        timestamptz,
  accepts_delivery     boolean not null default true,
  accepts_collection   boolean not null default true,
  default_prep_minutes int not null default 20 check (default_prep_minutes between 0 and 240),
  auto_accept          boolean not null default false,
  hide_exact_location  boolean not null default false,
  public_area_label    text,
  fee_plan             fee_plan not null default 'free',
  auto_payout          boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger vendors_updated before update on vendors for each row execute function set_updated_at();
create index vendors_status_idx on vendors(status);

create table vendor_private (
  vendor_id             uuid primary key references vendors(id) on delete cascade,
  location              geography(point,4326),
  approx_location       geography(point,4326),          -- randomly offset ~150-400m, used when hide_exact_location
  location_accuracy_m   int,
  location_source       text check (location_source in ('whatsapp_shared','whatsapp_area','app_pin')),
  location_note         text,                            -- typed area from WhatsApp
  landmark_note         text,
  entrance_photo_path   text,                            -- bucket vendor-private
  location_confirmed_at timestamptz,                     -- set ONLY when vendor confirms an app pin
  location_verified_by  uuid references profiles(id),    -- admin who verified
  bank_name             text,
  account_holder        text,
  account_number_enc    text,                            -- AES-256-GCM, see lib/crypto.ts
  branch_code           text,
  id_doc_path           text,
  admin_notes           text,
  updated_at            timestamptz not null default now()
);
create trigger vendor_private_updated before update on vendor_private for each row execute function set_updated_at();
create index vendor_private_loc_idx on vendor_private using gist(location);
create index vendor_private_approx_idx on vendor_private using gist(approx_location);

create table vendor_hours (
  id         uuid primary key default gen_random_uuid(),
  vendor_id  uuid not null references vendors(id) on delete cascade,
  dow        smallint not null check (dow between 0 and 6),   -- 0 = Sunday
  open_time  time not null,
  close_time time not null,
  unique (vendor_id, dow)
);

create or replace function vendor_is_open_now(p_vendor uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from vendors v
    where v.id = p_vendor and v.status = 'active' and v.is_checked_in
      and (
        not exists (select 1 from vendor_hours h where h.vendor_id = v.id)
        or exists (
          select 1 from vendor_hours h
          where h.vendor_id = v.id
            and h.dow = extract(dow from (now() at time zone 'Africa/Johannesburg'))::int
            and (now() at time zone 'Africa/Johannesburg')::time between h.open_time and h.close_time
        )
      )
  );
$$;

-- ---------- products ----------
create table products (
  id                  uuid primary key default gen_random_uuid(),
  vendor_id           uuid not null references vendors(id) on delete cascade,
  name                text not null,
  description         text,
  price_cents         int  not null check (price_cents > 0),
  track_stock         boolean not null default false,
  stock_count         int check (stock_count is null or stock_count >= 0),
  low_stock_threshold int,
  is_available        boolean not null default true,
  ready_now           boolean not null default false,
  sort_order          int not null default 0,
  deleted_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint stock_required_when_tracked check (not track_stock or stock_count is not null)
);
create trigger products_updated before update on products for each row execute function set_updated_at();
create index products_vendor_idx on products(vendor_id) where deleted_at is null;

create table product_images (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  path       text not null,             -- bucket product-images
  sort_order int not null default 0
);
create index product_images_product_idx on product_images(product_id, sort_order);

create table vendor_claim_tokens (
  token_hash text primary key,          -- sha256 hex of the raw token (raw token is never stored)
  vendor_id  uuid not null references vendors(id) on delete cascade,
  phone_e164 text not null,
  purpose    text not null default 'claim' check (purpose in ('claim','reset')),
  expires_at timestamptz not null,
  used_at    timestamptz
);

create table driver_profiles (
  user_id       uuid primary key references profiles(id) on delete cascade,
  display_name  text not null,
  vehicle_type  text not null check (vehicle_type in ('car','bike')),
  is_on_duty    boolean not null default false,
  last_location geography(point,4326),
  last_seen_at  timestamptz
);

create table customer_addresses (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references profiles(id) on delete cascade,
  label       text,
  location    geography(point,4326) not null,
  landmark    text,
  note        text,
  is_default  boolean not null default false,
  created_at  timestamptz not null default now()
);

