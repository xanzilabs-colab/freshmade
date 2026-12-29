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
  v_password_set boolean;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin') then
    raise exception 'admin_required';
  end if;
  if p_vehicle_type not in ('car', 'motorcycle', 'bike') then
    raise exception 'invalid_vehicle_type';
  end if;
  if not exists (select 1 from public.profiles where id = p_driver_id and role = 'customer') then
    raise exception 'driver_account_not_available';
  end if;
  select email, encrypted_password is not null into v_email, v_password_set
  from auth.users where id = p_driver_id;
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
        'email', case
          when v_email ~* '^d27[1-9][0-9]{8}@drivers\.freshamade\.co\.za$' then null
          else v_email
        end,
        'phone', p_phone_e164,
        'address', p_home_address,
        'vehicleType', p_vehicle_type,
        'passwordSet', v_password_set
      )
    );
end;
$$;

revoke all on function public.register_manual_driver(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_manual_driver(uuid, uuid, text, text, text, text) to service_role;
