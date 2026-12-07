alter table login_codes
  drop constraint if exists login_codes_purpose_check;

alter table login_codes
  add constraint login_codes_purpose_check
  check (purpose in ('vendor', 'customer', 'vendor_signup', 'driver_signup'));

create table driver_applications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique references profiles(id) on delete cascade,
  full_name     text not null check (char_length(full_name) between 2 and 80),
  email         text not null check (char_length(email) between 3 and 254),
  phone_e164    text not null unique,
  vehicle_type  text not null check (vehicle_type in ('car', 'bike')),
  consent_accepted_at timestamptz not null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note    text,
  reviewed_by   uuid references profiles(id),
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index driver_applications_status_created_idx
  on driver_applications(status, created_at desc);

create trigger driver_applications_updated
  before update on driver_applications
  for each row execute function set_updated_at();

alter table driver_applications enable row level security;
create policy driver_applications_read_own
  on driver_applications for select to authenticated
  using (user_id = auth.uid());
grant select, insert, update on driver_applications to service_role;
grant select on driver_applications to authenticated;

create or replace function review_driver_application(
  p_application_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_admin_note text default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_application driver_applications%rowtype;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid driver application decision.' using errcode = '22023';
  end if;
  if not exists (select 1 from profiles where id = p_admin_id and role = 'admin') then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select * into v_application
  from driver_applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'Driver application not found.' using errcode = 'P0002';
  end if;
  if v_application.status <> 'pending' then
    raise exception 'Driver application is no longer pending.' using errcode = '55000';
  end if;

  if p_decision = 'approve' then
    update profiles
    set role = 'driver',
        full_name = v_application.full_name,
        phone_e164 = v_application.phone_e164,
        phone_verified = true,
        is_guest = false
    where id = v_application.user_id
      and role = 'customer';
    if not found then
      raise exception 'Applicant is no longer eligible for driver approval.' using errcode = '55000';
    end if;

    insert into driver_profiles(user_id, display_name, vehicle_type)
    values (v_application.user_id, v_application.full_name, v_application.vehicle_type)
    on conflict (user_id) do update
      set display_name = excluded.display_name,
          vehicle_type = excluded.vehicle_type;
  end if;

  update driver_applications
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      admin_note = nullif(left(coalesce(p_admin_note, ''), 500), ''),
      reviewed_by = p_admin_id,
      reviewed_at = now()
  where id = p_application_id;
end;
$$;

revoke all on function review_driver_application(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function review_driver_application(uuid, uuid, text, text) to service_role;
