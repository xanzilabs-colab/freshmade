alter table vendor_private
  add column if not exists selfie_path text,
  add column if not exists bank_proof_path text;

alter table vendors
  add column if not exists compliance_documents_due_at timestamptz;

update vendors v
set compliance_documents_due_at = now() + interval '30 days'
where v.status = 'active'
  and not coalesce(v.is_demo, false)
  and v.compliance_documents_due_at is null
  and (
    not exists (
      select 1 from vendor_private vp
      where vp.vendor_id = v.id
        and vp.id_doc_path is not null
        and vp.selfie_path is not null
        and vp.bank_proof_path is not null
    )
  );

create or replace function submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from vendors v
    join vendor_private vp on vp.vendor_id = v.id
    where v.id = p_vendor and v.status = 'draft'
      and vp.location_confirmed_at is not null
      and vp.bank_name is not null and vp.account_holder is not null
      and vp.account_number_enc is not null and vp.branch_code is not null
      and vp.id_doc_path is not null and vp.selfie_path is not null
      and vp.bank_proof_path is not null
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
revoke all on function submit_vendor_for_review(uuid, uuid) from public, anon, authenticated;
grant execute on function submit_vendor_for_review(uuid, uuid) to service_role;
