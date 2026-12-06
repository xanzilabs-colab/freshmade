alter table products
  add column if not exists menu_category text not null default 'Other';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'products_menu_category_valid'
  ) then
    alter table products
      add constraint products_menu_category_valid
      check (char_length(btrim(menu_category)) between 1 and 40);
  end if;
end $$;

update products p
set menu_category = case
  when v.slug in ('mmas-home-kitchen', 'unit-b-flame-grill') then
    case when lower(p.name) like '%chips%' then 'Sides' else 'Main Meals' end
  when v.slug in ('palesas-fresh-bakes', 'morning-rise-bakery') then
    case when lower(p.name) like '%cupcake%'
           or lower(p.name) like '%muffin%'
           or lower(p.name) like '%banana loaf%'
           or lower(p.name) like '%cinnamon roll%'
           or lower(p.name) like '%koeksister%'
         then 'Desserts' else 'Baked Goods' end
  when v.slug in ('kota-corner-lebo', 'bun-chow-stop') then
    case when lower(p.name) like '%chips%' and lower(p.name) not like '%kota%'
         then 'Sides' else 'Kotas' end
  when v.slug in ('lebo-garden-basket', 'unit-r-fresh-produce') then 'Fresh Produce'
  when v.slug in ('chill-sip-snacks', 'lebowakgomo-cool-corner') then
    case when lower(p.name) like '%water%'
           or lower(p.name) like '%juice%'
           or lower(p.name) like '%ginger beer%'
           or lower(p.name) like '%soda%'
           or lower(p.name) like '%drink%'
           or lower(p.name) like '%energy drink%'
         then 'Drinks' else 'Snacks' end
  else 'Other'
end
from vendors v
where p.vendor_id = v.id
  and v.is_demo
  and p.menu_category = 'Other';
