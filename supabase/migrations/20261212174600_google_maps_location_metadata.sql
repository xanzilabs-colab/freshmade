alter table public.customer_addresses
  add column typed_address_line text,
  add column formatted_address text,
  add column google_place_id text,
  add column location_accuracy_m integer
    check (location_accuracy_m is null or location_accuracy_m >= 0),
  add column location_source text
    check (location_source is null or location_source in ('search', 'gps', 'map_pin'));

alter table public.vendor_private
  add column google_place_id text,
  add column location_capture_source text
    check (location_capture_source is null or location_capture_source in ('search', 'gps', 'map_pin'));

create or replace view public.customer_address_details
with (security_invoker = true) as
select id, customer_id, label, landmark, note, is_default, created_at,
       st_y(location::geometry) as lat,
       st_x(location::geometry) as lng,
       typed_address_line, formatted_address, google_place_id,
       location_accuracy_m, location_source
from public.customer_addresses;

create or replace view public.vendor_pin_v as
select vendor_id,
       st_y(location::geometry) as lat,
       st_x(location::geometry) as lng,
       landmark_note,
       entrance_photo_path,
       location_confirmed_at,
       case when operation_area is null then null else jsonb_build_object(
         'south', st_ymin(box3d(operation_area::geometry)),
         'west', st_xmin(box3d(operation_area::geometry)),
         'north', st_ymax(box3d(operation_area::geometry)),
         'east', st_xmax(box3d(operation_area::geometry))
       ) end as area_bounds,
       google_place_id,
       location_accuracy_m,
       location_capture_source
from public.vendor_private
where location is not null;

create or replace function public.save_customer_address(
  p_customer uuid,
  p_id uuid,
  p_label text,
  p_lat double precision,
  p_lng double precision,
  p_landmark text,
  p_note text,
  p_is_default boolean,
  p_typed_address_line text,
  p_formatted_address text,
  p_google_place_id text,
  p_location_accuracy_m integer,
  p_location_source text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_location';
  end if;
  if p_location_accuracy_m is not null and p_location_accuracy_m < 0 then
    raise exception 'invalid_location_accuracy';
  end if;
  if p_location_source not in ('search', 'gps', 'map_pin') then
    raise exception 'invalid_location_source';
  end if;
  if p_location_source = 'gps' and (p_location_accuracy_m is null or p_location_accuracy_m > 30) then
    raise exception 'gps_location_requires_map_pin';
  end if;

  if p_id is null then
    insert into customer_addresses (
      customer_id, label, location, landmark, note, is_default,
      typed_address_line, formatted_address, google_place_id,
      location_accuracy_m, location_source
    )
    values (
      p_customer, p_label, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
      p_landmark, p_note, false, p_typed_address_line, p_formatted_address,
      p_google_place_id, p_location_accuracy_m, p_location_source
    )
    returning id into v_id;
  else
    update customer_addresses
    set label = p_label,
        location = st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
        landmark = p_landmark,
        note = p_note,
        typed_address_line = p_typed_address_line,
        formatted_address = p_formatted_address,
        google_place_id = p_google_place_id,
        location_accuracy_m = p_location_accuracy_m,
        location_source = p_location_source
    where id = p_id and customer_id = p_customer
    returning id into v_id;
    if v_id is null then
      raise exception 'Address not found';
    end if;
  end if;

  if p_is_default then
    update customer_addresses set is_default = false where customer_id = p_customer and id <> v_id;
    update customer_addresses set is_default = true where id = v_id and customer_id = p_customer;
  elsif not exists (select 1 from customer_addresses where customer_id = p_customer and is_default) then
    update customer_addresses set is_default = true where id = v_id and customer_id = p_customer;
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_customer_address(
  uuid, uuid, text, double precision, double precision, text, text, boolean,
  text, text, text, integer, text
) from public, anon, authenticated;
grant execute on function public.save_customer_address(
  uuid, uuid, text, double precision, double precision, text, text, boolean,
  text, text, text, integer, text
) to service_role;

create or replace function public.save_vendor_location_selection(
  p_vendor uuid,
  p_lat double precision,
  p_lng double precision,
  p_landmark text,
  p_area text,
  p_actor uuid,
  p_area_bounds jsonb,
  p_google_place_id text,
  p_location_accuracy_m integer,
  p_location_capture_source text,
  p_satellite_confirmed boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_location geography(point,4326);
  v_approx geography(point,4326);
  v_operation_area geography(polygon,4326);
  v_area_geometry geometry;
  v_south double precision;
  v_west double precision;
  v_north double precision;
  v_east double precision;
  v_lat double precision;
  v_lng double precision;
  v_location_source text;
  v_accuracy int;
  v_old_lat double precision;
  v_old_lng double precision;
begin
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_location';
  end if;
  if p_location_accuracy_m is not null and p_location_accuracy_m < 0 then
    raise exception 'invalid_location_accuracy';
  end if;
  if p_location_capture_source not in ('search', 'gps', 'map_pin') then
    raise exception 'invalid_location_source';
  end if;
  if p_location_capture_source = 'gps' and (p_location_accuracy_m is null or p_location_accuracy_m > 30) then
    raise exception 'gps_location_requires_satellite_pin';
  end if;
  if p_satellite_confirmed is distinct from true then
    raise exception 'satellite_pin_confirmation_required';
  end if;
  if length(trim(coalesce(p_landmark, ''))) not between 2 and 200 then
    raise exception 'invalid_landmark';
  end if;
  if length(trim(coalesce(p_area, ''))) not between 2 and 60 then
    raise exception 'invalid_area';
  end if;
  if not exists (select 1 from public.vendors where id = p_vendor) then
    raise exception 'vendor_not_found';
  end if;

  if p_area_bounds is null then
    v_lat := p_lat;
    v_lng := p_lng;
    v_location := st_setsrid(st_makepoint(v_lng, v_lat), 4326)::geography;
    v_location_source := 'app_pin';
    v_accuracy := coalesce(p_location_accuracy_m, 10);
  else
    if jsonb_typeof(p_area_bounds) <> 'object' then
      raise exception 'invalid_area_bounds';
    end if;
    begin
      v_south := (p_area_bounds->>'south')::double precision;
      v_west := (p_area_bounds->>'west')::double precision;
      v_north := (p_area_bounds->>'north')::double precision;
      v_east := (p_area_bounds->>'east')::double precision;
    exception when others then
      raise exception 'invalid_area_bounds';
    end;
    if v_south is null or v_north is null or v_west is null or v_east is null
      or v_south < -85.051129 or v_north > 85.051129
      or v_west < -180 or v_east > 180
      or v_south >= v_north or v_west >= v_east then
      raise exception 'invalid_area_bounds';
    end if;

    v_area_geometry := st_makeenvelope(v_west, v_south, v_east, v_north, 4326);
    v_operation_area := v_area_geometry::geography;
    v_lat := p_lat;
    v_lng := p_lng;
    v_location := st_setsrid(st_makepoint(v_lng, v_lat), 4326)::geography;
    v_location_source := 'app_area';
    v_accuracy := coalesce(p_location_accuracy_m, ceil(st_distance(
      v_location,
      st_pointn(st_exteriorring(v_area_geometry), 1)::geography
    ))::int);
  end if;

  select lat, lng into v_old_lat, v_old_lng
  from public.vendor_pin_v where vendor_id = p_vendor;
  v_approx := st_project(v_location, 200 + random() * 200, random() * 2 * pi());

  insert into public.vendor_private (
    vendor_id, location, approx_location, location_accuracy_m, location_source,
    operation_area, landmark_note, location_confirmed_at, google_place_id,
    location_capture_source
  )
  values (
    p_vendor, v_location, v_approx, v_accuracy, v_location_source,
    v_operation_area, trim(p_landmark), now(), p_google_place_id,
    p_location_capture_source
  )
  on conflict (vendor_id) do update set
    location = excluded.location,
    approx_location = excluded.approx_location,
    location_accuracy_m = excluded.location_accuracy_m,
    location_source = excluded.location_source,
    operation_area = excluded.operation_area,
    landmark_note = excluded.landmark_note,
    location_confirmed_at = excluded.location_confirmed_at,
    google_place_id = excluded.google_place_id,
    location_capture_source = excluded.location_capture_source;

  update public.vendors set public_area_label = trim(p_area) where id = p_vendor;
  insert into public.vendor_location_audit(vendor_id, actor_id, old_lat, old_lng, new_lat, new_lng)
  values (p_vendor, p_actor, v_old_lat, v_old_lng, v_lat, v_lng);
end;
$$;

revoke all on function public.save_vendor_location_selection(
  uuid, double precision, double precision, text, text, uuid, jsonb,
  text, integer, text, boolean
) from public, anon, authenticated;
grant execute on function public.save_vendor_location_selection(
  uuid, double precision, double precision, text, text, uuid, jsonb,
  text, integer, text, boolean
) to service_role;
