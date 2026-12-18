create table public.local_market_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  unit_options text[] not null default array['each', 'per kg']::text[],
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint local_market_category_units_check check (
    cardinality(unit_options) > 0 and unit_options <@ array['each', 'per kg']::text[]
  )
);

update public.categories
set name = 'Fresh from local markets'
where slug = 'local-markets';

insert into public.local_market_categories (id, name, slug, display_order)
select id, name, slug, sort_order
from public.categories
where slug like 'local-market-%'
  and slug not in ('local-market-vegetables', 'local-market-fruit')
on conflict (slug) do update
set name = excluded.name, display_order = excluded.display_order;

create table public.local_market_listings (
  id uuid primary key default gen_random_uuid(),
  seller_vendor_id uuid not null references public.vendors(id) on delete cascade,
  category_id uuid not null references public.local_market_categories(id),
  listing_type text not null check (listing_type in ('single', 'weight', 'pieces')),
  unit text check (unit in ('each', 'per kg')),
  weight_value numeric(10, 3),
  weight_unit text check (weight_unit in ('g', 'kg')),
  pieces integer,
  packing text not null check (packing in ('loose', 'sack', 'plastic_bucket', 'black_plastic_bag', 'clear_plastic_bag', 'other')),
  packing_other_text text,
  price_cents integer not null check (price_cents > 0),
  stock_qty integer not null default 0 check (stock_qty between 0 and 10000),
  photo_path text not null,
  status text not null default 'pending_review' check (status in ('draft', 'pending_review', 'approved', 'rejected', 'paused')),
  rejection_reason text,
  rejected_photo_path text,
  last_stock_update_at timestamptz not null default now(),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint local_market_listing_shape_check check (
    (listing_type = 'single' and unit is not null and weight_value is null and weight_unit is null and pieces is null)
    or (listing_type = 'weight' and unit is null and weight_value is not null and weight_value > 0 and weight_unit is not null and pieces is null)
    or (listing_type = 'pieces' and unit is null and weight_value is null and weight_unit is null and pieces is not null and pieces > 0)
  ),
  constraint local_market_packing_other_check check (
    (packing = 'other' and nullif(btrim(packing_other_text), '') is not null)
    or (packing <> 'other' and packing_other_text is null)
  )
);

create index local_market_listings_public_idx
  on public.local_market_listings (category_id, price_cents)
  where status = 'approved' and is_available and stock_qty > 0;
create index local_market_listings_seller_idx
  on public.local_market_listings (seller_vendor_id, updated_at desc);

create view public.local_market_listings_public
with (security_barrier = true)
as
select
  l.id,
  l.category_id,
  c.name as category_name,
  c.display_order as category_display_order,
  l.listing_type,
  l.unit,
  l.weight_value,
  l.weight_unit,
  l.pieces,
  l.packing,
  l.packing_other_text,
  l.price_cents,
  l.stock_qty,
  l.last_stock_update_at
from public.local_market_listings l
join public.local_market_categories c on c.id = l.category_id and c.is_active
join public.vendors v on v.id = l.seller_vendor_id
where l.status = 'approved'
  and l.is_available
  and l.stock_qty > 0
  and l.last_stock_update_at >= now() - interval '24 hours'
  and v.status in ('active', 'proxy_approved')
  and v.is_store_active;
revoke all on public.local_market_listings_public from public;
grant select on public.local_market_listings_public to anon, authenticated, service_role;

create table public.local_market_requests (
  id uuid primary key default gen_random_uuid(),
  seller_vendor_id uuid not null references public.vendors(id) on delete cascade,
  requested_name text not null check (char_length(btrim(requested_name)) between 2 and 60),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
create index local_market_requests_pending_idx
  on public.local_market_requests (created_at desc) where status = 'pending';

alter table public.products
  add column if not exists local_market_listing_id uuid
    references public.local_market_listings(id) on delete set null;
create unique index if not exists products_local_market_listing_unique
  on public.products (local_market_listing_id) where local_market_listing_id is not null;

insert into public.local_market_listings (
  id, seller_vendor_id, category_id, listing_type, unit, weight_value, weight_unit,
  pieces, packing, packing_other_text, price_cents, stock_qty, photo_path,
  status, last_stock_update_at, is_available, created_at, updated_at
)
select
  p.id,
  p.vendor_id,
  c.id,
  case p.market_bundle_type when 'weight' then 'weight' when 'count' then 'pieces' else 'single' end,
  case when p.market_bundle_type = 'single' then 'each' else null end,
  case when p.market_bundle_type = 'weight' then p.market_bundle_value else null end,
  case when p.market_bundle_type = 'weight' then p.market_bundle_unit else null end,
  case when p.market_bundle_type = 'count' then p.market_bundle_value::integer else null end,
  case when p.market_bundle_type = 'count' then 'other' else 'loose' end,
  case when p.market_bundle_type = 'count' then 'Existing market bundle' else null end,
  p.price_cents,
  case when p.track_stock then coalesce(p.stock_count, 0) else 0 end,
  image.path,
  'pending_review',
  coalesce(p.updated_at, p.created_at),
  false,
  p.created_at,
  now()
from public.products p
join public.categories legacy_category on legacy_category.id = p.local_market_category_id
join public.local_market_categories c on c.slug = legacy_category.slug
join lateral (
  select pi.path from public.product_images pi
  where pi.product_id = p.id order by pi.sort_order limit 1
) image on true
where p.local_market_category_id is not null
  and p.market_bundle_type in ('single', 'weight', 'count')
  and not exists (select 1 from public.local_market_listings l where l.id = p.id)
on conflict (id) do nothing;

update public.products p
set local_market_listing_id = p.id,
    is_available = false,
    updated_at = now()
from public.local_market_listings l
where l.id = p.id and p.local_market_category_id is not null;

alter table public.local_market_categories enable row level security;
alter table public.local_market_listings enable row level security;
alter table public.local_market_requests enable row level security;

create policy local_market_categories_public_read
  on public.local_market_categories for select using (is_active or public.auth_role() = 'admin');
create policy local_market_categories_admin_read
  on public.local_market_categories for select using (public.auth_role() = 'admin');
create policy local_market_listings_admin_read
  on public.local_market_listings for select using (public.auth_role() = 'admin');
create policy local_market_listings_seller_read
  on public.local_market_listings for select using (seller_vendor_id = public.my_vendor_id());
create policy local_market_listings_seller_insert
  on public.local_market_listings for insert
  with check (seller_vendor_id = public.my_vendor_id());
create policy local_market_listings_seller_update
  on public.local_market_listings for update
  using (seller_vendor_id = public.my_vendor_id())
  with check (seller_vendor_id = public.my_vendor_id());
create policy local_market_requests_seller_read
  on public.local_market_requests for select using (seller_vendor_id = public.my_vendor_id());
create policy local_market_requests_seller_insert
  on public.local_market_requests for insert with check (seller_vendor_id = public.my_vendor_id());
create policy local_market_requests_admin_read
  on public.local_market_requests for select using (public.auth_role() = 'admin');

create or replace function public.guard_local_market_seller_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or public.auth_role() <> 'vendor' then return new; end if;
  if tg_op = 'INSERT' then
    if new.seller_vendor_id <> public.my_vendor_id() then raise exception 'seller_mismatch'; end if;
    new.status := 'pending_review';
    new.rejection_reason := null;
    new.rejected_photo_path := null;
    new.is_available := true;
    return new;
  end if;
  if old.seller_vendor_id <> public.my_vendor_id() or new.seller_vendor_id <> old.seller_vendor_id then
    raise exception 'seller_mismatch';
  end if;
  if new.status <> old.status
    or new.rejection_reason is distinct from old.rejection_reason
    or new.rejected_photo_path is distinct from old.rejected_photo_path then
    raise exception 'moderation_fields_are_admin_only';
  end if;
  if new.photo_path is distinct from old.photo_path then
    new.status := 'pending_review';
    new.rejection_reason := null;
    new.rejected_photo_path := null;
  end if;
  return new;
end
$$;
create trigger local_market_listing_seller_write_guard
  before insert or update on public.local_market_listings
  for each row execute function public.guard_local_market_seller_write();

create or replace function public.save_local_market_listing(
  p_listing_id uuid,
  p_vendor_id uuid,
  p_category_id uuid,
  p_listing_type text,
  p_unit text,
  p_weight_value numeric,
  p_weight_unit text,
  p_pieces integer,
  p_packing text,
  p_packing_other_text text,
  p_price_cents integer,
  p_stock_qty numeric,
  p_photo_path text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := coalesce(p_listing_id, gen_random_uuid());
  v_listing public.local_market_listings%rowtype;
  v_name text;
  v_product_name text;
  v_description text;
  v_status text;
  v_stock_units integer;
  v_unit_price integer;
begin
  perform set_config('app.local_market_listing_save', 'true', true);
  if p_listing_id is not null then
    select * into v_listing from public.local_market_listings
    where id = p_listing_id and seller_vendor_id = p_vendor_id for update;
    if not found then raise exception 'listing_not_found'; end if;
  end if;
  if not exists (
    select 1 from public.local_market_categories
    where id = p_category_id and is_active
  ) then raise exception 'category_unavailable'; end if;
  if nullif(btrim(p_photo_path), '') is null then raise exception 'photo_required'; end if;
  if p_stock_qty < 0
    or (p_listing_type = 'single' and p_unit = 'per kg'
      and (p_stock_qty > 5000 or p_stock_qty * 2 <> trunc(p_stock_qty * 2)))
    or (not (p_listing_type = 'single' and p_unit = 'per kg')
      and p_stock_qty <> trunc(p_stock_qty)) then
    raise exception 'invalid_stock_quantity';
  end if;

  select name into v_name from public.local_market_categories where id = p_category_id;
  if p_listing_id is null or p_photo_path is distinct from v_listing.photo_path then
    v_status := 'pending_review';
  else
    v_status := v_listing.status;
  end if;
  v_stock_units := (p_stock_qty * case when p_listing_type = 'single' and p_unit = 'per kg' then 2 else 1 end)::integer;
  v_unit_price := case when p_listing_type = 'single' and p_unit = 'per kg'
    then greatest(1, round(p_price_cents / 2.0)::integer)
    else p_price_cents end;
  v_product_name := v_name || ' · ' || case
    when p_listing_type = 'single' and p_unit = 'per kg' then '0.5 kg'
    when p_listing_type = 'single' then p_unit
    when p_listing_type = 'weight' then p_weight_value::text || ' ' || p_weight_unit
    else p_pieces::text || ' pieces'
  end;
  v_description := case
    when p_listing_type = 'weight' then p_weight_value::text || ' ' || p_weight_unit
    when p_listing_type = 'single' and p_unit = 'per kg' then '0.5 kg, priced per kg'
    when p_listing_type = 'single' then p_unit
    when p_packing = 'other' then 'A ' || btrim(p_packing_other_text) || ' pack of ' || lower(v_name) || ', ' || p_pieces::text || ' inside'
    when p_packing = 'loose' then p_pieces::text || ' ' || lower(v_name)
    else 'A ' || replace(p_packing, '_', ' ') || ' of ' || lower(v_name) || ', ' || p_pieces::text || ' inside'
  end;

  insert into public.local_market_listings (
    id, seller_vendor_id, category_id, listing_type, unit, weight_value, weight_unit,
    pieces, packing, packing_other_text, price_cents, stock_qty, photo_path,
    status, rejection_reason, rejected_photo_path, last_stock_update_at,
    is_available, updated_at
  ) values (
    v_id, p_vendor_id, p_category_id, p_listing_type, p_unit, p_weight_value,
    p_weight_unit, p_pieces, p_packing, nullif(btrim(p_packing_other_text), ''),
    p_price_cents, v_stock_units, p_photo_path, v_status,
    case when p_photo_path is distinct from v_listing.photo_path then null else v_listing.rejection_reason end,
    case when p_photo_path is distinct from v_listing.photo_path then null else v_listing.rejected_photo_path end,
    now(), true, now()
  )
  on conflict (id) do update set
    category_id = excluded.category_id,
    listing_type = excluded.listing_type,
    unit = excluded.unit,
    weight_value = excluded.weight_value,
    weight_unit = excluded.weight_unit,
    pieces = excluded.pieces,
    packing = excluded.packing,
    packing_other_text = excluded.packing_other_text,
    price_cents = excluded.price_cents,
    stock_qty = excluded.stock_qty,
    photo_path = excluded.photo_path,
    status = excluded.status,
    rejection_reason = excluded.rejection_reason,
    rejected_photo_path = excluded.rejected_photo_path,
    last_stock_update_at = now(),
    is_available = true,
    updated_at = now();

  insert into public.products (
    id, vendor_id, name, description, menu_category, price_cents,
    is_available, ready_now, track_stock, stock_count, available_for_delivery,
    available_for_collection, local_market_listing_id
  ) values (
    v_id, p_vendor_id, v_product_name, v_description, 'Fresh from local markets', v_unit_price,
    v_status = 'approved' and p_stock_qty > 0, true, true, v_stock_units, true,
    true, v_id
  )
  on conflict (id) do update set
    name = excluded.name,
    description = excluded.description,
    menu_category = excluded.menu_category,
    price_cents = excluded.price_cents,
    is_available = excluded.is_available,
    track_stock = true,
    stock_count = excluded.stock_count,
    available_for_delivery = true,
    available_for_collection = true,
    local_market_listing_id = excluded.local_market_listing_id,
    deleted_at = null,
    updated_at = now()
  where public.products.vendor_id = p_vendor_id;

  delete from public.product_images where product_id = v_id;
  insert into public.product_images (product_id, path, sort_order)
  values (v_id, p_photo_path, 0);
  return v_id;
end
$$;

create or replace function public.sync_local_market_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.local_market_listing_id is not null
    and new.stock_count is distinct from old.stock_count
    and new.stock_count < old.stock_count
    and current_setting('app.local_market_listing_save', true) is distinct from 'true'
    and not exists (
      select 1 from public.local_market_listings
      where id = new.local_market_listing_id
        and status = 'approved'
        and is_available
        and last_stock_update_at >= now() - interval '24 hours'
        and stock_qty >= old.stock_count - new.stock_count
    ) then
    raise exception 'unavailable:%', new.id;
  end if;
  if new.local_market_listing_id is not null and new.track_stock and new.stock_count is distinct from old.stock_count then
    update public.local_market_listings
    set stock_qty = new.stock_count,
    updated_at = now()
    where id = new.local_market_listing_id;
  end if;
  return new;
end
$$;
create trigger products_sync_local_market_stock
  after update of stock_count on public.products
  for each row execute function public.sync_local_market_stock();

create or replace function public.review_local_market_listing(
  p_actor uuid,
  p_listing_id uuid,
  p_action text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_listing public.local_market_listings%rowtype;
  v_status text;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if p_action not in ('approve', 'reject', 'pause') then raise exception 'invalid_action'; end if;
  if p_action in ('reject', 'pause') and nullif(btrim(p_reason), '') is null then
    raise exception 'reason_required';
  end if;
  select * into v_listing from public.local_market_listings where id = p_listing_id for update;
  if not found then raise exception 'listing_not_found'; end if;
  if p_action = 'approve' and v_listing.rejected_photo_path = v_listing.photo_path then
    raise exception 'new_photo_required';
  end if;
  v_status := case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'paused' end;
  update public.local_market_listings
  set status = v_status,
      rejection_reason = case when p_action = 'reject' then btrim(p_reason) else null end,
      rejected_photo_path = case when p_action = 'reject' then photo_path else rejected_photo_path end,
      is_available = p_action = 'approve',
      updated_at = now()
  where id = p_listing_id;
  update public.products
  set is_available = p_action = 'approve' and v_listing.stock_qty > 0
      and v_listing.last_stock_update_at >= now() - interval '24 hours',
      updated_at = now()
  where local_market_listing_id = p_listing_id;
  insert into public.admin_audit (actor_id, action, target, details)
  values (p_actor, 'local_market_listing_' || p_action, p_listing_id::text,
    jsonb_build_object('reason', nullif(btrim(p_reason), ''), 'seller_vendor_id', v_listing.seller_vendor_id));
end
$$;

create or replace function public.admin_create_local_market_category(
  p_actor uuid,
  p_name text,
  p_slug text,
  p_unit_options text[],
  p_request_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_category_id uuid;
  v_request public.local_market_requests%rowtype;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if p_request_id is not null then
    select * into v_request from public.local_market_requests
    where id = p_request_id and status = 'pending' for update;
    if not found then raise exception 'request_not_found'; end if;
    if lower(btrim(v_request.requested_name)) <> lower(btrim(p_name)) then
      raise exception 'request_name_mismatch';
    end if;
  end if;
  insert into public.local_market_categories (name, slug, unit_options)
  values (btrim(p_name), p_slug, p_unit_options)
  returning id into v_category_id;
  if p_request_id is not null then
    update public.local_market_requests set status = 'approved' where id = p_request_id;
  end if;
  insert into public.admin_audit (actor_id, action, target, details)
  values (p_actor, 'local_market_category_created', v_category_id::text,
    jsonb_build_object('name', btrim(p_name), 'unit_options', p_unit_options, 'request_id', p_request_id));
  return v_category_id;
end
$$;

create or replace function public.admin_review_local_market_request(
  p_actor uuid,
  p_request_id uuid,
  p_decision text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.local_market_requests%rowtype;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid_decision'; end if;
  if p_decision = 'rejected' and nullif(btrim(p_reason), '') is null then raise exception 'reason_required'; end if;
  update public.local_market_requests set status = p_decision
  where id = p_request_id and status = 'pending'
  returning * into v_request;
  if not found then raise exception 'request_not_found'; end if;
  insert into public.admin_audit (actor_id, action, target, details)
  values (p_actor, 'local_market_category_request_' || p_decision, p_request_id::text,
    jsonb_build_object('reason', nullif(btrim(p_reason), ''), 'requested_name', v_request.requested_name, 'seller_vendor_id', v_request.seller_vendor_id));
end
$$;

create or replace function public.admin_set_local_market_category_active(
  p_actor uuid,
  p_category_id uuid,
  p_is_active boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'reason_required'; end if;
  update public.local_market_categories set is_active = p_is_active
  where id = p_category_id returning name into v_name;
  if not found then raise exception 'category_not_found'; end if;
  insert into public.admin_audit (actor_id, action, target, details)
  values (
    p_actor,
    case when p_is_active then 'local_market_category_activated' else 'local_market_category_deactivated' end,
    p_category_id::text,
    jsonb_build_object('reason', btrim(p_reason), 'name', v_name)
  );
end
$$;

revoke all on function public.save_local_market_listing(uuid, uuid, uuid, text, text, numeric, text, integer, text, text, integer, numeric, text) from public, anon, authenticated;
grant execute on function public.save_local_market_listing(uuid, uuid, uuid, text, text, numeric, text, integer, text, text, integer, numeric, text) to service_role;
revoke all on function public.review_local_market_listing(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_local_market_listing(uuid, uuid, text, text) to service_role;
revoke all on function public.admin_create_local_market_category(uuid, text, text, text[], uuid) from public, anon, authenticated;
grant execute on function public.admin_create_local_market_category(uuid, text, text, text[], uuid) to service_role;
revoke all on function public.admin_review_local_market_request(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_review_local_market_request(uuid, uuid, text, text) to service_role;
revoke all on function public.admin_set_local_market_category_active(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_local_market_category_active(uuid, uuid, boolean, text) to service_role;
