alter table public.driver_applications
  add column if not exists application_source text not null default 'web',
  add column if not exists id_document_path text,
  add column if not exists driver_license_path text;

alter table public.driver_applications
  drop constraint if exists driver_applications_source_check,
  drop constraint if exists driver_applications_id_document_path_check,
  drop constraint if exists driver_applications_license_path_check;

update public.driver_applications
set application_source = 'whatsapp'
where email ~ '^c27[1-9][0-9]{8}@customers\.freshamade\.co\.za$';

alter table public.driver_applications
  add constraint driver_applications_source_check
    check (application_source in ('web', 'whatsapp')),
  add constraint driver_applications_id_document_path_check
    check (id_document_path is null or id_document_path like user_id::text || '/driver-applications/id/%'),
  add constraint driver_applications_license_path_check
    check (driver_license_path is null or driver_license_path like user_id::text || '/driver-applications/license/%');

create or replace function public.review_driver_application(
  p_application_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_admin_note text,
  p_is_livestock_courier boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application_row public.driver_applications%rowtype;
  selected_vehicle text;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid driver application decision.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_admin_id and role = 'admin') then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select * into application_row
  from public.driver_applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'Driver application not found.' using errcode = 'P0002';
  end if;
  if application_row.status <> 'pending' then
    raise exception 'Driver application is no longer pending.' using errcode = '55000';
  end if;
  if p_decision = 'approve'
     and application_row.application_source = 'whatsapp'
     and (application_row.id_document_path is null or application_row.driver_license_path is null) then
    raise exception 'Driver identity and licence documents are required before approval.' using errcode = '55000';
  end if;

  selected_vehicle := case when p_is_livestock_courier then 'van' else application_row.vehicle_type end;

  if p_decision = 'approve' then
    update public.profiles
    set role = 'driver',
        full_name = application_row.full_name,
        phone_e164 = application_row.phone_e164,
        phone_verified = true,
        is_guest = false
    where id = application_row.user_id
      and role = 'customer';
    if not found then
      raise exception 'Applicant is no longer eligible for driver approval.' using errcode = '55000';
    end if;

    insert into public.driver_profiles(user_id, display_name, vehicle_type, is_livestock_courier)
    values (application_row.user_id, application_row.full_name, selected_vehicle, p_is_livestock_courier)
    on conflict (user_id) do update
      set display_name = excluded.display_name,
          vehicle_type = excluded.vehicle_type,
          is_livestock_courier = excluded.is_livestock_courier;
  end if;

  update public.driver_applications
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      vehicle_type = selected_vehicle,
      is_livestock_courier = p_is_livestock_courier,
      admin_note = nullif(left(coalesce(p_admin_note, ''), 500), ''),
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_application_id;
end;
$$;

revoke all on function public.review_driver_application(uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.review_driver_application(uuid, uuid, text, text, boolean) to service_role;
