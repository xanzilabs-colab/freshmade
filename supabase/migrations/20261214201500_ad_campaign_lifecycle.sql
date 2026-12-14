alter table public.ad_campaigns
  add column if not exists moderation_note text;

alter table public.ad_campaigns
  drop constraint if exists ad_campaigns_status_check;

alter table public.ad_campaigns
  add constraint ad_campaigns_status_check
  check (status in ('pending_payment', 'pending_review', 'active', 'paused', 'expired', 'rejected', 'removed'));

create or replace function public.activate_paid_ad_campaign(p_campaign_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.ad_campaigns;
  v_started_at timestamptz;
begin
  select * into v_campaign
  from public.ad_campaigns
  where id = p_campaign_id
  for update;
  if not found then raise exception 'ad_campaign_not_found'; end if;
  if v_campaign.payment_method <> 'paystack' then
    raise exception 'invalid_ad_campaign_payment_method';
  end if;

  if v_campaign.payment_status = 'paid' then
    return v_campaign.status;
  end if;
  if v_campaign.payment_status <> 'unpaid'
    or (v_campaign.status <> 'pending_payment'
      and not (
        v_campaign.status = 'rejected'
        and v_campaign.rejection_reason in ('Payment failed.', 'Payment checkout could not be started.')
      )) then
    return v_campaign.status;
  end if;

  v_started_at := now();
  update public.ad_campaigns
  set payment_status = 'paid',
      status = 'active',
      approved_at = v_started_at,
      starts_at = v_started_at,
      expires_at = v_started_at + make_interval(hours => v_campaign.duration_hours)
  where id = v_campaign.id;

  return 'active';
end;
$$;

revoke all on function public.activate_paid_ad_campaign(uuid) from public, anon, authenticated;
grant execute on function public.activate_paid_ad_campaign(uuid) to service_role;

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
  v_started_at timestamptz;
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
  v_started_at := now();

  insert into public.ad_campaigns(
    merchant_id, placement, template_type, duration_code, duration_hours, price,
    headline, subtext, cta_label, image_url, accent_color, target_type,
    target_item_id, category_slug, payment_method, payment_status, status,
    approved_at, starts_at, expires_at
  ) values (
    p_merchant, p_placement, p_template_type, p_duration_code, v_hours, v_price,
    p_headline, p_subtext, coalesce(nullif(trim(p_cta_label), ''), 'Order Now'),
    p_image_url, coalesce(nullif(trim(p_accent_color), ''), '#FF5722'),
    p_target_type, p_target_item_id, p_category_slug,
    'earnings_balance', 'paid', 'active', v_started_at, v_started_at,
    v_started_at + make_interval(hours => v_hours)
  ) returning * into v_campaign;
  return v_campaign;
end;
$$;

revoke all on function public.purchase_ad_with_earnings(uuid,text,text,text,text,text,text,text,text,text,uuid,text) from public, anon, authenticated;
grant execute on function public.purchase_ad_with_earnings(uuid,text,text,text,text,text,text,text,text,text,uuid,text) to service_role;
