create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.vendors(id) on delete cascade,
  placement text not null check (placement in ('hero_carousel', 'mid_banner', 'thin_strip', 'sponsored_listing')),
  template_type text not null check (template_type in ('full_hero', 'two_liner', 'single_hook', 'store_card')),
  duration_code text not null check (duration_code in ('24h', '48h', '72h', '7d')),
  duration_hours integer not null check (duration_hours in (24, 48, 72, 168)),
  price numeric(10,2) not null check (price > 0),
  headline text,
  subtext text,
  cta_label text not null default 'Order Now',
  image_url text,
  accent_color text not null default '#FF5722',
  target_type text not null default 'store' check (target_type in ('store', 'menu_item')),
  target_item_id uuid references public.products(id) on delete set null,
  category_slug text,
  payment_method text not null check (payment_method in ('earnings_balance', 'paystack', 'manual_eft_cash')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'refunded')),
  paystack_reference text,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'pending_review', 'active', 'expired', 'rejected')),
  rejection_reason text,
  impressions_count integer not null default 0 check (impressions_count >= 0),
  clicks_count integer not null default 0 check (clicks_count >= 0),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  starts_at timestamptz,
  expires_at timestamptz,
  check (
    (placement = 'sponsored_listing' and template_type = 'store_card')
    or (placement <> 'sponsored_listing' and template_type <> 'store_card')
  ),
  check (
    (target_type = 'store' and target_item_id is null)
    or (target_type = 'menu_item' and target_item_id is not null)
  ),
  check (
    (duration_code = '24h' and duration_hours = 24)
    or (duration_code = '48h' and duration_hours = 48)
    or (duration_code = '72h' and duration_hours = 72)
    or (duration_code = '7d' and duration_hours = 168)
  )
);

create unique index if not exists ad_campaigns_paystack_reference_idx
  on public.ad_campaigns(paystack_reference)
  where paystack_reference is not null;
create index if not exists ad_campaigns_active_placement_idx
  on public.ad_campaigns(placement, status, starts_at, expires_at);
create index if not exists ad_campaigns_merchant_created_idx
  on public.ad_campaigns(merchant_id, created_at desc);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-campaign-images', 'ad-campaign-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.ad_campaign_price(p_placement text, p_duration text)
returns numeric(10,2)
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_placement
    when 'hero_carousel' then 90
    when 'mid_banner' then 60
    when 'thin_strip' then 35
    when 'sponsored_listing' then 45
    else null
  end * case p_duration
    when '24h' then 1.0
    when '48h' then 1.8
    when '72h' then 2.5
    when '7d' then 5.0
    else null
  end if;
$$;

create or replace function public.enforce_ad_campaign_slots()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_limit integer;
  v_count integer;
begin
  if new.status <> 'active' then return new; end if;
  v_limit := case new.placement
    when 'hero_carousel' then 5
    when 'mid_banner' then 4
    when 'thin_strip' then 4
    when 'sponsored_listing' then 3
    else 0
  end if;
  if new.placement = 'sponsored_listing' then
    select count(*) into v_count
    from public.ad_campaigns
    where status = 'active'
      and placement = 'sponsored_listing'
      and category_slug is not distinct from new.category_slug
      and id <> new.id;
  else
    select count(*) into v_count
    from public.ad_campaigns
    where status = 'active'
      and placement = new.placement
      and id <> new.id;
  end if;
  if v_count >= v_limit then raise exception 'ad_slot_limit_reached'; end if;
  return new;
end;
$$;

drop trigger if exists ad_campaigns_enforce_slots on public.ad_campaigns;
create trigger ad_campaigns_enforce_slots
  before insert or update of status, placement, category_slug
  on public.ad_campaigns
  for each row execute function public.enforce_ad_campaign_slots();

create or replace function public.payout_available_for_request(p_user_id uuid, p_user_role text)
returns numeric(10,2)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_earnings numeric(10,2);
  v_reserved numeric(10,2);
  v_ad_spend numeric(10,2);
  v_debt numeric(10,2) := 0;
begin
  if p_user_role not in ('vendor', 'driver') then raise exception 'invalid_user_role'; end if;
  if p_user_role = 'vendor' then
    select coalesce(sum(o.food_subtotal), 0) into v_earnings
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
    where v.owner_id = p_user_id
      and o.status::text in ('delivered', 'collected')
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id and g.payment_status::text in ('paid', 'partially_refunded')
      );
  else
    select coalesce(sum(o.delivery_fee), 0) into v_earnings
    from public.orders o
    where o.driver_id = p_user_id
      and o.status::text = 'delivered'
      and exists (
        select 1 from public.checkout_groups g
        where g.id = o.group_id and g.payment_status::text in ('paid', 'partially_refunded')
      );
    select coalesce(unremitted_cash_debt, 0) into v_debt
    from public.driver_profiles where user_id = p_user_id;
  end if;

  select coalesce(sum(pr.amount), 0) into v_reserved
  from public.payout_requests pr
  where pr.user_id = p_user_id and pr.user_role = p_user_role
    and pr.status in ('pending', 'approved', 'completed');

  if p_user_role = 'vendor' then
    select coalesce(sum(c.price), 0) into v_ad_spend
    from public.ad_campaigns c
    join public.vendors v on v.id = c.merchant_id
    where v.owner_id = p_user_id
      and c.payment_method = 'earnings_balance'
      and c.payment_status = 'paid'
      and c.status <> 'rejected';
  else
    v_ad_spend := 0;
  end if;
  return greatest(0, v_earnings - v_reserved - v_ad_spend - v_debt);
end;
$$;

revoke all on function public.payout_available_for_request(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_available_for_request(uuid, text) to service_role;

create or replace function public.purchase_ad_with_earnings(
  p_merchant uuid,
  p_placement text,
  p_template_type text,
  p_duration_code text,
  p_headline text,
  p_subtext text,
  p_cta_label text,
  p_image_url text,
  p_accent_color text,
  p_target_type text,
  p_target_item_id uuid,
  p_category_slug text
)
returns public.ad_campaigns
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_available numeric(10,2);
  v_price numeric(10,2);
  v_hours integer;
  v_campaign public.ad_campaigns;
begin
  select owner_id into v_owner
  from public.vendors
  where id = p_merchant
  for update;
  if not found then raise exception 'merchant_not_found'; end if;
  v_price := public.ad_campaign_price(p_placement, p_duration_code);
  if v_price is null then raise exception 'invalid_campaign'; end if;
  v_hours := case p_duration_code when '24h' then 24 when '48h' then 48 when '72h' then 72 when '7d' then 168 end;
  v_available := public.payout_available_for_request(v_owner, 'vendor');
  if v_price > v_available then raise exception 'insufficient_available_earnings'; end if;

  insert into public.ad_campaigns(
    merchant_id, placement, template_type, duration_code, duration_hours, price,
    headline, subtext, cta_label, image_url, accent_color, target_type,
    target_item_id, category_slug, payment_method, payment_status, status
  ) values (
    p_merchant, p_placement, p_template_type, p_duration_code, v_hours, v_price,
    p_headline, p_subtext, coalesce(nullif(trim(p_cta_label), ''), 'Order Now'),
    p_image_url, coalesce(nullif(trim(p_accent_color), ''), '#FF5722'),
    p_target_type, p_target_item_id, p_category_slug,
    'earnings_balance', 'paid', 'pending_review'
  ) returning * into v_campaign;
  return v_campaign;
end;
$$;

revoke all on function public.purchase_ad_with_earnings(uuid,text,text,text,text,text,text,text,text,text,uuid,text) from public, anon, authenticated;
grant execute on function public.purchase_ad_with_earnings(uuid,text,text,text,text,text,text,text,text,text,uuid,text) to service_role;

create or replace function public.expire_ended_campaigns()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer;
begin
  update public.ad_campaigns
  set status = 'expired'
  where status = 'active' and expires_at <= now();
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.expire_ended_campaigns() from public, anon, authenticated;
grant execute on function public.expire_ended_campaigns() to service_role;

create or replace function public.increment_ad_campaign_tracking(p_campaign uuid, p_column text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated boolean;
begin
  if p_column not in ('impressions_count', 'clicks_count') then
    raise exception 'invalid_tracking_column';
  end if;
  update public.ad_campaigns
  set impressions_count = case when p_column = 'impressions_count' then impressions_count + 1 else impressions_count end,
      clicks_count = case when p_column = 'clicks_count' then clicks_count + 1 else clicks_count end
  where id = p_campaign
    and status = 'active'
    and starts_at <= now()
    and expires_at > now();
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.increment_ad_campaign_tracking(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_ad_campaign_tracking(uuid, text) to service_role;

alter table public.ad_campaigns enable row level security;
revoke all on public.ad_campaigns from public, anon, authenticated;
grant select on public.ad_campaigns to anon, authenticated;
grant select, insert, update on public.ad_campaigns to service_role;

drop policy if exists ad_campaigns_public_active on public.ad_campaigns;
create policy ad_campaigns_public_active
  on public.ad_campaigns for select
  to anon, authenticated
  using (status = 'active' and starts_at <= now() and expires_at > now());

drop policy if exists ad_campaigns_merchant_manage on public.ad_campaigns;
create policy ad_campaigns_merchant_manage
  on public.ad_campaigns for all
  to authenticated
  using (
    merchant_id in (select id from public.vendors where owner_id = auth.uid())
  )
  with check (
    merchant_id in (select id from public.vendors where owner_id = auth.uid())
  );

drop policy if exists ad_campaigns_admin_all on public.ad_campaigns;
create policy ad_campaigns_admin_all
  on public.ad_campaigns for all
  to authenticated
  using (public.auth_role() = 'admin')
  with check (public.auth_role() = 'admin');
