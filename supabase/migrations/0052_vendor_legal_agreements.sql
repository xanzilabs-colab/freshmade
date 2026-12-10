alter table public.vendors
  add column if not exists agreed_to_vendor_terms boolean not null default false,
  add column if not exists agreed_to_food_safety boolean not null default false,
  add column if not exists legal_signature_timestamp timestamptz;

alter table public.vendors
  add constraint vendors_legal_acceptance_timestamp_check
  check (
    (agreed_to_vendor_terms and agreed_to_food_safety)
    = (legal_signature_timestamp is not null)
  );

update public.vendors
set is_checked_in = false, checked_in_at = null
where status = 'active'
  and not coalesce(is_demo, false)
  and not (
    agreed_to_vendor_terms
    and agreed_to_food_safety
    and legal_signature_timestamp is not null
  );

create or replace function public.enforce_vendor_legal_acceptance()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not coalesce(new.is_demo, false)
    and new.status in ('pending_review', 'active')
    and not (
      new.agreed_to_vendor_terms
      and new.agreed_to_food_safety
      and new.legal_signature_timestamp is not null
    ) then
    raise exception 'vendor_legal_agreements_required';
  end if;
  return new;
end;
$$;

create trigger vendors_require_legal_acceptance
before insert or update of status on public.vendors
for each row execute function public.enforce_vendor_legal_acceptance();

create or replace function public.submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from vendors v
    where v.id = p_vendor and v.status = 'draft'
      and (
        coalesce(v.is_demo, false)
        or (
          v.agreed_to_vendor_terms
          and v.agreed_to_food_safety
          and v.legal_signature_timestamp is not null
        )
      )
  ) then
    if exists (select 1 from vendors v where v.id = p_vendor and v.status = 'draft') then
      raise exception 'vendor_legal_agreements_required';
    end if;
    raise exception 'vendor_not_draft';
  end if;

  if not exists (
    select 1 from vendors v
    join vendor_private vp on vp.vendor_id = v.id
    where v.id = p_vendor and v.status = 'draft'
      and vp.location_confirmed_at is not null
      and vp.bank_name is not null and vp.account_type is not null
      and vp.account_holder is not null and vp.account_number_enc is not null
      and vp.branch_code is not null and vp.id_doc_path is not null
      and vp.selfie_path is not null and vp.bank_proof_path is not null
  ) or not exists (
    select 1 from vendor_hours where vendor_id = p_vendor
  ) or not exists (
    select 1 from products p join product_images pi on pi.product_id = p.id
    where p.vendor_id = p_vendor and p.deleted_at is null and p.is_available
  ) then
    raise exception 'setup_incomplete';
  end if;

  update vendors set status = 'pending_review', is_checked_in = false where id = p_vendor and status = 'draft';
  if not found then raise exception 'vendor_not_draft'; end if;
  insert into admin_audit(actor_id, action, target, details)
  values (p_actor, 'vendor_submit_for_review', p_vendor::text, '{}'::jsonb);
end;
$$;
revoke all on function public.submit_vendor_for_review(uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_vendor_for_review(uuid, uuid) to service_role;

create or replace function public.vendor_is_open_now(p_vendor uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and vendor.status = 'active'
      and vendor.is_checked_in
      and (
        coalesce(vendor.is_demo, false)
        or (
          vendor.agreed_to_vendor_terms
          and vendor.agreed_to_food_safety
          and vendor.legal_signature_timestamp is not null
        )
      )
      and (
        not public.category_is_livestock(vendor.category_id)
        or (
          vendor.last_stock_update_timestamp is not null
          and (vendor.last_stock_update_timestamp at time zone 'Africa/Johannesburg')::date
            = (now() at time zone 'Africa/Johannesburg')::date
        )
      )
      and (
        not exists (select 1 from public.vendor_hours hours where hours.vendor_id = vendor.id)
        or exists (
          select 1
          from public.vendor_hours hours
          where hours.vendor_id = vendor.id
            and hours.dow = extract(dow from (now() at time zone 'Africa/Johannesburg'))::int
            and (now() at time zone 'Africa/Johannesburg')::time between hours.open_time and hours.close_time
        )
      )
  );
$$;
