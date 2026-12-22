begin;

create or replace function public.vendor_requires_daily_stock(
  p_vendor_id uuid,
  p_primary_category_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with category_ids as (
    select p_primary_category_id as id where p_primary_category_id is not null
    union
    select assignment.category_id
    from public.vendor_category_assignments assignment
    where assignment.vendor_id = p_vendor_id
  )
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor_id
      and not exists (
        select 1
        from category_ids selected
        join public.categories category on category.id = selected.id
        left join public.categories parent on parent.id = category.parent_id
        where category.slug in (
          'shisanyama-braai',
          'street-food-kotas',
          'traditional-plates',
          'wings',
          'offal-walkaways',
          'bakeries-cafes',
          'desserts-ice-cream',
          'restaurants-fast-food'
        )
        or parent.slug in (
          'shisanyama-braai',
          'street-food-kotas',
          'traditional-plates',
          'wings',
          'offal-walkaways',
          'bakeries-cafes',
          'desserts-ice-cream',
          'restaurants-fast-food'
        )
      )
  );
$$;

update public.products
set track_stock = true,
    stock_count = coalesce(stock_count, 0),
    low_stock_threshold = coalesce(low_stock_threshold, 5),
    is_available = coalesce(stock_count, 0) > 0
where local_market_category_id is not null
  and deleted_at is null;

create or replace function public.submit_vendor_for_review(p_vendor uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  approval_started_at timestamptz := now();
begin
  if not exists (
    select 1 from public.vendors vendor
    where vendor.id = p_vendor and vendor.status::text = 'draft'
      and (
        coalesce(vendor.is_demo, false)
        or (
          vendor.agreed_to_vendor_terms
          and vendor.agreed_to_food_safety
          and vendor.legal_signature_timestamp is not null
        )
      )
  ) then
    if exists (select 1 from public.vendors vendor where vendor.id = p_vendor and vendor.status::text = 'draft') then
      raise exception 'vendor_legal_agreements_required';
    end if;
    raise exception 'vendor_not_draft';
  end if;

  if not exists (
    select 1 from public.vendors vendor
    join public.vendor_private private_details on private_details.vendor_id = vendor.id
    where vendor.id = p_vendor and vendor.status::text = 'draft'
      and private_details.location_confirmed_at is not null
      and private_details.bank_name is not null and private_details.account_type is not null
      and private_details.account_holder is not null and private_details.account_number_enc is not null
      and private_details.branch_code is not null and private_details.id_doc_path is not null
      and private_details.selfie_path is not null and private_details.bank_proof_path is not null
  ) or not exists (
    select 1 from public.vendor_hours where vendor_id = p_vendor
  ) or not exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and (
        (
          public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
          and exists (
            select 1 from public.products product
            where product.vendor_id = vendor.id
              and product.deleted_at is null
              and product.is_available
              and (
                product.catalogue_product_id is not null
                or (
                  product.local_market_category_id is not null
                  and exists (
                    select 1 from public.product_images image where image.product_id = product.id
                  )
                )
              )
          )
        )
        or (
          not public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
          and exists (
            select 1
            from public.products product
            join public.product_images image on image.product_id = product.id
            where product.vendor_id = vendor.id
              and product.deleted_at is null
              and product.is_available
          )
        )
      )
  ) then
    raise exception 'setup_incomplete';
  end if;

  update public.vendors
  set status = 'proxy_approved',
      is_checked_in = false,
      checked_in_at = null,
      proxy_approved_at = approval_started_at,
      status_changed_at = approval_started_at,
      status_reason = null
  where id = p_vendor and status::text = 'draft';
  if not found then raise exception 'vendor_not_draft'; end if;
  insert into public.admin_audit(actor_id, action, target, details)
  values (
    p_actor,
    'vendor_proxy_approved',
    p_vendor::text,
    jsonb_build_object('review_deadline_at', approval_started_at + interval '7 days')
  );
end;
$$;

commit;
