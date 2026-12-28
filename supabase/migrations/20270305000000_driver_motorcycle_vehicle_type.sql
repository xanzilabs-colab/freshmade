alter table public.driver_profiles
  drop constraint if exists driver_profiles_vehicle_type_check;

alter table public.driver_profiles
  add constraint driver_profiles_vehicle_type_check
  check (vehicle_type in ('car', 'motorcycle', 'bike', 'van'));

alter table public.driver_applications
  drop constraint if exists driver_applications_vehicle_type_check;

alter table public.driver_applications
  add constraint driver_applications_vehicle_type_check
  check (vehicle_type in ('car', 'motorcycle', 'bike', 'van'));
