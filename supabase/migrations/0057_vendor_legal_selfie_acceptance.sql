create table public.vendor_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  actor_id uuid not null,
  accepted_at timestamptz not null,
  selfie_captured_at timestamptz not null,
  vendor_terms_sha256 text not null check (vendor_terms_sha256 ~ '^[0-9a-f]{64}$'),
  food_safety_sha256 text not null check (food_safety_sha256 ~ '^[0-9a-f]{64}$'),
  selfie_path text not null,
  created_at timestamptz not null default now(),
  constraint vendor_legal_acceptances_selfie_path_check
    check (selfie_path like vendor_id::text || '/legal-acceptance/%')
);

create index vendor_legal_acceptances_latest_idx
  on public.vendor_legal_acceptances(vendor_id, accepted_at desc);

alter table public.vendor_legal_acceptances enable row level security;
revoke all on public.vendor_legal_acceptances from public, anon, authenticated, service_role;
grant select on public.vendor_legal_acceptances to service_role;

create or replace function public.record_vendor_legal_acceptance(
  p_vendor uuid,
  p_actor uuid,
  p_vendor_terms_sha256 text,
  p_food_safety_sha256 text,
  p_selfie_path text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  shop public.vendors%rowtype;
  acceptance_time timestamptz := clock_timestamp();
begin
  if p_vendor_terms_sha256 !~ '^[0-9a-f]{64}$'
    or p_food_safety_sha256 !~ '^[0-9a-f]{64}$'
    or p_selfie_path not like p_vendor::text || '/legal-acceptance/%' then
    raise exception 'invalid_vendor_legal_acceptance';
  end if;

  select * into shop from public.vendors where id = p_vendor for update;
  if not found then raise exception 'vendor_not_found'; end if;
  if shop.status::text not in ('draft', 'pending_review', 'proxy_approved', 'active', 'suspended', 'revoked', 'rejected') then
    raise exception 'vendor_legal_acceptance_not_allowed';
  end if;

  update public.vendors
  set agreed_to_vendor_terms = true,
      agreed_to_food_safety = true,
      legal_signature_timestamp = acceptance_time
  where id = p_vendor;

  insert into public.vendor_legal_acceptances (
    vendor_id,
    actor_id,
    accepted_at,
    selfie_captured_at,
    vendor_terms_sha256,
    food_safety_sha256,
    selfie_path
  ) values (
    p_vendor,
    p_actor,
    acceptance_time,
    acceptance_time,
    p_vendor_terms_sha256,
    p_food_safety_sha256,
    p_selfie_path
  );

  return jsonb_build_object(
    'acceptedAt', acceptance_time,
    'selfieCapturedAt', acceptance_time
  );
end;
$$;
revoke all on function public.record_vendor_legal_acceptance(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_vendor_legal_acceptance(uuid, uuid, text, text, text) to service_role;

create or replace function public.require_vendor_legal_selfie_for_review()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not coalesce(new.is_demo, false)
    and old.status::text = 'draft'
    and new.status::text in ('pending_review', 'proxy_approved', 'active')
    and not exists (
      select 1
      from public.vendor_legal_acceptances acceptance
      where acceptance.vendor_id = new.id
        and acceptance.accepted_at = new.legal_signature_timestamp
        and acceptance.selfie_path is not null
    ) then
    raise exception 'vendor_legal_selfie_required';
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_require_legal_selfie_for_review on public.vendors;
create trigger vendors_require_legal_selfie_for_review
before update of status on public.vendors
for each row execute function public.require_vendor_legal_selfie_for_review();
