begin;

alter table public.categories
  add column if not exists is_restricted boolean not null default false;

update public.categories category
set is_restricted = true
where lower(category.slug) ~ '(liquor|alcohol|hubbly|shisha|tobacco|nicotine|vape)'
   or exists (
     select 1
     from public.categories parent
     where parent.id = category.parent_id
       and lower(parent.slug) ~ '(liquor|alcohol|hubbly|shisha|tobacco|nicotine|vape)'
   );

update public.categories parent
set is_restricted = true
where exists (
  select 1 from public.categories child
  where child.parent_id = parent.id and child.is_restricted
);

insert into public.platform_settings(key, value)
values
  ('vendor_category_free_limit', '3'),
  ('vendor_category_monthly_price_cents', '4900'),
  ('vendor_category_charge_extras', 'false'),
  ('vendor_category_charge_enabled_at', 'null')
on conflict (key) do nothing;

create table if not exists public.vendor_category_memberships (
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active','pending_review','pending_payment','past_due','locked','rejected','removed')),
  is_main boolean not null default false,
  notice_until timestamptz,
  paid_through timestamptz,
  past_due_since timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (vendor_id, category_id),
  check (not is_main or status <> 'removed')
);

create unique index if not exists vendor_category_memberships_one_main
  on public.vendor_category_memberships(vendor_id) where is_main;
create index if not exists vendor_category_memberships_status_idx
  on public.vendor_category_memberships(status, notice_until, paid_through);

create table if not exists public.vendor_category_documents (
  vendor_id uuid not null,
  category_id uuid not null,
  document_path text not null,
  status text not null default 'pending_review'
    check (status in ('pending_review','approved','rejected','revoked')),
  review_reason text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (vendor_id, category_id),
  foreign key (vendor_id, category_id)
    references public.vendor_category_memberships(vendor_id, category_id) on delete cascade
);

create table if not exists public.vendor_category_subscriptions (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null,
  category_id uuid not null,
  reference text not null unique,
  amount_cents integer not null check (amount_cents > 0),
  checkout_url text,
  status text not null default 'pending_payment'
    check (status in ('pending_payment','activating','active','past_due','cancel_at_period_end','cancelled','activation_failed')),
  customer_code text,
  plan_code text,
  subscription_code text unique,
  email_token_enc text,
  authorization_code_enc text,
  provider_reference text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  past_due_since timestamptz,
  cancel_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (vendor_id, category_id)
    references public.vendor_category_memberships(vendor_id, category_id) on delete cascade
);
create unique index if not exists vendor_category_subscriptions_one_current
  on public.vendor_category_subscriptions(vendor_id, category_id)
  where status in ('pending_payment','activating','active','past_due','cancel_at_period_end');

alter table public.products
  add column if not exists vendor_business_category_id uuid references public.categories(id) on delete set null;

-- Existing vendor.category_id values are occasionally subcategories after profile edits.
-- The assignment rows are retained; only the vendor's main category is normalized to its root.
update public.vendors vendor
set category_id = category.parent_id
from public.categories category
where category.id = vendor.category_id
  and category.parent_id is not null;

insert into public.vendor_category_memberships(vendor_id, category_id, status, is_main)
select distinct vendor.id, root.id,
  case when root.is_restricted then 'pending_review' else 'active' end,
  root.id = vendor.category_id
from public.vendors vendor
join public.categories selected
  on selected.id = vendor.category_id
  or selected.id in (
    select assignment.category_id
    from public.vendor_category_assignments assignment
    where assignment.vendor_id = vendor.id
  )
join public.categories root on root.id = coalesce(selected.parent_id, selected.id)
where vendor.category_id is not null
on conflict (vendor_id, category_id) do update
set is_main = public.vendor_category_memberships.is_main or excluded.is_main;

update public.vendor_category_memberships membership
set status = 'pending_review'
from public.categories category
where category.id = membership.category_id
  and category.is_restricted
  and membership.status = 'active';

update public.products product
set vendor_business_category_id = coalesce(
  (select membership.category_id
   from public.vendor_category_memberships membership
   where membership.vendor_id = product.vendor_id
     and membership.is_main
   limit 1),
  (select category.parent_id
   from public.vendors vendor
   join public.categories category on category.id = vendor.category_id
   where vendor.id = product.vendor_id)
)
where product.vendor_business_category_id is null;

create or replace function public.ensure_vendor_main_category_membership()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  root_id uuid;
  restricted boolean;
begin
  if new.category_id is null then return new; end if;
  select coalesce(category.parent_id, category.id), category.is_restricted
  into root_id, restricted
  from public.categories category
  where category.id = new.category_id;
  if root_id is null then return new; end if;
  select category.is_restricted into restricted
  from public.categories category where category.id = root_id;
  update public.vendor_category_memberships
  set is_main = false, updated_at = now()
  where vendor_id = new.id and is_main and category_id <> root_id;
  insert into public.vendor_category_memberships(vendor_id, category_id, status, is_main)
  values (
    new.id,
    root_id,
    case when restricted then 'pending_review' else 'active' end,
    true
  )
  on conflict (vendor_id, category_id) do update
  set is_main = true,
      status = case
        when public.vendor_category_memberships.status = 'removed' then excluded.status
        else public.vendor_category_memberships.status
      end,
      updated_at = now();
  return new;
end;
$$;

drop trigger if exists vendors_ensure_main_category_membership on public.vendors;
create trigger vendors_ensure_main_category_membership
after insert or update of category_id on public.vendors
for each row execute function public.ensure_vendor_main_category_membership();

alter table public.vendor_category_memberships enable row level security;
alter table public.vendor_category_documents enable row level security;
alter table public.vendor_category_subscriptions enable row level security;

drop policy if exists vendor_category_memberships_read on public.vendor_category_memberships;
create policy vendor_category_memberships_read
  on public.vendor_category_memberships for select to authenticated
  using (
    exists (select 1 from public.vendors vendor where vendor.id = vendor_id and vendor.owner_id = auth.uid())
    or public.auth_role() = 'admin'
  );
drop policy if exists vendor_category_documents_read on public.vendor_category_documents;
create policy vendor_category_documents_read
  on public.vendor_category_documents for select to authenticated
  using (
    exists (select 1 from public.vendors vendor where vendor.id = vendor_id and vendor.owner_id = auth.uid())
    or public.auth_role() = 'admin'
  );
drop policy if exists vendor_category_subscriptions_read on public.vendor_category_subscriptions;
create policy vendor_category_subscriptions_read
  on public.vendor_category_subscriptions for select to authenticated
  using (
    exists (select 1 from public.vendors vendor where vendor.id = vendor_id and vendor.owner_id = auth.uid())
    or public.auth_role() = 'admin'
  );

grant select on public.vendor_category_memberships, public.vendor_category_documents,
  public.vendor_category_subscriptions to authenticated;
grant all on public.vendor_category_memberships, public.vendor_category_documents,
  public.vendor_category_subscriptions to service_role;

create or replace function public.vendor_product_category_visible(p_vendor uuid, p_category uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_category is null or exists (
    select 1
    from public.vendor_category_memberships membership
    join public.categories category on category.id = membership.category_id
    where membership.vendor_id = p_vendor
      and membership.category_id = p_category
      and membership.status = 'active'
      and (
        not category.is_restricted
        or exists (
          select 1 from public.vendor_category_documents document
          where document.vendor_id = p_vendor
            and document.category_id = p_category
            and document.status = 'approved'
        )
      )
  );
$$;

revoke all on function public.vendor_product_category_visible(uuid,uuid) from public;
grant execute on function public.vendor_product_category_visible(uuid,uuid) to anon, authenticated, service_role;

drop policy if exists products_read on public.products;
create policy products_read on public.products for select to anon, authenticated using (
  deleted_at is null
  and exists (
    select 1 from public.vendors vendor
    where vendor.id = vendor_id
      and (vendor.status::text in ('active','proxy_approved') or vendor.owner_id = auth.uid())
  )
  and public.vendor_product_category_visible(vendor_id, vendor_business_category_id)
);

drop policy if exists product_images_read on public.product_images;
create policy product_images_read on public.product_images for select to anon, authenticated using (
  exists (
    select 1 from public.products product
    join public.vendors vendor on vendor.id = product.vendor_id
    where product.id = product_id
      and product.deleted_at is null
      and (vendor.status::text in ('active','proxy_approved') or vendor.owner_id = auth.uid())
      and public.vendor_product_category_visible(product.vendor_id, product.vendor_business_category_id)
  )
);

create or replace function public.resolve_vendor_product_category(
  p_vendor uuid,
  p_department uuid,
  p_product_category uuid,
  p_menu_category text,
  p_catalogue_product uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  department_name text;
  catalogue_category_name text;
  catalogue_category_slug text;
  menu_text text := lower(coalesce(p_menu_category, ''));
  resolved_id uuid;
begin
  if p_department is not null then
    select name into department_name from public.shop_catalogue_departments where id = p_department;
  end if;
  if p_catalogue_product is not null then
    select coalesce(department_name, department.name), category.name, category.slug
    into department_name, catalogue_category_name, catalogue_category_slug
    from public.shop_catalogue_products product
    join public.shop_catalogue_departments department on department.id = product.department_id
    left join public.shop_catalogue_categories category on category.id = product.category_id
    where product.id = p_catalogue_product;
  elsif p_product_category is not null then
    select name, slug into catalogue_category_name, catalogue_category_slug
    from public.shop_catalogue_categories where id = p_product_category;
  end if;

  select membership.category_id into resolved_id
  from public.vendor_category_memberships membership
  join public.categories category on category.id = membership.category_id
  where membership.vendor_id = p_vendor
    and membership.status = 'active'
    and (
      category.slug in ('local-markets','livestock')
      or
      not exists (
        select 1 from public.vendor_category_assignments assignment
        join public.categories child on child.id = assignment.category_id
        where assignment.vendor_id = p_vendor and child.parent_id = membership.category_id
      )
      or exists (
        select 1
        from public.vendor_category_assignments assignment
        join public.categories child on child.id = assignment.category_id
        where assignment.vendor_id = p_vendor
          and child.parent_id = membership.category_id
          and (
            lower(coalesce(catalogue_category_slug, '')) = lower(child.slug)
            or lower(coalesce(catalogue_category_name, '')) = lower(child.name)
            or lower(coalesce(menu_text, '')) like '%' || lower(child.name) || '%'
            or (child.slug = 'spaza-pantry' and lower(coalesce(catalogue_category_name, '')) like '%pantry%')
            or (child.slug = 'spaza-drinks-snacks' and lower(coalesce(department_name, '')) in ('drinks & juices','snacks & sweets'))
            or (child.slug = 'spaza-household' and lower(coalesce(department_name, '')) = 'cleaning & household')
            or (child.slug = 'beer-ciders' and lower(coalesce(catalogue_category_name, '')) ~ '(beer|cider)')
            or (child.slug = 'wine-spirits' and lower(coalesce(catalogue_category_name, '')) ~ '(wine|spirit)')
            or (child.slug = 'charging-power' and lower(coalesce(catalogue_category_name, '')) ~ '(charg|power|cable)')
            or (child.slug = 'audio-speakers' and lower(coalesce(catalogue_category_name, '')) ~ '(audio|speaker|headphone)')
            or (child.slug = 'phone-protection-mounts' and lower(coalesce(catalogue_category_name, '')) ~ '(phone|protection|case|mount)')
            or (child.slug = 'storage-gaming-pc' and lower(coalesce(catalogue_category_name, '')) ~ '(storage|gaming|pc|computer)')
            or (child.slug = 'small-appliances-lighting' and lower(coalesce(catalogue_category_name, '')) ~ '(appliance|lighting|light)')
          )
      )
    )
    and case
      when category.slug = 'electronics-accessories' then department_name = 'Electronics & Accessories'
      when category.slug in ('hubbly-products','hubbly','shisha')
        then department_name in ('Vapes & Nicotine (18+)', 'Wine, Beer & Spirits (18+)')
      when category.slug in ('liquor-stores','liquor')
        then department_name = 'Wine, Beer & Spirits (18+)'
      when category.slug in ('spaza-shops','groceries-retail','groceries-fresh-produce')
        then department_name in (
          'Pantry','Drinks & Juices','Coffee, Tea & Hot Drinks','Snacks & Sweets','Bakery',
          'Fresh Produce','Dairy & Eggs','Cleaning & Household','Personal Care','Baby & Mom',
          'Meat & Poultry','Frozen','Fish & Seafood'
        )
      when category.slug = 'home-garden-nurseries'
        then department_name in ('Garden & Pool','Pet Supplies')
      when category.slug in ('butchery','butcheries')
        then department_name in ('Butchery','Meat & Poultry','Fish & Seafood')
      else (
        department_name is null
        and (
          menu_text like '%' || lower(replace(category.name, '&', 'and')) || '%'
          or lower(replace(category.slug, '-', ' ')) like '%' || menu_text || '%'
        )
      )
    end
  order by membership.is_main desc, membership.created_at
  limit 1;

  if resolved_id is null then
    select membership.category_id into resolved_id
    from public.vendor_category_memberships membership
    where membership.vendor_id = p_vendor
      and membership.status = 'active'
      and membership.is_main
      and department_name is null
    limit 1;
  end if;
  return resolved_id;
end;
$$;

create or replace function public.enforce_vendor_product_category()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  chosen_category uuid;
  membership_status text;
  category_restricted boolean;
  document_status text;
begin
  chosen_category := coalesce(
    new.vendor_business_category_id,
    public.resolve_vendor_product_category(
      new.vendor_id, new.department_id, new.category_id, new.menu_category, new.catalogue_product_id
    )
  );
  if chosen_category is null then raise exception 'vendor_product_category_not_approved'; end if;

  select membership.status, category.is_restricted
  into membership_status, category_restricted
  from public.vendor_category_memberships membership
  join public.categories category on category.id = membership.category_id
  where membership.vendor_id = new.vendor_id and membership.category_id = chosen_category;
  if membership_status is distinct from 'active' then raise exception 'vendor_product_category_not_approved'; end if;

  if category_restricted then
    select document.status into document_status
    from public.vendor_category_documents document
    where document.vendor_id = new.vendor_id and document.category_id = chosen_category;
    if document_status is distinct from 'approved' then raise exception 'vendor_restricted_category_not_approved'; end if;
  end if;

  new.vendor_business_category_id := chosen_category;
  return new;
end;
$$;

drop trigger if exists products_enforce_vendor_category_insert on public.products;
create trigger products_enforce_vendor_category_insert
before insert on public.products for each row execute function public.enforce_vendor_product_category();
drop trigger if exists products_enforce_vendor_category_update on public.products;
create trigger products_enforce_vendor_category_update
before update of vendor_id, vendor_business_category_id, department_id, menu_category, catalogue_product_id
on public.products for each row execute function public.enforce_vendor_product_category();

create or replace function public.lock_expired_vendor_categories()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  locked_count integer := 0;
  changed_count integer := 0;
begin
  update public.vendor_category_memberships membership
  set status = 'locked', updated_at = now()
  where membership.status = 'past_due'
    and membership.past_due_since <= now() - interval '7 days';
  get diagnostics locked_count = row_count;

  update public.vendor_category_memberships membership
  set status = 'locked', updated_at = now()
  where membership.status = 'active'
    and not membership.is_main
    and membership.notice_until is not null
    and membership.notice_until <= now()
    and not exists (
      select 1 from public.vendor_category_subscriptions subscription
      where subscription.vendor_id = membership.vendor_id
        and subscription.category_id = membership.category_id
        and subscription.status in ('active','cancel_at_period_end')
        and subscription.current_period_end > now()
    );
  get diagnostics changed_count = row_count;
  locked_count := locked_count + changed_count;
  return locked_count;
end;
$$;

revoke all on function public.resolve_vendor_product_category(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.resolve_vendor_product_category(uuid,uuid,uuid,text,uuid) to service_role;
revoke all on function public.enforce_vendor_product_category() from public, anon, authenticated;
revoke all on function public.ensure_vendor_main_category_membership() from public, anon, authenticated;
revoke all on function public.lock_expired_vendor_categories() from public, anon, authenticated;
grant execute on function public.lock_expired_vendor_categories() to service_role;

notify pgrst, 'reload schema';
commit;
