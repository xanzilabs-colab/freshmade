update public.vendors as vendor
set logo_path = photos.logo_url,
    cover_path = photos.cover_url
from (values
  ('mmas-home-kitchen',
    'https://images.unsplash.com/photo-1600891964599-f61ba0e24092?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1600891964599-f61ba0e24092?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('unit-b-flame-grill',
    'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('palesas-fresh-bakes',
    'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('morning-rise-bakery',
    'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('kota-corner-lebo',
    'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('bun-chow-stop',
    'https://images.unsplash.com/photo-1565299507177-b0ac66763828?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1565299507177-b0ac66763828?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('lebo-garden-basket',
    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('unit-r-fresh-produce',
    'https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('chill-sip-snacks',
    'https://images.unsplash.com/photo-1543255006-d6395b6f1171?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1543255006-d6395b6f1171?auto=format&fit=crop&w=1200&h=480&q=85'),
  ('lebowakgomo-cool-corner',
    'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=1200&h=480&q=85')
) as photos(slug, logo_url, cover_url)
where vendor.slug = photos.slug
  and vendor.is_demo;

update public.product_images as image
set path = case
  when lower(product.name) like '%chicken stew%' then 'https://images.unsplash.com/photo-1600891964599-f61ba0e24092?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%beef stew%' or lower(product.name) like '%dombolo%' then 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%mogodu%' then 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%chakalaka%' or lower(product.name) like '%beans%' then 'https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%grilled chicken%' or lower(product.name) like '%wings%' or lower(product.name) like '%boerewors%' then 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%kota%' or lower(product.name) like '%bun chow%' then 'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%chips%' then 'https://images.unsplash.com/photo-1565299507177-b0ac66763828?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%bread%' then 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%scone%' or lower(product.name) like '%vetkoek%' or lower(product.name) like '%magwinya%' or lower(product.name) like '%rolls%' then 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%cake%' or lower(product.name) like '%cupcake%' or lower(product.name) like '%muffin%' or lower(product.name) like '%banana loaf%' or lower(product.name) like '%koeksister%' then 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%pie%' or lower(product.name) like '%sandwich%' then 'https://images.unsplash.com/photo-1484723091739-30a097e8f929?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%tomato%' or lower(product.name) like '%pepper%' or lower(product.name) like '%cabbage%' or lower(product.name) like '%spinach%' or lower(product.name) like '%morogo%' or lower(product.name) like '%veg%' or lower(product.name) like '%butternut%' or lower(product.name) like '%potato%' or lower(product.name) like '%onion%' then 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%juice%' then 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=800&h=640&q=82'
  when lower(product.name) like '%drink%' or lower(product.name) like '%water%' or lower(product.name) like '%soda%' or lower(product.name) like '%ginger beer%' or lower(product.name) like '%energy%' then 'https://images.unsplash.com/photo-1543255006-d6395b6f1171?auto=format&fit=crop&w=800&h=640&q=82'
  else 'https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=800&h=640&q=82'
end
from public.products as product
join public.vendors as vendor on vendor.id = product.vendor_id
where image.product_id = product.id
  and vendor.is_demo
  and vendor.slug in (
    'mmas-home-kitchen',
    'unit-b-flame-grill',
    'palesas-fresh-bakes',
    'morning-rise-bakery',
    'kota-corner-lebo',
    'bun-chow-stop',
    'lebo-garden-basket',
    'unit-r-fresh-produce',
    'chill-sip-snacks',
    'lebowakgomo-cool-corner'
  );
