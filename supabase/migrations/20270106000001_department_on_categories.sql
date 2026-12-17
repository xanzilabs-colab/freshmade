do $$
begin
  if not exists (select 1 from pg_type where typname = 'department') then
    execute 'create type department as enum (''food'', ''shop'', ''gardens_local_market'')';
  end if;
end
$$;

alter table public.categories add column if not exists department department;

update public.categories set department = 'food'
where slug in (
  'shisanyama-braai','braai-plates','hot-plates','slap-chips-sides',
  'street-food-kotas','kotas','bunny-chows','slap-chips',
  'traditional-plates','stews-pap','offal-walkaways','mogodu-tripe',
  'walkaways-chicken-feet-heads','skopo-smiley','bakeries-cafes',
  'muffins-cupcakes','whole-cakes-slices','fresh-bakes','bakery-desserts',
  'desserts-ice-cream','frozen-treats','dessert-cups','ice-cream-treats',
  'restaurants-fast-food','restaurants-takeaways','burgers-fast-food-mains',
  'fries-chips','fast-food','fried-chicken','flame-grilled-chicken','burgers',
  'pizza','portuguese-cuisine','grills-ribs','seafood','sandwiches-wraps',
  'family-dining','cafes-coffee','healthy-salads','traditional-food',
  'african-cuisine','indian-cuisine','chinese-cuisine','asian-cuisine-sushi',
  'mexican-cuisine','breakfast-brunch','vegetarian-vegan','meal-prep-catering'
) or name in (
  'Shisanyama & Braai','Street Food & Kotas','Traditional Plates',
  'Offal & Walkaways','Bakeries & Cafés','Desserts & Ice Cream',
  'Restaurants & Fast Food','Restaurants & Takeaways'
);

update public.categories set department = 'gardens_local_market'
where slug in (
  'groceries-fresh-produce','fresh-veg-herbs','garden-fresh','fruit-veg-shops',
  'home-garden-nurseries','plants-garden-stuff','healthy-salads'
) or name in (
  'Groceries & Fresh Produce','Fresh Veg & Herbs','Garden Fresh',
  'Fruit & Veg Shops','Home & Garden Nurseries','Plants & Garden Stuff'
);

update public.categories set department = 'shop'
where department is null and (
  slug in (
    'groceries-retail','supermarkets','convenience-stores','spaza-shops',
    'spaza-pantry','spaza-drinks-snacks','spaza-househouse',
    'spaza-household','butcheries','prepared-foods-deli','specialty-food-shops',
    'beverages-snacks','drinks-snacks','liquor-stores','beer-ciders',
    'wine-spirits','hubbly-products','hubbly-devices','hubbly-accessories',
    'livestock','live-chicken','cow','lamb-sheep','goat'
  )
  or name in (
    'Groceries & Retail','Supermarkets','Convenience Stores','Spaza Shops',
    'Pantry & Groceries','Drinks & Snacks','Household Essentials',
    'Liquor Stores','Beer & Ciders','Wine & Spirits','Hubbly Products',
    'Hubbly Devices','Hubbly Accessories','Livestock','Live Chicken',
    'Live Stock'
  )
);

do $$
begin
  if exists (select 1 from public.categories where department is null) then
    raise exception 'Every category needs a department before this migration completes';
  end if;
end
$$;

alter table public.categories alter column department set not null;

alter table public.vendors add column if not exists department department;
update public.vendors v set department = c.department
from public.categories c
where v.category_id = c.id;

create or replace function public.sync_vendor_department()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.category_id is not null then
    select department into new.department
    from public.categories
    where id = new.category_id;
  end if;
  return new;
end;
$$;

drop trigger if exists vendors_sync_department on public.vendors;
create trigger vendors_sync_department
before insert or update of category_id on public.vendors
for each row execute function public.sync_vendor_department();

alter table public.shop_catalogue_products
  add column if not exists department department,
  add column if not exists department_override boolean not null default false,
  add column if not exists department_override_reason text;

update public.shop_catalogue_products p
set department = case
  when lower(coalesce(d.name, '')) like '%fresh produce%'
    or lower(coalesce(d.name, '')) like '%garden%'
    or lower(coalesce(d.name, '')) like '%plant%'
    then 'gardens_local_market'::department
  when lower(coalesce(d.name, '')) like '%bakery%'
    or lower(coalesce(d.name, '')) like '%beverage%'
    or lower(coalesce(d.name, '')) like '%juices%'
    or lower(coalesce(d.name, '')) like '%liquor%'
    or lower(coalesce(d.name, '')) like '%hubbly%'
    or lower(coalesce(d.name, '')) like '%pantry%'
    or lower(coalesce(d.name, '')) like '%household%'
    or lower(coalesce(d.name, '')) like '%personal care%'
    or lower(coalesce(d.name, '')) like '%snack%'
    or lower(coalesce(d.name, '')) like '%electronic%'
    or lower(coalesce(d.name, '')) like '%pet%'
    or lower(coalesce(d.name, '')) like '%baby%'
    or lower(coalesce(d.name, '')) like '%maize%'
    or lower(coalesce(d.name, '')) like '%meat%'
    or lower(coalesce(d.name, '')) like '%dairy%'
    or lower(coalesce(d.name, '')) like '%frozen%'
    or lower(coalesce(d.name, '')) like '%coffee%'
    then 'shop'::department
  else 'shop'::department
end
from public.shop_catalogue_departments d
where p.department_id = d.id
  and p.department is null;

update public.shop_catalogue_products
set department = 'shop'::department
where department is null;
