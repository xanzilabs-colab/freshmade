create or replace function public.increment_ad_campaign_tracking(p_campaign uuid, p_column text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer;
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
