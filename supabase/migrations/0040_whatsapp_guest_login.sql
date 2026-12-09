create table pending_logins (
  id uuid primary key default gen_random_uuid(),
  requested_by_user_id uuid not null references auth.users(id) on delete cascade,
  verified_user_id uuid references auth.users(id) on delete set null,
  code_hash text not null unique,
  status text not null default 'waiting'
    check (status in ('waiting', 'verified', 'completed', 'failed')),
  phone_e164 text,
  full_name text,
  device_hash text not null,
  ip_hash text,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index pending_logins_owner_idx on pending_logins(requested_by_user_id, created_at desc);
create index pending_logins_phone_status_idx on pending_logins(phone_e164, status, created_at desc);
create index pending_logins_expiry_idx on pending_logins(expires_at);

alter table pending_logins enable row level security;
revoke all on pending_logins from anon, authenticated;
grant select on pending_logins to authenticated;

create policy pending_logins_read_own
  on pending_logins for select to authenticated
  using (requested_by_user_id = auth.uid());

create table whatsapp_login_attempts (
  id bigint generated always as identity primary key,
  phone_e164 text not null,
  created_at timestamptz not null default now()
);

create index whatsapp_login_attempts_phone_idx on whatsapp_login_attempts(phone_e164, created_at desc);
alter table whatsapp_login_attempts enable row level security;
revoke all on whatsapp_login_attempts from anon, authenticated;

create table whatsapp_login_events (
  provider_message_id text primary key,
  phone_e164 text not null,
  created_at timestamptz not null default now()
);

alter table whatsapp_login_events enable row level security;
revoke all on whatsapp_login_events from anon, authenticated;

create or replace function create_pending_login(
  p_requested_by_user_id uuid,
  p_code_hash text,
  p_device_hash text,
  p_ip_hash text,
  p_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_since timestamptz := now() - interval '1 hour';
begin
  if p_expires_at <= now() or p_expires_at > now() + interval '11 minutes' then
    raise exception 'Invalid pending login expiry.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('user:' || p_requested_by_user_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('device:' || p_device_hash, 0));
  if p_ip_hash is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || p_ip_hash, 0));
  end if;

  if (
    select count(*) from pending_logins
    where created_at >= v_since
      and (
        requested_by_user_id = p_requested_by_user_id
        or device_hash = p_device_hash
        or (p_ip_hash is not null and ip_hash = p_ip_hash)
      )
  ) >= 5 then
    raise exception 'Too many WhatsApp login codes requested. Try again later.' using errcode = 'P0001';
  end if;

  insert into pending_logins (
    requested_by_user_id, code_hash, device_hash, ip_hash, expires_at
  ) values (
    p_requested_by_user_id, p_code_hash, p_device_hash, p_ip_hash, p_expires_at
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke all on function create_pending_login(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function create_pending_login(uuid, text, text, text, timestamptz) to service_role;

create or replace function record_whatsapp_login_attempt(p_phone_e164 text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_since timestamptz := now() - interval '1 hour';
begin
  perform pg_advisory_xact_lock(hashtextextended('wa-login-attempt:' || p_phone_e164, 0));
  if (
    select count(*) from whatsapp_login_attempts
    where phone_e164 = p_phone_e164 and created_at >= v_since
  ) >= 10 then
    return false;
  end if;

  insert into whatsapp_login_attempts(phone_e164) values (p_phone_e164);
  return true;
end;
$$;

revoke all on function record_whatsapp_login_attempt(text) from public, anon, authenticated;
grant execute on function record_whatsapp_login_attempt(text) to service_role;

do $$
begin
  alter publication supabase_realtime add table public.pending_logins;
exception
  when duplicate_object then null;
end;
$$;
