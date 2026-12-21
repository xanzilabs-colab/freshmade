-- Rollback for 20270121000003_catalogue_hierarchy_rebuild.sql
-- Run only after confirming it is safe to remove subcategory assignments.
begin;

alter table public.products
  drop column if exists subcategory_id;
alter table public.shop_catalogue_products
  drop column if exists subcategory_id;

drop table if exists public.shop_catalogue_category_review;
drop table if exists public.catalogue_legacy_category_map;
drop table if exists public.shop_catalogue_subcategories;

alter table public.shop_catalogue_departments
  drop column if exists slug;
alter table public.shop_catalogue_categories
  drop column if exists slug;

update public.shop_catalogue_departments set is_active = true;
update public.shop_catalogue_categories set is_active = true;

commit;
