alter table public.vendor_private
  add column if not exists operation_area geography(Polygon,4326);

alter table public.vendor_private
  drop constraint if exists vendor_private_location_source_check;

alter table public.vendor_private
  add constraint vendor_private_location_source_check
  check (location_source in ('whatsapp_shared', 'whatsapp_area', 'app_pin', 'app_area'));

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
         ) end as area_bounds
  from public.vendor_private
  where location is not null;

create or replace function public.save_vendor_location_selection(
  p_vendor uuid,
  p_lat double precision,
  p_lng double precision,
  p_landmark text,
  p_area text,
  p_actor uuid,
  p_area_bounds jsonb default null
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
    v_accuracy := 10;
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
    v_lat := st_y(st_centroid(v_area_geometry));
    v_lng := st_x(st_centroid(v_area_geometry));
    v_location := st_setsrid(st_makepoint(v_lng, v_lat), 4326)::geography;
    v_location_source := 'app_area';
    v_accuracy := ceil(st_distance(
      v_location,
      st_pointn(st_exteriorring(v_area_geometry), 1)::geography
    ))::int;
  end if;

  select lat, lng into v_old_lat, v_old_lng
  from public.vendor_pin_v where vendor_id = p_vendor;
  v_approx := st_project(v_location, 200 + random() * 200, random() * 2 * pi());

  insert into public.vendor_private (
    vendor_id, location, approx_location, location_accuracy_m, location_source,
    operation_area, landmark_note, location_confirmed_at
  )
  values (
    p_vendor, v_location, v_approx, v_accuracy, v_location_source,
    v_operation_area, trim(p_landmark), now()
  )
  on conflict (vendor_id) do update set
    location = excluded.location,
    approx_location = excluded.approx_location,
    location_accuracy_m = excluded.location_accuracy_m,
    location_source = excluded.location_source,
    operation_area = excluded.operation_area,
    landmark_note = excluded.landmark_note,
    location_confirmed_at = excluded.location_confirmed_at;

  update public.vendors set public_area_label = trim(p_area) where id = p_vendor;
  insert into public.vendor_location_audit(vendor_id, actor_id, old_lat, old_lng, new_lat, new_lng)
  values (p_vendor, p_actor, v_old_lat, v_old_lng, v_lat, v_lng);
end;
$$;

revoke all on function public.save_vendor_location_selection(uuid, double precision, double precision, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_vendor_location_selection(uuid, double precision, double precision, text, text, uuid, jsonb) to service_role;
