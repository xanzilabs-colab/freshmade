alter table public.driver_profiles
  add column if not exists home_address text,
  add column if not exists manually_onboarded boolean not null default false,
  add column if not exists manually_vetted_at timestamptz,
  add column if not exists manually_vetted_by uuid references public.profiles(id);

alter table public.login_codes
  drop constraint if exists login_codes_purpose_check;

alter table public.login_codes
  add constraint login_codes_purpose_check
  check (purpose in ('vendor', 'customer', 'vendor_signup', 'driver_signup', 'driver'));

create table public.driver_onboarding_documents (
  driver_id uuid primary key references public.driver_profiles(user_id) on delete cascade,
  id_doc_path text,
  updated_at timestamptz not null default now(),
  constraint driver_onboarding_id_path_check
    check (id_doc_path is null or id_doc_path like driver_id::text || '/driver-onboarding/id/%')
);

create table public.driver_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles(user_id) on delete cascade,
  terms_version text not null,
  privacy_version text not null,
  accepted_at timestamptz not null default now(),
  selfie_captured_at timestamptz not null default now(),
  selfie_path text not null,
  constraint driver_legal_selfie_path_check
    check (selfie_path like driver_id::text || '/driver-onboarding/agreement-selfie/%'),
  unique (driver_id, terms_version, privacy_version)
);
create index driver_legal_acceptances_latest_idx
  on public.driver_legal_acceptances(driver_id, accepted_at desc);

create table public.manual_driver_audit (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles(user_id) on delete cascade,
  actor_id uuid references public.profiles(id),
  event text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index manual_driver_audit_history_idx
  on public.manual_driver_audit(driver_id, created_at desc);

alter table public.driver_onboarding_documents enable row level security;
alter table public.driver_legal_acceptances enable row level security;
alter table public.manual_driver_audit enable row level security;
revoke all on public.driver_onboarding_documents, public.driver_legal_acceptances, public.manual_driver_audit
  from public, anon, authenticated;
grant select, insert, update, delete on public.driver_onboarding_documents, public.driver_legal_acceptances, public.manual_driver_audit
  to service_role;

create or replace function public.register_manual_driver(
  p_driver_id uuid,
  p_actor_id uuid,
  p_full_name text,
  p_phone_e164 text,
  p_home_address text,
  p_vehicle_type text
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_email text;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if p_vehicle_type not in ('car', 'bike', 'van') then
    raise exception 'invalid_vehicle_type';
  end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and role = 'customer') then
    raise exception 'driver_account_not_available';
  end if;
  select email into v_email from auth.users where id = p_driver_id;
  if v_email is null then raise exception 'driver_email_required'; end if;

  update public.profiles
    set role = 'driver', full_name = p_full_name, phone_e164 = p_phone_e164,
        phone_verified = true, is_guest = false
    where id = p_driver_id;
  insert into public.driver_profiles (
    user_id, display_name, vehicle_type, home_address, manually_onboarded,
    manually_vetted_at, manually_vetted_by
  ) values (
    p_driver_id, p_full_name, p_vehicle_type, p_home_address, true, now(), p_actor_id
  );
  insert into public.manual_driver_audit (driver_id, actor_id, event, details)
    values (
      p_driver_id, p_actor_id, 'manual_driver_created',
      jsonb_build_object(
        'fullName', p_full_name,
        'email', v_email,
        'phone', p_phone_e164,
        'address', p_home_address,
        'vehicleType', p_vehicle_type,
        'passwordSet', true
      )
    );
end;
$$;
revoke all on function public.register_manual_driver(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_manual_driver(uuid, uuid, text, text, text, text) to service_role;

create or replace function public.update_manual_driver_details(
  p_driver_id uuid,
  p_actor_id uuid,
  p_full_name text,
  p_phone_e164 text,
  p_home_address text,
  p_vehicle_type text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if p_vehicle_type not in ('car', 'bike', 'van') then
    raise exception 'invalid_vehicle_type';
  end if;
  if not exists (
    select 1 from public.driver_profiles
    where user_id = p_driver_id and manually_onboarded
  ) then
    raise exception 'manual_driver_not_found';
  end if;

  select jsonb_build_object(
    'fullName', p.full_name,
    'phone', p.phone_e164,
    'address', d.home_address,
    'vehicleType', d.vehicle_type
  ) into v_before
  from public.profiles p
  join public.driver_profiles d on d.user_id = p.id
  where p.id = p_driver_id;

  update public.profiles
    set full_name = p_full_name, phone_e164 = p_phone_e164, phone_verified = true
    where id = p_driver_id and role = 'driver';
  update public.driver_profiles
    set display_name = p_full_name, home_address = p_home_address, vehicle_type = p_vehicle_type
    where user_id = p_driver_id;
  insert into public.manual_driver_audit (driver_id, actor_id, event, details)
    values (
      p_driver_id, p_actor_id, 'manual_driver_details_updated',
      jsonb_build_object(
        'before', v_before,
        'after', jsonb_build_object(
          'fullName', p_full_name,
          'phone', p_phone_e164,
          'address', p_home_address,
          'vehicleType', p_vehicle_type
        )
      )
    );
end;
$$;
revoke all on function public.update_manual_driver_details(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_manual_driver_details(uuid, uuid, text, text, text, text) to service_role;

create or replace function public.audit_manual_driver_auth_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.driver_profiles
    where user_id = new.id and manually_onboarded
  ) then
    if old.email is distinct from new.email then
      insert into public.manual_driver_audit (driver_id, actor_id, event, details)
        values (new.id, new.id, 'email_changed', jsonb_build_object('from', old.email, 'to', new.email));
    end if;
    if old.encrypted_password is distinct from new.encrypted_password then
      insert into public.manual_driver_audit (driver_id, actor_id, event, details)
        values (new.id, new.id, 'password_updated', '{}'::jsonb);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists audit_manual_driver_auth_changes on auth.users;
create trigger audit_manual_driver_auth_changes
  after update of email, encrypted_password on auth.users
  for each row execute function public.audit_manual_driver_auth_changes();
