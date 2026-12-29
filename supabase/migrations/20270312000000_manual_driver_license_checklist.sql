alter table public.driver_onboarding_documents
  add column if not exists driver_license_path text;

alter table public.driver_onboarding_documents
  drop constraint if exists driver_onboarding_license_path_check,
  add constraint driver_onboarding_license_path_check
    check (
      driver_license_path is null
      or driver_license_path like driver_id::text || '/driver-onboarding/license/%'
    );
