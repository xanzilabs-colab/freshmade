create extension if not exists pg_trgm;

create type public.shop_list_kind as enum ('shopping', 'stokvel', 'errands');
create type public.shop_list_status as enum (
  'draft', 'submitted', 'paid', 'claimed', 'shopping', 'packed',
  'out_for_delivery', 'delivered', 'closed', 'cancelled'
);
create type public.shop_list_item_status as enum (
  'pending', 'found', 'not_found', 'substituted', 'skipped'
);
create type public.shop_list_alternative_status as enum (
  'none', 'requested', 'approved', 'declined'
);
create type public.shop_run_mode as enum ('partner_pickup', 'in_store');
create type public.shop_run_status as enum (
  'open', 'claimed', 'shopping', 'packed', 'out_for_delivery',
  'delivered', 'closed', 'cancelled'
);

insert into public.platform_settings (key, value)
values
  ('shop_list_cash_enabled', 'false'),
  ('shop_list_fixed_hold_cents', '0'),
  ('shop_list_delivery_fee_cents', '1200')
on conflict (key) do nothing;

create table public.shop_catalogue_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  brand text check (brand is null or char_length(btrim(brand)) between 1 and 100),
  size_label text check (size_label is null or char_length(btrim(size_label)) between 1 and 80),
  barcode text,
  price_cents integer not null check (price_cents > 0),
  image_path text,
  category text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index shop_catalogue_products_barcode_idx
  on public.shop_catalogue_products (barcode) where barcode is not null;
create index shop_catalogue_products_name_trgm_idx
  on public.shop_catalogue_products using gin (name gin_trgm_ops);
create index shop_catalogue_products_brand_trgm_idx
  on public.shop_catalogue_products using gin (brand gin_trgm_ops);
create index shop_catalogue_products_active_idx
  on public.shop_catalogue_products (is_active, name);
create trigger shop_catalogue_products_updated
  before update on public.shop_catalogue_products
  for each row execute function public.set_updated_at();

create table public.shop_run_partners (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references public.vendors(id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 120),
  is_enabled boolean not null default false,
  agreement_signed_at timestamptz,
  agreement_document_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shop_run_partners_enabled_idx
  on public.shop_run_partners (is_enabled, display_name);
create trigger shop_run_partners_updated
  before update on public.shop_run_partners
  for each row execute function public.set_updated_at();

create table public.shop_catalogue_partner_products (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.shop_run_partners(id) on delete cascade,
  catalogue_product_id uuid not null references public.shop_catalogue_products(id) on delete restrict,
  partner_sku text,
  barcode text,
  price_cents integer not null check (price_cents > 0),
  stock_qty integer check (stock_qty is null or stock_qty >= 0),
  is_available boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (partner_id, catalogue_product_id)
);
create unique index shop_catalogue_partner_products_barcode_idx
  on public.shop_catalogue_partner_products (partner_id, barcode) where barcode is not null;
create index shop_catalogue_partner_products_catalogue_idx
  on public.shop_catalogue_partner_products (catalogue_product_id, is_available);
create trigger shop_catalogue_partner_products_updated
  before update on public.shop_catalogue_partner_products
  for each row execute function public.set_updated_at();

create table public.shop_lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  kind public.shop_list_kind not null default 'shopping',
  name text not null check (char_length(btrim(name)) between 1 and 60),
  budget_cents bigint check (budget_cents is null or budget_cents >= 0),
  status public.shop_list_status not null default 'draft',
  source text not null default 'manual' check (source in ('manual', 'upload', 'paste')),
  upload_path text,
  delivery_lat double precision check (delivery_lat is null or delivery_lat between -90 and 90),
  delivery_lng double precision check (delivery_lng is null or delivery_lng between -180 and 180),
  delivery_address_text text,
  checkout_ref text unique,
  payment_option text check (payment_option is null or payment_option in ('wallet', 'card', 'pay_online', 'cash_delivery')),
  submission_idempotency_key uuid unique,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid', 'failed', 'refunded', 'partially_refunded')),
  paid_at timestamptz,
  submitted_at timestamptz,
  holding_cents bigint not null default 0 check (holding_cents >= 0),
  hold_source text check (hold_source is null or hold_source in ('budget', 'fixed')),
  matched_subtotal_cents bigint not null default 0 check (matched_subtotal_cents >= 0),
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  fee_cents bigint not null default 0 check (fee_cents >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  refunded_cents bigint not null default 0 check (refunded_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_lists_delivery_coordinates_check
    check ((delivery_lat is null) = (delivery_lng is null)),
  constraint shop_lists_refunded_lte_total_check check (refunded_cents <= total_cents)
);
create index shop_lists_owner_status_idx
  on public.shop_lists (owner_id, status, created_at desc);
create trigger shop_lists_updated
  before update on public.shop_lists
  for each row execute function public.set_updated_at();

create table public.shop_list_groups (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shop_lists(id) on delete cascade,
  name text not null check (name in (
    'Fresh and bakery', 'Cold drinks and juices', 'Canned and dry goods',
    'Cooking and pantry', 'Household and cleaning', 'Toiletries and personal care',
    'Snacks and sweets', 'Hubbly and smoking accessories', 'Liquor (18+)',
    'Live poultry', 'Other'
  )),
  sort_order integer not null default 0,
  is_priority boolean not null default false,
  unique (list_id, name),
  unique (id, list_id)
);
create index shop_list_groups_list_idx
  on public.shop_list_groups (list_id, sort_order);

create table public.shop_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shop_lists(id) on delete cascade,
  group_id uuid references public.shop_list_groups(id) on delete set null,
  name text not null check (char_length(btrim(name)) > 0),
  quantity integer not null default 1 check (quantity > 0),
  brand_first text,
  brand_second text,
  note text,
  is_priority boolean not null default false,
  sort_order integer not null default 0,
  parse_confidence numeric(3, 2) check (parse_confidence is null or parse_confidence between 0 and 1),
  catalogue_product_id uuid references public.shop_catalogue_products(id) on delete set null,
  match_method text check (
    match_method is null or match_method in ('fuzzy', 'gemini', 'manual', 'none', 'customer_rejected')
  ),
  match_confidence numeric(3, 2) check (
    match_confidence is null or match_confidence between 0 and 1
  ),
  image_path text,
  status public.shop_list_item_status not null default 'pending',
  found_qty integer check (found_qty is null or found_qty >= 0),
  found_price_cents bigint check (found_price_cents is null or found_price_cents >= 0),
  found_brand text,
  shopper_note text,
  alternative_status public.shop_list_alternative_status not null default 'none',
  alternative_text text,
  alternative_image_path text,
  alternative_price_cents bigint check (
    alternative_price_cents is null or alternative_price_cents > 0
  ),
  alternative_requested_at timestamptz,
  alternative_decided_at timestamptz,
  alternative_decided_by uuid references public.profiles(id),
  skipped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_list_items_group_list_fkey
    foreign key (group_id, list_id)
    references public.shop_list_groups (id, list_id)
    on delete set null (group_id)
);
create index shop_list_items_list_idx
  on public.shop_list_items (list_id, sort_order);
create index shop_list_items_catalogue_idx
  on public.shop_list_items (catalogue_product_id) where catalogue_product_id is not null;
create index shop_list_items_name_trgm_idx
  on public.shop_list_items using gin (name gin_trgm_ops);
create trigger shop_list_items_updated
  before update on public.shop_list_items
  for each row execute function public.set_updated_at();

create table public.shop_runs (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null unique references public.shop_lists(id) on delete restrict,
  driver_id uuid references public.profiles(id),
  mode public.shop_run_mode,
  status public.shop_run_status not null default 'open',
  partner_id uuid references public.shop_run_partners(id),
  bag_count integer check (bag_count is null or bag_count >= 0),
  claimed_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shop_runs_status_idx
  on public.shop_runs (status, created_at);
create index shop_runs_driver_idx
  on public.shop_runs (driver_id, status);
create trigger shop_runs_updated
  before update on public.shop_runs
  for each row execute function public.set_updated_at();

create table public.shop_run_carts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null unique references public.shop_runs(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'confirmed')),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger shop_run_carts_updated
  before update on public.shop_run_carts
  for each row execute function public.set_updated_at();

create table public.shop_run_cart_lines (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.shop_run_carts(id) on delete cascade,
  list_item_id uuid references public.shop_list_items(id) on delete set null,
  catalogue_product_id uuid references public.shop_catalogue_products(id) on delete restrict,
  partner_product_id uuid references public.shop_catalogue_partner_products(id) on delete set null,
  barcode text,
  qty integer not null check (qty > 0),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  added_by uuid not null references public.profiles(id),
  added_at timestamptz not null default now(),
  unique (cart_id, list_item_id)
);
create index shop_run_cart_lines_catalogue_idx
  on public.shop_run_cart_lines (catalogue_product_id);

create table public.shop_run_receipts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.shop_runs(id) on delete cascade,
  shop_name text not null check (char_length(btrim(shop_name)) between 1 and 160),
  total_cents bigint not null check (total_cents >= 0),
  photo_path text not null,
  uploaded_by uuid not null references public.profiles(id),
  uploaded_at timestamptz not null default now()
);
create index shop_run_receipts_run_idx
  on public.shop_run_receipts (run_id, uploaded_at);

create table public.shop_run_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.shop_runs(id) on delete cascade,
  event_type text not null check (char_length(btrim(event_type)) between 1 and 80),
  actor_id uuid references public.profiles(id),
  list_item_id uuid references public.shop_list_items(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index shop_run_events_run_idx
  on public.shop_run_events (run_id, created_at);

create table public.shop_list_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shop_lists(id) on delete restrict,
  idempotency_key uuid not null unique,
  payment_transaction_id uuid not null unique
    references public.payment_transactions(id) on delete restrict,
  redirect_url text,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'processing'
    check (status in ('processing', 'paid', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shop_list_payment_attempts_list_idx
  on public.shop_list_payment_attempts (list_id, created_at desc);
create trigger shop_list_payment_attempts_updated
  before update on public.shop_list_payment_attempts
  for each row execute function public.set_updated_at();

alter table public.payment_transactions
  add column if not exists shop_list_id uuid references public.shop_lists(id) on delete restrict;
create index payment_transactions_shop_list_idx
  on public.payment_transactions (shop_list_id)
  where shop_list_id is not null;

alter table public.payment_transactions
  drop constraint if exists payment_transactions_payment_type_check,
  drop constraint if exists payment_transactions_check,
  drop constraint if exists payment_transactions_checkout_subject_check;
alter table public.payment_transactions
  add constraint payment_transactions_payment_type_check
    check (payment_type in ('order', 'verification', 'parcel', 'shop_list')),
  add constraint payment_transactions_checkout_subject_check
    check (
      (payment_type = 'order' and group_id is not null and shop_list_id is null)
      or (payment_type = 'verification' and group_id is null and shop_list_id is null)
      or (payment_type = 'parcel' and group_id is null and shop_list_id is null)
      or (payment_type = 'shop_list' and group_id is null and shop_list_id is not null)
    );

alter table public.refunds
  add column if not exists shop_list_id uuid references public.shop_lists(id) on delete restrict,
  add column if not exists shop_list_item_id uuid references public.shop_list_items(id) on delete set null,
  add column if not exists idempotency_key uuid;
create index refunds_shop_list_idx
  on public.refunds (shop_list_id, created_at desc)
  where shop_list_id is not null;
create unique index refunds_shop_list_idempotency_idx
  on public.refunds (idempotency_key)
  where idempotency_key is not null;

create or replace function public.shop_catalogue_search(
  p_query text,
  p_limit integer default 5
)
returns table (
  product_id uuid,
  name text,
  brand text,
  size_label text,
  price_cents integer,
  image_path text,
  similarity real
)
language sql
stable
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
  select
    p.id,
    p.name,
    p.brand,
    p.size_label,
    p.price_cents,
    p.image_path,
    greatest(
      similarity(p.name, btrim(p_query)),
      similarity(coalesce(p.brand, ''), btrim(p_query))
    )::real
  from public.shop_catalogue_products p
  where p.is_active
    and btrim(p_query) <> ''
    and greatest(
      similarity(p.name, btrim(p_query)),
      similarity(coalesce(p.brand, ''), btrim(p_query))
    ) > 0
  order by 7 desc, p.name asc
  limit greatest(least(coalesce(p_limit, 5), 50), 1);
$$;

create or replace function public.replace_shop_list_items(
  p_list_id uuid,
  p_owner uuid,
  p_items jsonb
)
returns setof public.shop_list_items
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_list_id uuid;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'shop_list_items_must_be_array';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) item
    where jsonb_typeof(item) <> 'object'
      or btrim(coalesce(item ->> 'name', '')) = ''
      or coalesce((item ->> 'quantity')::integer, 1) <= 0
      or (item ->> 'sort_order') is not null
        and (item ->> 'sort_order')::integer < 0
      or (item ->> 'group_name') is not null
        and btrim(item ->> 'group_name') = ''
      or (item ->> 'group_sort_order') is not null
        and (item ->> 'group_sort_order')::integer < 0
      or (item ->> 'parse_confidence') is not null
        and (item ->> 'parse_confidence')::numeric not between 0 and 1
      or (item ->> 'group_name') is not null
        and item ->> 'group_name' not in (
          'Fresh and bakery', 'Cold drinks and juices', 'Canned and dry goods',
          'Cooking and pantry', 'Household and cleaning', 'Toiletries and personal care',
          'Snacks and sweets', 'Hubbly and smoking accessories', 'Liquor (18+)',
          'Live poultry', 'Other'
        )
  ) then
    raise exception 'invalid_shop_list_item';
  end if;
  select id into v_list_id
    from public.shop_lists
    where id = p_list_id and owner_id = p_owner and status = 'draft'
    for update;
  if not found then
    raise exception 'shop_list_not_draft_owner';
  end if;

  delete from public.shop_list_items where list_id = p_list_id;
  delete from public.shop_list_groups where list_id = p_list_id;

  insert into public.shop_list_groups (list_id, name, sort_order, is_priority)
  select distinct on (btrim(item ->> 'group_name'))
    p_list_id,
    btrim(item ->> 'group_name'),
    coalesce((item ->> 'group_sort_order')::integer, 0),
    coalesce((item ->> 'group_is_priority')::boolean, false)
  from jsonb_array_elements(p_items) with ordinality as input(item, item_ordinal)
  where item ->> 'group_name' is not null
  order by btrim(item ->> 'group_name'), item_ordinal;

  return query
  insert into public.shop_list_items (
    list_id,
    group_id,
    name,
    quantity,
    brand_first,
    brand_second,
    note,
    is_priority,
    sort_order,
    parse_confidence
  )
  select
    p_list_id,
    g.id,
    btrim(item ->> 'name'),
    coalesce((item ->> 'quantity')::integer, 1),
    nullif(btrim(item ->> 'brand_first'), ''),
    nullif(btrim(item ->> 'brand_second'), ''),
    nullif(btrim(item ->> 'note'), ''),
    coalesce((item ->> 'is_priority')::boolean, false),
    coalesce((item ->> 'sort_order')::integer, 0),
    (item ->> 'parse_confidence')::numeric
  from jsonb_array_elements(p_items) with ordinality as input(item, item_ordinal)
  left join public.shop_list_groups g
    on g.list_id = p_list_id
   and g.name = btrim(input.item ->> 'group_name')
  order by input.item_ordinal
  returning *;
end;
$$;

create or replace function public.set_shop_list_groups(
  p_list_id uuid,
  p_owner uuid,
  p_groups jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_item_count integer;
begin
  if p_groups is null or jsonb_typeof(p_groups) <> 'array' then
    raise exception 'shop_list_groups_must_be_array';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_groups) group_row
    where jsonb_typeof(group_row) <> 'object'
      or btrim(coalesce(group_row ->> 'name', '')) = ''
      or (group_row ->> 'sort_order') is not null
        and (group_row ->> 'sort_order')::integer < 0
      or coalesce(jsonb_typeof(group_row -> 'item_ids'), '') <> 'array'
      or btrim(group_row ->> 'name') not in (
        'Fresh and bakery', 'Cold drinks and juices', 'Canned and dry goods',
        'Cooking and pantry', 'Household and cleaning', 'Toiletries and personal care',
        'Snacks and sweets', 'Hubbly and smoking accessories', 'Liquor (18+)',
        'Live poultry', 'Other'
      )
  ) then
    raise exception 'invalid_shop_list_group';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_groups) group_row
    where exists (
      select 1
      from jsonb_array_elements_text(group_row -> 'item_ids') item_id
      where item_id::text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
  ) then
    raise exception 'invalid_shop_list_item_id';
  end if;
  if (
    select count(*)
    from (
      select btrim(group_row ->> 'name') name
      from jsonb_array_elements(p_groups) group_row
      group by btrim(group_row ->> 'name')
    ) names
  ) <> jsonb_array_length(p_groups) then
    raise exception 'duplicate_shop_list_group_name';
  end if;

  if not exists (
    select 1
    from public.shop_lists
    where id = p_list_id and owner_id = p_owner and status = 'draft'
    for update
  ) then
    raise exception 'shop_list_not_draft_owner';
  end if;

  select coalesce(sum(jsonb_array_length(group_row -> 'item_ids')), 0)
  into v_item_count
  from jsonb_array_elements(p_groups) group_row;
  if v_item_count <> (
    select count(*)
    from (
      select item_id
      from jsonb_array_elements(p_groups) group_row
      cross join lateral jsonb_array_elements_text(group_row -> 'item_ids') item_id
      group by item_id
    ) unique_items
  ) then
    raise exception 'shop_list_item_in_multiple_groups';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_groups) group_row
    cross join lateral jsonb_array_elements_text(group_row -> 'item_ids') item_id
    left join public.shop_list_items item
      on item.id = item_id::uuid and item.list_id = p_list_id
    where item.id is null
  ) then
    raise exception 'shop_list_item_not_owned';
  end if;
  if v_item_count <> (
    select count(*) from public.shop_list_items where list_id = p_list_id
  ) then
    raise exception 'shop_list_group_items_incomplete';
  end if;

  delete from public.shop_list_groups where list_id = p_list_id;
  insert into public.shop_list_groups (list_id, name, sort_order, is_priority)
  select
    p_list_id,
    btrim(group_row ->> 'name'),
    coalesce((group_row ->> 'sort_order')::integer, 0),
    coalesce((group_row ->> 'is_priority')::boolean, false)
  from jsonb_array_elements(p_groups) with ordinality as input(group_row, group_ordinal)
  order by group_ordinal;

  update public.shop_list_items item
  set group_id = g.id,
      sort_order = assignment.item_ordinal::integer - 1
  from (
    select
      group_row,
      item_id,
      item_ordinal
    from jsonb_array_elements(p_groups) with ordinality as groups(group_row, group_ordinal)
    cross join lateral jsonb_array_elements_text(group_row -> 'item_ids') with ordinality
      as item_ids(item_id, item_ordinal)
  ) assignment
  join public.shop_list_groups g
    on g.list_id = p_list_id
   and g.name = btrim(assignment.group_row ->> 'name')
  where item.id = assignment.item_id::uuid
    and item.list_id = p_list_id;

  return jsonb_build_object(
    'groups', (
      select coalesce(jsonb_agg(to_jsonb(g) order by g.sort_order, g.name), '[]'::jsonb)
      from public.shop_list_groups g
      where g.list_id = p_list_id
    ),
    'items', (
      select coalesce(jsonb_agg(to_jsonb(i) order by i.sort_order, i.id), '[]'::jsonb)
      from public.shop_list_items i
      where i.list_id = p_list_id
    )
  );
end;
$$;

create or replace function public.submit_shop_list(
  p_list_id uuid,
  p_idempotency_key uuid,
  p_cash_payment boolean default false
)
returns public.shop_lists
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_list public.shop_lists;
  v_matched bigint;
  v_fixed_hold bigint;
  v_hold bigint;
  v_delivery_fee bigint;
  v_fee bigint;
  v_cash_enabled boolean;
begin
  if p_idempotency_key is null then raise exception 'idempotency_key_required'; end if;

  select * into v_list
  from public.shop_lists
  where id = p_list_id
  for update;
  if not found then raise exception 'shop_list_not_found'; end if;

  if v_list.submission_idempotency_key = p_idempotency_key
    and v_list.status in ('submitted', 'paid', 'claimed', 'shopping', 'packed', 'out_for_delivery', 'delivered', 'closed') then
    return v_list;
  end if;
  if v_list.status <> 'draft' then raise exception 'shop_list_not_submittable'; end if;
  if not exists (select 1 from public.shop_list_items where list_id = p_list_id) then
    raise exception 'shop_list_items_required';
  end if;

  select coalesce(sum(i.quantity * p.price_cents), 0)::bigint
  into v_matched
  from public.shop_list_items i
  join public.shop_catalogue_products p
    on p.id = i.catalogue_product_id and p.is_active
  where i.list_id = p_list_id
    and i.match_method in ('fuzzy', 'gemini', 'manual');

  if v_list.budget_cents is null then
    select coalesce((value #>> '{}')::bigint, 0)
    into v_fixed_hold
    from public.platform_settings
    where key = 'shop_list_fixed_hold_cents';
    if coalesce(v_fixed_hold, 0) <= 0 then
      raise exception 'shop_list_hold_not_configured';
    end if;
    v_hold := v_fixed_hold;
  else
    v_hold := greatest(v_list.budget_cents - v_matched, 0);
  end if;
  select coalesce((value #>> '{}')::bigint, 1200)
  into v_delivery_fee
  from public.platform_settings
  where key = 'shop_list_delivery_fee_cents';
  v_delivery_fee := coalesce(v_delivery_fee, 1200);
  if v_delivery_fee < 0 then raise exception 'invalid_shop_list_delivery_fee'; end if;
  v_fee := least(round(v_matched * 0.08)::bigint, 1500) + v_delivery_fee;
  if v_matched + v_hold + v_fee > 2147483647 then
    raise exception 'shop_list_total_exceeds_payment_limit';
  end if;
  if p_cash_payment then
    select coalesce((value #>> '{}')::boolean, false)
    into v_cash_enabled
    from public.platform_settings
    where key = 'shop_list_cash_enabled';
    if not coalesce(v_cash_enabled, false) then raise exception 'shop_list_cash_disabled'; end if;
    if v_matched + v_hold + v_fee > 25000 then raise exception 'shop_list_cash_limit_exceeded'; end if;
    if not exists (
      select 1 from public.profiles
      where id = v_list.owner_id and phone_verified
    ) then
      raise exception 'shop_list_cash_phone_unverified';
    end if;
  end if;

  update public.shop_lists
  set status = 'submitted',
      submission_idempotency_key = p_idempotency_key,
      submitted_at = now(),
      payment_option = case when p_cash_payment then 'cash_delivery' else null end,
      hold_source = case when budget_cents is null then 'fixed' else 'budget' end,
      matched_subtotal_cents = v_matched,
      subtotal_cents = v_matched,
      holding_cents = v_hold,
      fee_cents = v_fee,
      total_cents = v_matched + v_hold + v_fee
  where id = p_list_id
  returning * into v_list;
  return v_list;
end;
$$;

create or replace function public.create_shop_run_for_paid_list()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.status = 'paid' and old.status is distinct from new.status then
    insert into public.shop_runs (list_id, status)
    values (new.id, 'open')
    on conflict (list_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger shop_lists_create_run_after_payment
  after update of status on public.shop_lists
  for each row execute function public.create_shop_run_for_paid_list();

create or replace function public.sync_shop_list_payment_transaction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.payment_type <> 'shop_list' or new.shop_list_id is null
    or old.status is not distinct from new.status then
    return new;
  end if;
  if new.status = 'paid' then
    update public.shop_list_payment_attempts
    set status = 'paid'
    where payment_transaction_id = new.id;
    update public.shop_lists
    set status = case when status = 'submitted' then 'paid' else status end,
        payment_status = 'paid',
        paid_at = coalesce(paid_at, now()),
        checkout_ref = coalesce(checkout_ref, new.reference)
    where id = new.shop_list_id and owner_id = new.customer_id;
  elsif new.status = 'failed' then
    update public.shop_list_payment_attempts
    set status = 'failed'
    where payment_transaction_id = new.id;
    update public.shop_lists
    set payment_status = 'failed'
    where id = new.shop_list_id and owner_id = new.customer_id and status = 'submitted';
  end if;
  return new;
end;
$$;

create trigger payment_transactions_sync_shop_list
  after update of status on public.payment_transactions
  for each row execute function public.sync_shop_list_payment_transaction();

create or replace function public.claim_shop_run(
  p_run_id uuid,
  p_driver_id uuid
)
returns public.shop_runs
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_run public.shop_runs;
begin
  if not exists (
    select 1
    from public.profiles p
    join public.driver_profiles d on d.user_id = p.id
    where p.id = p_driver_id and p.role = 'driver'
  ) then
    raise exception 'shop_run_driver_required';
  end if;

  select * into v_run
  from public.shop_runs
  where id = p_run_id
  for update;
  if not found or v_run.status <> 'open' or v_run.driver_id is not null then
    raise exception 'shop_run_unavailable';
  end if;
  if not exists (
    select 1 from public.shop_lists
    where id = v_run.list_id
      and (
        status = 'paid'
        or (
          status = 'submitted'
          and payment_option = 'cash_delivery'
          and coalesce((
            select (value #>> '{}')::boolean
            from public.platform_settings
            where key = 'shop_list_cash_enabled'
          ), false)
        )
      )
  ) then
    raise exception 'shop_list_not_paid';
  end if;

  update public.shop_lists
  set status = 'claimed'
  where id = v_run.list_id
    and (
      status = 'paid'
      or (
        status = 'submitted'
        and payment_option = 'cash_delivery'
        and coalesce((
          select (value #>> '{}')::boolean
          from public.platform_settings
          where key = 'shop_list_cash_enabled'
        ), false)
      )
    );
  if not found then raise exception 'shop_list_not_paid'; end if;

  update public.shop_runs
  set driver_id = p_driver_id,
      status = 'claimed',
      claimed_at = now()
  where id = p_run_id
  returning * into v_run;
  return v_run;
end;
$$;

create or replace function public.start_shop_run(
  p_run_id uuid,
  p_driver_id uuid,
  p_mode public.shop_run_mode,
  p_partner_id uuid default null
)
returns public.shop_runs
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_run public.shop_runs;
begin
  select * into v_run
  from public.shop_runs
  where id = p_run_id and driver_id = p_driver_id
  for update;
  if not found or v_run.status <> 'claimed' then
    raise exception 'shop_run_not_startable';
  end if;
  if p_mode = 'partner_pickup' and not exists (
    select 1 from public.shop_run_partners
    where id = p_partner_id and is_enabled and agreement_signed_at is not null
  ) then
    raise exception 'shop_run_partner_unavailable';
  end if;
  if p_mode = 'in_store' and p_partner_id is not null then
    raise exception 'shop_run_unexpected_partner';
  end if;

  update public.shop_runs
  set mode = p_mode,
      partner_id = p_partner_id,
      status = 'shopping',
      started_at = now()
  where id = p_run_id
  returning * into v_run;
  update public.shop_lists
  set status = 'shopping'
  where id = v_run.list_id and status = 'claimed';
  if not found then raise exception 'shop_list_not_claimed'; end if;
  insert into public.shop_run_carts (run_id)
  values (p_run_id)
  on conflict (run_id) do nothing;
  insert into public.shop_run_events (run_id, event_type, actor_id, payload)
  values (p_run_id, 'started', p_driver_id, jsonb_build_object('mode', p_mode, 'partner_id', p_partner_id));
  return v_run;
end;
$$;

create or replace function public.complete_shop_run(
  p_run_id uuid,
  p_driver_id uuid,
  p_bag_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_run public.shop_runs;
  v_list public.shop_lists;
  v_actual bigint;
  v_refund bigint;
  v_refund_result jsonb;
begin
  if p_bag_count is null or p_bag_count < 0 then raise exception 'invalid_shop_run_bag_count'; end if;
  select * into v_run
  from public.shop_runs
  where id = p_run_id and driver_id = p_driver_id
  for update;
  if not found or v_run.status <> 'shopping' then raise exception 'shop_run_not_completable'; end if;
  select * into v_list from public.shop_lists where id = v_run.list_id for update;
  if not found or v_list.status <> 'shopping' then raise exception 'shop_list_not_shopping'; end if;
  if v_run.mode = 'in_store' and not exists (
    select 1 from public.shop_run_receipts where run_id = p_run_id
  ) then
    raise exception 'shop_run_receipt_required';
  end if;
  if v_run.mode = 'partner_pickup' and not exists (
    select 1 from public.shop_run_carts where run_id = p_run_id and status = 'confirmed'
  ) then
    raise exception 'shop_run_cart_not_confirmed';
  end if;

  update public.shop_list_items
  set status = 'not_found', found_qty = 0
  where list_id = v_list.id and status = 'pending';

  if exists (
    select 1 from public.shop_list_items
    where list_id = v_list.id
      and status in ('found', 'substituted')
      and (found_qty is null or found_price_cents is null)
  ) then
    raise exception 'shop_run_found_item_price_required';
  end if;
  select coalesce(sum(found_qty * found_price_cents), 0)::bigint
  into v_actual
  from public.shop_list_items
  where list_id = v_list.id and status in ('found', 'substituted');
  v_refund := greatest(0, least(
    v_list.matched_subtotal_cents + v_list.holding_cents - v_actual,
    v_list.total_cents - v_list.refunded_cents
  ));
  if v_refund > 0 and v_list.payment_status = 'paid' then
    v_refund_result := public.refund_shop_list_wallet(
      v_list.id,
      v_list.owner_id,
      v_refund,
      'Unused Shop List holding amount and unpurchased items',
      gen_random_uuid(),
      v_list.owner_id
    );
  end if;

  update public.shop_lists
  set status = 'packed'
  where id = v_list.id;
  update public.shop_runs
  set status = 'packed',
      bag_count = p_bag_count,
      completed_at = now()
  where id = p_run_id
  returning * into v_run;
  insert into public.shop_run_events (run_id, event_type, actor_id, payload)
  values (p_run_id, 'packed', p_driver_id, jsonb_build_object('bag_count', p_bag_count, 'refund_cents', v_refund));
  return jsonb_build_object(
    'run', to_jsonb(v_run),
    'actual_subtotal_cents', v_actual,
    'refund_cents', v_refund,
    'refund', v_refund_result
  );
end;
$$;

create or replace function public.transition_shop_run(
  p_run_id uuid,
  p_driver_id uuid,
  p_target_status public.shop_run_status
)
returns public.shop_runs
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_run public.shop_runs;
  v_list public.shop_lists;
  v_expected public.shop_run_status;
begin
  v_expected := case p_target_status
    when 'out_for_delivery' then 'packed'::public.shop_run_status
    when 'delivered' then 'out_for_delivery'::public.shop_run_status
    when 'closed' then 'delivered'::public.shop_run_status
    else null
  end;
  if v_expected is null then raise exception 'shop_run_transition_invalid'; end if;

  select * into v_run
  from public.shop_runs
  where id = p_run_id and driver_id = p_driver_id
  for update;
  if not found or v_run.status <> v_expected then raise exception 'shop_run_transition_invalid'; end if;

  select * into v_list from public.shop_lists where id = v_run.list_id for update;
  if not found or v_list.status::text <> v_expected::text then
    raise exception 'shop_run_transition_invalid';
  end if;

  update public.shop_lists
  set status = p_target_status::text::public.shop_list_status,
      payment_status = case
        when p_target_status = 'delivered' and payment_option = 'cash_delivery' then 'paid'
        else payment_status
      end,
      paid_at = case
        when p_target_status = 'delivered' and payment_option = 'cash_delivery' then now()
        else paid_at
      end
  where id = v_list.id;
  update public.shop_runs
  set status = p_target_status
  where id = p_run_id
  returning * into v_run;
  insert into public.shop_run_events (run_id, event_type, actor_id)
  values (p_run_id, p_target_status::text, p_driver_id);
  return v_run;
end;
$$;

create or replace function public.decide_shop_list_alternative(
  p_item_id uuid,
  p_customer_id uuid,
  p_approved boolean,
  p_price_cents bigint default null
)
returns public.shop_list_items
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_item public.shop_list_items;
begin
  select i.* into v_item
  from public.shop_list_items i
  join public.shop_lists l on l.id = i.list_id
  where i.id = p_item_id and l.owner_id = p_customer_id
  for update of i;
  if not found then raise exception 'shop_list_item_not_found'; end if;
  if v_item.alternative_status <> 'requested' then
    raise exception 'alternative_not_requested';
  end if;

  if p_approved then
    if btrim(coalesce(v_item.alternative_text, '')) = ''
      or p_price_cents is null or p_price_cents <= 0 then
      raise exception 'alternative_approval_incomplete';
    end if;
    update public.shop_list_items
    set alternative_status = 'approved',
        alternative_price_cents = p_price_cents,
        alternative_decided_at = now(),
        alternative_decided_by = p_customer_id,
        status = 'substituted',
        found_qty = quantity,
        found_price_cents = p_price_cents
    where id = p_item_id
    returning * into v_item;
  else
    update public.shop_list_items
    set alternative_status = 'declined',
        alternative_decided_at = now(),
        alternative_decided_by = p_customer_id,
        status = 'skipped',
        skipped_at = now()
    where id = p_item_id
    returning * into v_item;
  end if;
  return v_item;
end;
$$;

create or replace function public.pay_shop_list_with_wallet(
  p_list_id uuid,
  p_customer_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_list public.shop_lists;
  v_wallet public.customer_wallets;
  v_attempt public.shop_list_payment_attempts;
  v_transaction public.payment_transactions;
  v_reference text;
begin
  if p_idempotency_key is null then raise exception 'idempotency_key_required'; end if;

  select * into v_attempt
  from public.shop_list_payment_attempts
  where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'status', v_attempt.status,
      'paymentTransactionId', v_attempt.payment_transaction_id,
      'idempotent', true
    );
  end if;

  select * into v_list
  from public.shop_lists
  where id = p_list_id and owner_id = p_customer_id
  for update;
  if not found then raise exception 'shop_list_not_found'; end if;
  if v_list.status <> 'submitted' or v_list.payment_status <> 'unpaid' then
    raise exception 'shop_list_not_payable';
  end if;
  if v_list.total_cents <= 0 then raise exception 'invalid_shop_list_total'; end if;

  select * into v_wallet
  from public.customer_wallets
  where customer_id = p_customer_id
  for update;
  if not found then raise exception 'wallet_not_found'; end if;
  if v_wallet.balance_cents < v_list.total_cents then
    return jsonb_build_object(
      'status', 'insufficient_balance',
      'balanceCents', v_wallet.balance_cents
    );
  end if;

  v_reference := 'shop-list:' || p_list_id::text || ':' || p_idempotency_key::text;
  insert into public.payment_transactions (
    reference, customer_id, payment_type, shop_list_id, status,
    amount_cents, currency, provider, channel
  ) values (
    v_reference, p_customer_id, 'shop_list', p_list_id, 'initialized',
    v_list.total_cents, 'ZAR', 'paystack', 'wallet'
  )
  returning * into v_transaction;

  insert into public.shop_list_payment_attempts (
    list_id, idempotency_key, payment_transaction_id, amount_cents, status
  ) values (
    p_list_id, p_idempotency_key, v_transaction.id, v_list.total_cents, 'processing'
  );

  update public.customer_wallets
  set balance_cents = balance_cents - v_list.total_cents
  where customer_id = p_customer_id
  returning * into v_wallet;

  insert into public.customer_wallet_transactions (
    customer_id, wallet_id, type, status, amount_cents,
    balance_after_cents, reference, idempotency_key, provider,
    description
  ) values (
    p_customer_id, v_wallet.wallet_id, 'spending', 'completed', v_list.total_cents,
    v_wallet.balance_cents, 'wallet:' || v_reference, p_idempotency_key, 'wallet',
    'Shop List payment'
  );

  update public.payment_transactions
  set status = 'paid', updated_at = now()
  where id = v_transaction.id;
  update public.shop_list_payment_attempts
  set status = 'paid'
  where idempotency_key = p_idempotency_key;
  update public.shop_lists
  set status = 'paid',
      payment_status = 'paid',
      payment_option = 'wallet',
      paid_at = now(),
      checkout_ref = coalesce(checkout_ref, v_reference)
  where id = p_list_id;

  return jsonb_build_object(
    'status', 'paid',
    'paymentTransactionId', v_transaction.id,
    'balanceCents', v_wallet.balance_cents,
    'idempotent', false
  );
end;
$$;

create or replace function public.refund_shop_list_wallet(
  p_list_id uuid,
  p_customer_id uuid,
  p_amount_cents bigint,
  p_reason text,
  p_idempotency_key uuid,
  p_actor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  v_list public.shop_lists;
  v_wallet public.customer_wallets;
  v_payment public.payment_transactions;
  v_refund public.refunds;
  v_already_refunded bigint;
begin
  if p_idempotency_key is null then raise exception 'idempotency_key_required'; end if;
  select * into v_refund
  from public.refunds
  where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'status', 'already_processed',
      'refundId', v_refund.id,
      'amountCents', v_refund.amount_cents
    );
  end if;

  select * into v_list
  from public.shop_lists
  where id = p_list_id and owner_id = p_customer_id
  for update;
  if not found then raise exception 'shop_list_not_found'; end if;
  if v_list.status in ('draft', 'submitted', 'cancelled') then
    raise exception 'shop_list_not_refundable';
  end if;
  if p_actor_id is distinct from p_customer_id and not exists (
    select 1 from public.profiles
    where id = p_actor_id and role = 'admin'
  ) then
    raise exception 'refund_actor_not_authorized';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_shop_list_refund_amount';
  end if;

  select coalesce(sum(amount_cents), 0)::bigint
  into v_already_refunded
  from public.refunds
  where shop_list_id = p_list_id and status <> 'failed';
  if v_already_refunded + p_amount_cents > v_list.total_cents then
    raise exception 'shop_list_refund_exceeds_total';
  end if;

  select * into v_payment
  from public.payment_transactions
  where payment_type = 'shop_list'
    and shop_list_id = p_list_id
    and status = 'paid'
  order by created_at desc
  limit 1
  for update;
  if not found then raise exception 'shop_list_payment_not_found'; end if;

  select * into v_wallet
  from public.customer_wallets
  where customer_id = p_customer_id
  for update;
  if not found then raise exception 'wallet_not_found'; end if;

  insert into public.refunds (
    group_id, shop_list_id, payment_transaction_id, amount_cents,
    reason, status, method, initiated_by, idempotency_key
  ) values (
    null, p_list_id, v_payment.id, p_amount_cents,
    p_reason, 'done', 'wallet', p_actor_id, p_idempotency_key
  )
  returning * into v_refund;

  update public.customer_wallets
  set balance_cents = balance_cents + p_amount_cents
  where customer_id = p_customer_id
  returning * into v_wallet;

  insert into public.customer_wallet_transactions (
    customer_id, wallet_id, type, status, amount_cents,
    balance_after_cents, reference, idempotency_key, provider,
    description
  ) values (
    p_customer_id, v_wallet.wallet_id, 'refund', 'completed', p_amount_cents,
    v_wallet.balance_cents, 'refund:shop-list:' || v_refund.id::text,
    p_idempotency_key, 'wallet', coalesce(p_reason, 'Shop List refund')
  );

  update public.shop_lists
  set refunded_cents = v_already_refunded + p_amount_cents,
      payment_status = case
        when v_already_refunded + p_amount_cents = total_cents then 'refunded'
        else 'partially_refunded'
      end
  where id = p_list_id;

  return jsonb_build_object(
    'status', 'completed',
    'refundId', v_refund.id,
    'balanceCents', v_wallet.balance_cents
  );
end;
$$;

create or replace function public.guard_shop_item_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_run_status public.shop_run_status;
  v_list_id uuid;
begin
  v_list_id := case when tg_op = 'DELETE' then old.list_id else new.list_id end;
  select r.status into v_run_status
  from public.shop_runs r
  where r.list_id = v_list_id;

  if v_run_status in ('packed', 'out_for_delivery', 'delivered', 'closed', 'cancelled') then
    raise exception 'shop_list_items_locked_after_packing';
  end if;

  if tg_op = 'UPDATE'
    and old.status = 'skipped'
    and new.status <> 'skipped' then
    if old.skipped_at is null or old.skipped_at < now() - interval '60 seconds' then
      raise exception 'skipped_item_undo_expired';
    end if;
    if new.status <> 'pending'
      or new.skipped_at is not null
      or (to_jsonb(old) - 'status' - 'skipped_at' - 'updated_at')
        is distinct from (to_jsonb(new) - 'status' - 'skipped_at' - 'updated_at') then
      raise exception 'invalid_skipped_item_undo';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists shop_list_items_guard_mutation on public.shop_list_items;
create trigger shop_list_items_guard_mutation
  before insert or update or delete on public.shop_list_items
  for each row execute function public.guard_shop_item_mutation();

alter table public.shop_lists enable row level security;
alter table public.shop_list_groups enable row level security;
alter table public.shop_list_items enable row level security;
alter table public.shop_catalogue_products enable row level security;
alter table public.shop_run_partners enable row level security;
alter table public.shop_catalogue_partner_products enable row level security;
alter table public.shop_runs enable row level security;
alter table public.shop_run_carts enable row level security;
alter table public.shop_run_cart_lines enable row level security;
alter table public.shop_run_receipts enable row level security;
alter table public.shop_run_events enable row level security;
alter table public.shop_list_payment_attempts enable row level security;

revoke all on
  public.shop_lists,
  public.shop_list_groups,
  public.shop_list_items,
  public.shop_catalogue_products,
  public.shop_run_partners,
  public.shop_catalogue_partner_products,
  public.shop_runs,
  public.shop_run_carts,
  public.shop_run_cart_lines,
  public.shop_run_receipts,
  public.shop_run_events,
  public.shop_list_payment_attempts
from public, anon, authenticated;

grant select on
  public.shop_lists,
  public.shop_list_groups,
  public.shop_list_items,
  public.shop_catalogue_products,
  public.shop_run_partners,
  public.shop_catalogue_partner_products,
  public.shop_runs,
  public.shop_run_carts,
  public.shop_run_cart_lines,
  public.shop_run_receipts,
  public.shop_run_events,
  public.shop_list_payment_attempts
to authenticated;

grant all privileges on
  public.shop_lists,
  public.shop_list_groups,
  public.shop_list_items,
  public.shop_catalogue_products,
  public.shop_run_partners,
  public.shop_catalogue_partner_products,
  public.shop_runs,
  public.shop_run_carts,
  public.shop_run_cart_lines,
  public.shop_run_receipts,
  public.shop_run_events,
  public.shop_list_payment_attempts
to service_role;

create policy shop_lists_party_read
  on public.shop_lists for select to authenticated
  using (
    owner_id = auth.uid()
    or public.auth_role() = 'admin'
    or exists (
      select 1 from public.shop_runs r
      where r.list_id = shop_lists.id
        and (
          r.driver_id = auth.uid()
          or (r.status = 'open' and public.auth_role() = 'driver')
        )
    )
  );

create policy shop_list_groups_party_read
  on public.shop_list_groups for select to authenticated
  using (
    exists (
      select 1 from public.shop_lists l
      where l.id = list_id
        and (
          l.owner_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_runs r
            where r.list_id = l.id
              and (
                r.driver_id = auth.uid()
                or (r.status = 'open' and public.auth_role() = 'driver')
              )
          )
        )
    )
  );

create policy shop_list_items_party_read
  on public.shop_list_items for select to authenticated
  using (
    exists (
      select 1 from public.shop_lists l
      where l.id = list_id
        and (
          l.owner_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_runs r
            where r.list_id = l.id
              and (
                r.driver_id = auth.uid()
                or (r.status = 'open' and public.auth_role() = 'driver')
              )
          )
        )
    )
  );

create policy shop_catalogue_products_read
  on public.shop_catalogue_products for select to authenticated
  using (is_active);
create policy shop_run_partners_read
  on public.shop_run_partners for select to authenticated
  using (is_enabled);
create policy shop_catalogue_partner_products_read
  on public.shop_catalogue_partner_products for select to authenticated
  using (
    is_available
    and exists (
      select 1
      from public.shop_run_partners p
      join public.shop_catalogue_products c on c.id = catalogue_product_id
      where p.id = partner_id and p.is_enabled and c.is_active
    )
  );

create policy shop_runs_party_read
  on public.shop_runs for select to authenticated
  using (
    public.auth_role() = 'admin'
    or driver_id = auth.uid()
    or (status = 'open' and public.auth_role() = 'driver')
    or exists (
      select 1 from public.shop_lists l
      where l.id = list_id and l.owner_id = auth.uid()
    )
  );

create policy shop_run_carts_party_read
  on public.shop_run_carts for select to authenticated
  using (
    exists (
      select 1 from public.shop_runs r
      where r.id = run_id
        and (
          r.driver_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_lists l
            where l.id = r.list_id and l.owner_id = auth.uid()
          )
        )
    )
  );

create policy shop_run_cart_lines_party_read
  on public.shop_run_cart_lines for select to authenticated
  using (
    exists (
      select 1
      from public.shop_run_carts c
      join public.shop_runs r on r.id = c.run_id
      where c.id = cart_id
        and (
          r.driver_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_lists l
            where l.id = r.list_id and l.owner_id = auth.uid()
          )
        )
    )
  );

create policy shop_run_receipts_party_read
  on public.shop_run_receipts for select to authenticated
  using (
    exists (
      select 1 from public.shop_runs r
      where r.id = run_id
        and (
          r.driver_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_lists l
            where l.id = r.list_id and l.owner_id = auth.uid()
          )
        )
    )
  );

create policy shop_run_events_party_read
  on public.shop_run_events for select to authenticated
  using (
    exists (
      select 1 from public.shop_runs r
      where r.id = run_id
        and (
          r.driver_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_lists l
            where l.id = r.list_id and l.owner_id = auth.uid()
          )
        )
    )
  );

create policy shop_list_payment_attempts_party_read
  on public.shop_list_payment_attempts for select to authenticated
  using (
    public.auth_role() = 'admin'
    or exists (
      select 1 from public.shop_lists l
      where l.id = list_id and l.owner_id = auth.uid()
    )
  );

create policy payment_transactions_admin_read
  on public.payment_transactions for select to authenticated
  using (public.auth_role() = 'admin');
create policy refunds_shop_list_owner_read
  on public.refunds for select to authenticated
  using (
    exists (
      select 1 from public.shop_lists l
      where l.id = shop_list_id and l.owner_id = auth.uid()
    )
  );

revoke all on function public.shop_catalogue_search(text, integer)
  from public, anon, authenticated;
revoke all on function public.submit_shop_list(uuid, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.replace_shop_list_items(uuid, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.set_shop_list_groups(uuid, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.claim_shop_run(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.start_shop_run(uuid, uuid, public.shop_run_mode, uuid)
  from public, anon, authenticated;
revoke all on function public.complete_shop_run(uuid, uuid, integer)
  from public, anon, authenticated;
revoke all on function public.transition_shop_run(uuid, uuid, public.shop_run_status)
  from public, anon, authenticated;
revoke all on function public.decide_shop_list_alternative(uuid, uuid, boolean, bigint)
  from public, anon, authenticated;
revoke all on function public.pay_shop_list_with_wallet(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.refund_shop_list_wallet(uuid, uuid, bigint, text, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.guard_shop_item_mutation()
  from public, anon, authenticated;

grant execute on function public.shop_catalogue_search(text, integer) to service_role;
grant execute on function public.submit_shop_list(uuid, uuid, boolean) to service_role;
grant execute on function public.replace_shop_list_items(uuid, uuid, jsonb) to service_role;
grant execute on function public.set_shop_list_groups(uuid, uuid, jsonb) to service_role;
grant execute on function public.claim_shop_run(uuid, uuid) to service_role;
grant execute on function public.start_shop_run(uuid, uuid, public.shop_run_mode, uuid) to service_role;
grant execute on function public.complete_shop_run(uuid, uuid, integer) to service_role;
grant execute on function public.transition_shop_run(uuid, uuid, public.shop_run_status) to service_role;
grant execute on function public.decide_shop_list_alternative(uuid, uuid, boolean, bigint) to service_role;
grant execute on function public.pay_shop_list_with_wallet(uuid, uuid, uuid) to service_role;
grant execute on function public.refund_shop_list_wallet(uuid, uuid, bigint, text, uuid, uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('shop-list-uploads', 'shop-list-uploads', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('shop-run-photos', 'shop-run-photos', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp']),
  ('shop-catalogue-images', 'shop-catalogue-images', true, 5242880,
   array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

update storage.buckets
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'shop-catalogue-images';

create policy shop_list_uploads_owner_admin_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'shop-list-uploads'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.auth_role() = 'admin'
    )
  );

create policy shop_list_uploads_owner_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'shop-list-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy shop_run_photos_party_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'shop-run-photos'
    and exists (
      select 1 from public.shop_runs r
      where r.id::text = (storage.foldername(name))[1]
        and (
          r.driver_id = auth.uid()
          or public.auth_role() = 'admin'
          or exists (
            select 1 from public.shop_lists l
            where l.id = r.list_id and l.owner_id = auth.uid()
          )
        )
    )
  );

create policy shop_catalogue_images_public_read
  on storage.objects for select
  using (bucket_id = 'shop-catalogue-images');
