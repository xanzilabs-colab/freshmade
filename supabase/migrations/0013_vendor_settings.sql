create or replace function save_vendor_hours(p_vendor uuid, p_hours jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) not between 1 and 7 then
    raise exception 'invalid_hours';
  end if;
  delete from vendor_hours where vendor_id = p_vendor;
  insert into vendor_hours(vendor_id, dow, open_time, close_time)
  select p_vendor, (item->>'dow')::smallint, (item->>'open_time')::time, (item->>'close_time')::time
  from jsonb_array_elements(p_hours) as entries(item);
end;
$$;
revoke all on function save_vendor_hours(uuid, jsonb) from public, anon, authenticated;
grant execute on function save_vendor_hours(uuid, jsonb) to service_role;

create or replace function save_vendor_location(
  p_vendor uuid, p_lat double precision, p_lng double precision,
  p_landmark text, p_area text, p_actor uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_location geography(point,4326);
  v_approx geography(point,4326);
  v_old_lat double precision;
  v_old_lng double precision;
begin
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'invalid_location'; end if;
  if length(trim(coalesce(p_landmark, ''))) not between 2 and 200 then raise exception 'invalid_landmark'; end if;
  if length(trim(coalesce(p_area, ''))) not between 2 and 60 then raise exception 'invalid_area'; end if;
  if not exists (select 1 from vendors where id = p_vendor) then raise exception 'vendor_not_found'; end if;

  select lat, lng into v_old_lat, v_old_lng from vendor_pin_v where vendor_id = p_vendor;
  v_location := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  v_approx := st_project(v_location, 200 + random() * 200, random() * 2 * pi());

  insert into vendor_private(vendor_id, location, approx_location, location_accuracy_m, location_source, landmark_note, location_confirmed_at)
  values (p_vendor, v_location, v_approx, 10, 'app_pin', trim(p_landmark), now())
  on conflict (vendor_id) do update set
    location = excluded.location,
    approx_location = excluded.approx_location,
    location_accuracy_m = excluded.location_accuracy_m,
    location_source = excluded.location_source,
    landmark_note = excluded.landmark_note,
    location_confirmed_at = excluded.location_confirmed_at;

  update vendors set public_area_label = trim(p_area) where id = p_vendor;
  insert into vendor_location_audit(vendor_id, actor_id, old_lat, old_lng, new_lat, new_lng)
  values (p_vendor, p_actor, v_old_lat, v_old_lng, p_lat, p_lng);
end;
$$;
revoke all on function save_vendor_location(uuid, double precision, double precision, text, text, uuid) from public, anon, authenticated;
grant execute on function save_vendor_location(uuid, double precision, double precision, text, text, uuid) to service_role;

create or replace function submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from vendors v
    join vendor_private vp on vp.vendor_id = v.id
    where v.id = p_vendor and v.status = 'draft'
      and vp.location_confirmed_at is not null
      and vp.bank_name is not null and vp.account_holder is not null
      and vp.account_number_enc is not null and vp.branch_code is not null
  ) or not exists (
    select 1 from vendor_hours where vendor_id = p_vendor
  ) or not exists (
    select 1 from products p join product_images pi on pi.product_id = p.id
    where p.vendor_id = p_vendor and p.deleted_at is null and p.is_available
  ) then
    raise exception 'setup_incomplete';
  end if;

  update vendors set status = 'pending_review', is_checked_in = false where id = p_vendor and status = 'draft';
  if not found then raise exception 'vendor_not_draft'; end if;
  insert into admin_audit(actor_id, action, target, details)
  values (p_actor, 'vendor_submit_for_review', p_vendor::text, '{}'::jsonb);
end;
$$;
revoke all on function submit_vendor_for_review(uuid, uuid) from public, anon, authenticated;
grant execute on function submit_vendor_for_review(uuid, uuid) to service_role;
