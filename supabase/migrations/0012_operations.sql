create table admin_audit (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid references profiles(id),
  action     text not null,
  target     text not null,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table admin_audit enable row level security;

create table vendor_location_audit (
  id         uuid primary key default gen_random_uuid(),
  vendor_id  uuid not null references vendors(id) on delete cascade,
  actor_id   uuid references profiles(id),
  old_lat    double precision,
  old_lng    double precision,
  new_lat    double precision not null,
  new_lng    double precision not null,
  created_at timestamptz not null default now()
);
alter table vendor_location_audit enable row level security;

create or replace function request_payout(p_vendor uuid, p_amount int)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payout uuid;
  v_available bigint;
  v_minimum int;
begin
  if p_amount <= 0 then raise exception 'invalid_amount'; end if;
  perform 1 from vendors where id = p_vendor for update;
  if not found then raise exception 'vendor_not_found'; end if;
  if not exists (
    select 1 from vendor_private
    where vendor_id = p_vendor and account_number_enc is not null and bank_name is not null and branch_code is not null
  ) then raise exception 'bank_details_required'; end if;
  select coalesce((value #>> '{}')::int, 5000) into v_minimum
  from platform_settings where key = 'payout_min_cents';
  select coalesce(sum(amount_cents), 0) into v_available
  from ledger_entries
  where vendor_id = p_vendor and voided_at is null and available_at is not null and available_at <= now();
  if p_amount < coalesce(v_minimum, 5000) then raise exception 'payout_below_minimum'; end if;
  if p_amount > v_available then raise exception 'insufficient_balance'; end if;
  insert into payouts(vendor_id, amount_cents, status, method)
  values (p_vendor, p_amount, 'requested', 'eft_manual')
  returning id into v_payout;
  insert into ledger_entries(vendor_id, payout_id, type, amount_cents, available_at, memo)
  values (p_vendor, v_payout, 'payout', -p_amount, now(), 'Payout requested');
  return v_payout;
end;
$$;
revoke all on function request_payout(uuid, int) from public, anon, authenticated;
grant execute on function request_payout(uuid, int) to service_role;
