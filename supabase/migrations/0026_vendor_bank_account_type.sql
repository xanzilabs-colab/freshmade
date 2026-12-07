alter table public.vendor_private
  add column if not exists account_type text;

alter table public.vendor_private
  drop constraint if exists vendor_private_account_type_check,
  add constraint vendor_private_account_type_check
    check (
      account_type is null
      or account_type in (
        'Cheque/Current',
        'Savings',
        'Transmission',
        'Business Cheque/Current',
        'Business Savings',
        'Business Transmission'
      )
    );

create or replace function public.request_payout(p_vendor uuid, p_amount int)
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
    where vendor_id = p_vendor
      and account_number_enc is not null
      and bank_name is not null
      and account_type is not null
      and branch_code is not null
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
revoke all on function public.request_payout(uuid, int) from public, anon, authenticated;
grant execute on function public.request_payout(uuid, int) to service_role;

create or replace function public.submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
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
