begin;

create or replace function public.submit_vendor_for_review_payshap(p_vendor uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_started_at timestamptz := now();
begin
  if not exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and vendor.status::text = 'draft'
      and (
        coalesce(vendor.is_demo, false)
        or (
          vendor.agreed_to_vendor_terms
          and vendor.agreed_to_food_safety
          and vendor.legal_signature_timestamp is not null
        )
      )
  ) then
    if exists (
      select 1 from public.vendors vendor
      where vendor.id = p_vendor and vendor.status::text = 'draft'
    ) then
      raise exception 'vendor_legal_agreements_required';
    end if;
    raise exception 'vendor_not_draft';
  end if;

  if not exists (
    select 1
    from public.vendors vendor
    join public.vendor_private private_details on private_details.vendor_id = vendor.id
    where vendor.id = p_vendor
      and vendor.status::text = 'draft'
      and private_details.location_confirmed_at is not null
      and private_details.id_doc_path is not null
      and private_details.selfie_path is not null
  ) then
    raise exception 'setup_incomplete';
  end if;

  if not exists (
    select 1 from public.vendor_hours where vendor_id = p_vendor
  ) then
    raise exception 'setup_incomplete';
  end if;

  if not exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor
      and (
        (
          public.vendor_requires_daily_stock(vendor.id, vendor.category_id)
          and exists (
            select 1
            from public.products product
            where product.vendor_id = p_vendor
              and product.deleted_at is null
              and product.is_available
              and (
                product.catalogue_product_id is not null
                or (
                  (product.local_market_category_id is not null or product.livestock_category_id is not null)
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
            where product.vendor_id = p_vendor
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
      proxy_approved_at = v_started_at,
      status_changed_at = v_started_at,
      status_reason = null
  where id = p_vendor
    and status::text = 'draft';
  if not found then raise exception 'vendor_not_draft'; end if;

  insert into public.admin_audit(actor_id, action, target, details)
  values (
    p_actor,
    'vendor_proxy_approved_payshap',
    p_vendor::text,
    jsonb_build_object(
      'review_deadline_at', v_started_at + interval '7 days',
      'bank_details_not_required', true
    )
  );
end $$;

revoke all on function public.submit_vendor_for_review_payshap(uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_vendor_for_review_payshap(uuid, uuid) to service_role;

insert into public.shop_catalogue_subcategories (category_id, name, slug, sort_order, is_active)
select category.id, 'Mouth Pieces', 'mouth-pieces', 55, true
from public.shop_catalogue_departments department
join public.shop_catalogue_categories category
  on category.department_id = department.id
where department.name = 'Vapes & Nicotine (18+)'
  and category.slug = 'hubbly-smoking-accessories'
on conflict (category_id, slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    is_active = true,
    updated_at = now();

with mouth_piece as (
  select subcategory.id
  from public.shop_catalogue_departments department
  join public.shop_catalogue_categories category
    on category.department_id = department.id
  join public.shop_catalogue_subcategories subcategory
    on subcategory.category_id = category.id
  where department.name = 'Vapes & Nicotine (18+)'
    and category.slug = 'hubbly-smoking-accessories'
    and subcategory.slug = 'mouth-pieces'
)
update public.shop_catalogue_products product
set subcategory_id = mouth_piece.id
from mouth_piece
where product.category_id = (
  select category.id
  from public.shop_catalogue_categories category
  where category.slug = 'hubbly-smoking-accessories'
)
  and concat(
    ' ',
    regexp_replace(lower(concat_ws(' ', product.brand, product.name, product.description)), '[^a-z0-9]+', ' ', 'g'),
    ' '
  ) like any (array['% mouth piece %', '% mouthpiece %', '% mouth tip %', '% mouthpiece tip %']);

update public.products vendor_product
set subcategory_id = catalogue_product.subcategory_id
from public.shop_catalogue_products catalogue_product
where vendor_product.catalogue_product_id = catalogue_product.id
  and vendor_product.deleted_at is null
  and catalogue_product.category_id = (
    select category.id
    from public.shop_catalogue_categories category
    where category.slug = 'hubbly-smoking-accessories'
  );

notify pgrst, 'reload schema';
commit;
