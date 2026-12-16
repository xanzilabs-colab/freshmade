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
  v_limit := 10;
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
