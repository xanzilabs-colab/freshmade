create or replace view vendor_pin_v as
  select vendor_id,
         st_y(location::geometry) as lat, st_x(location::geometry) as lng,
         landmark_note, entrance_photo_path, location_confirmed_at
  from vendor_private where location is not null;

create or replace view group_dropoff_v as
  select id as group_id,
         st_y(delivery_location::geometry) as lat, st_x(delivery_location::geometry) as lng,
         delivery_landmark, delivery_note, contact_name, contact_phone_e164
  from checkout_groups where delivery_location is not null;

revoke all on vendor_pin_v, group_dropoff_v from public, anon, authenticated;
grant select on vendor_pin_v, group_dropoff_v to service_role;

