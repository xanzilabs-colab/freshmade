alter table vendors
  add column if not exists is_demo boolean not null default false;

insert into categories(slug, name, emoji, sort_order, is_active)
values ('kotas', 'Kotas', '🥪', 5, true)
on conflict (slug) do update
set name = excluded.name, emoji = excluded.emoji, sort_order = excluded.sort_order, is_active = true;

insert into vendors (
  id, slug, business_name, description, category_id, logo_path, cover_path, whatsapp_e164,
  status, is_checked_in, accepts_delivery, accepts_collection, default_prep_minutes,
  public_area_label, is_demo
)
select seed.id, seed.slug, seed.business_name, seed.description, categories.id,
       seed.logo_path, seed.cover_path, seed.phone, 'active', true, true, true, seed.prep_minutes,
       seed.area, true
from (values
  ('18000000-0000-4000-8000-000000000001'::uuid, 'mmas-home-kitchen', 'Mma''s Home Kitchen', 'Comforting plates of pap, slow-cooked stews and proper chakalaka, made fresh in Unit A.', 'hot-plates', '/demo/logos/mmas-home-kitchen.svg', '/demo/covers/hot-plates.svg', 'DEMO-NOT-CONTACTABLE-001', 25, 'Unit A'),
  ('18000000-0000-4000-8000-000000000002'::uuid, 'unit-b-flame-grill', 'Unit B Flame Grill', 'Flame-grilled chicken and meat with generous portions and your choice of sides.', 'hot-plates', '/demo/logos/unit-b-flame-grill.svg', '/demo/covers/hot-plates.svg', 'DEMO-NOT-CONTACTABLE-002', 25, 'Unit B'),
  ('18000000-0000-4000-8000-000000000003'::uuid, 'palesas-fresh-bakes', 'Palesa''s Fresh Bakes', 'Small-batch scones, vetkoek and sweet treats baked fresh in Unit C.', 'fresh-bakes', '/demo/logos/palesas-fresh-bakes.svg', '/demo/covers/fresh-bakes.svg', 'DEMO-NOT-CONTACTABLE-003', 20, 'Unit C'),
  ('18000000-0000-4000-8000-000000000004'::uuid, 'morning-rise-bakery', 'Morning Rise Bakery', 'Warm bread, koeksisters and bakery favourites for breakfast or a lekker afternoon tea.', 'fresh-bakes', '/demo/logos/morning-rise-bakery.svg', '/demo/covers/fresh-bakes.svg', 'DEMO-NOT-CONTACTABLE-004', 20, 'Unit F'),
  ('18000000-0000-4000-8000-000000000005'::uuid, 'kota-corner-lebo', 'Kota Corner Lebo', 'Proper quarter, half and full kotas loaded with chips, atchar and all your favourite fillings.', 'kotas', '/demo/logos/kota-corner-lebo.svg', '/demo/covers/kotas.svg', 'DEMO-NOT-CONTACTABLE-005', 15, 'Central Lebowakgomo'),
  ('18000000-0000-4000-8000-000000000006'::uuid, 'bun-chow-stop', 'Bun Chow Stop', 'South African kota bun chows, slap chips and cold drinks made to order.', 'kotas', '/demo/logos/bun-chow-stop.svg', '/demo/covers/kotas.svg', 'DEMO-NOT-CONTACTABLE-006', 15, 'Sepanapudi'),
  ('18000000-0000-4000-8000-000000000007'::uuid, 'lebo-garden-basket', 'Lebo Garden Basket', 'Seasonal leafy greens and fresh garden vegetables sourced from local growers.', 'garden-fresh', '/demo/logos/lebo-garden-basket.svg', '/demo/covers/garden-fresh.svg', 'DEMO-NOT-CONTACTABLE-007', 15, 'Unit R'),
  ('18000000-0000-4000-8000-000000000008'::uuid, 'unit-r-fresh-produce', 'Unit R Fresh Produce', 'Everyday vegetables, herbs and family-size produce bundles, picked fresh.', 'garden-fresh', '/demo/logos/unit-r-fresh-produce.svg', '/demo/covers/garden-fresh.svg', 'DEMO-NOT-CONTACTABLE-008', 15, 'Unit R'),
  ('18000000-0000-4000-8000-000000000009'::uuid, 'chill-sip-snacks', 'Chill Sip & Snacks', 'Cold drinks and quick snacks for the walk home or a relaxed afternoon.', 'drinks-snacks', '/demo/logos/chill-sip-snacks.svg', '/demo/covers/drinks-snacks.svg', 'DEMO-NOT-CONTACTABLE-009', 10, 'Unit B'),
  ('18000000-0000-4000-8000-000000000010'::uuid, 'lebowakgomo-cool-corner', 'Lebowakgomo Cool Corner', 'Cold refreshments, crunchy snacks and sweet little treats for the whole family.', 'drinks-snacks', '/demo/logos/lebowakgomo-cool-corner.svg', '/demo/covers/drinks-snacks.svg', 'DEMO-NOT-CONTACTABLE-010', 10, 'Central Lebowakgomo')
) as seed(id, slug, business_name, description, category_slug, logo_path, cover_path, phone, prep_minutes, area)
join categories on categories.slug = seed.category_slug
on conflict (slug) do update set
  business_name = excluded.business_name,
  description = excluded.description,
  category_id = excluded.category_id,
  logo_path = excluded.logo_path,
  cover_path = excluded.cover_path,
  status = 'active',
  is_checked_in = true,
  accepts_delivery = true,
  accepts_collection = true,
  default_prep_minutes = excluded.default_prep_minutes,
  public_area_label = excluded.public_area_label,
  is_demo = true;

insert into vendor_private (
  vendor_id, location, approx_location, location_accuracy_m, location_source,
  location_note, landmark_note, location_confirmed_at
)
select vendors.id,
       st_setsrid(st_makepoint(seed.lng, seed.lat), 4326)::geography,
       st_setsrid(st_makepoint(seed.lng + 0.001, seed.lat + 0.001), 4326)::geography,
       75, 'app_pin', seed.area, 'Fictional demo location; confirm the real pin before launch.', now()
from (values
  ('mmas-home-kitchen', 29.5000::double precision, -24.2000::double precision, 'Unit A'),
  ('unit-b-flame-grill', 29.5030, -24.1985, 'Unit B'),
  ('palesas-fresh-bakes', 29.4960, -24.2015, 'Unit C'),
  ('morning-rise-bakery', 29.5050, -24.2030, 'Unit F'),
  ('kota-corner-lebo', 29.4990, -24.1970, 'Central Lebowakgomo'),
  ('bun-chow-stop', 29.4920, -24.1980, 'Sepanapudi'),
  ('lebo-garden-basket', 29.5070, -24.2010, 'Unit R'),
  ('unit-r-fresh-produce', 29.4940, -24.2040, 'Unit R'),
  ('chill-sip-snacks', 29.5020, -24.2050, 'Unit B'),
  ('lebowakgomo-cool-corner', 29.4970, -24.1960, 'Central Lebowakgomo')
) as seed(slug, lng, lat, area)
join vendors on vendors.slug = seed.slug
on conflict (vendor_id) do update set
  location = excluded.location,
  approx_location = excluded.approx_location,
  location_accuracy_m = excluded.location_accuracy_m,
  location_source = excluded.location_source,
  location_note = excluded.location_note,
  landmark_note = excluded.landmark_note,
  location_confirmed_at = excluded.location_confirmed_at;

insert into products (
  id, vendor_id, name, description, price_cents, is_available, ready_now, sort_order
)
select md5(vendors.slug || ':' || menu.name)::uuid, vendors.id, menu.name, menu.description,
       menu.price_cents, true, true, menu.sort_order
from (values
  ('mmas-home-kitchen', '[{"name":"Chicken stew, pap & chakalaka","description":"Tender chicken stew with pap and a scoop of chakalaka.","price_cents":8500,"sort_order":1},{"name":"Beef stew & pap","description":"Slow-cooked beef in rich gravy, served with pap.","price_cents":9500,"sort_order":2},{"name":"Mogodu & pap","description":"Traditional tripe stew with pap and greens.","price_cents":9000,"sort_order":3},{"name":"Dombolo & beef stew","description":"Steamed dumpling with hearty beef stew.","price_cents":9800,"sort_order":4},{"name":"Chakalaka, beans & pap","description":"A filling meat-free plate with spicy chakalaka.","price_cents":6200,"sort_order":5}]'::jsonb),
  ('unit-b-flame-grill', '[{"name":"Quarter flame-grilled chicken & chips","description":"Grilled quarter chicken with golden chips.","price_cents":7800,"sort_order":1},{"name":"Boerewors, pap & relish","description":"Grilled boerewors served with pap and tomato relish.","price_cents":7200,"sort_order":2},{"name":"BBQ chicken wings (6)","description":"Sticky BBQ wings with a side of chips.","price_cents":8500,"sort_order":3},{"name":"Grilled chicken combo","description":"Half chicken, pap and chakalaka.","price_cents":11500,"sort_order":4},{"name":"Large slap chips","description":"A generous portion of soft-centred chips.","price_cents":3500,"sort_order":5}]'::jsonb),
  ('palesas-fresh-bakes', '[{"name":"Fresh scone","description":"One soft, golden homemade scone.","price_cents":1200,"sort_order":1},{"name":"Vetkoek with mince","description":"Golden vetkoek filled with savoury mince.","price_cents":2800,"sort_order":2},{"name":"Magwinya (3)","description":"Three fluffy South African fat cakes.","price_cents":1800,"sort_order":3},{"name":"Banana loaf slice","description":"Moist banana loaf baked in small batches.","price_cents":2200,"sort_order":4},{"name":"Vanilla cupcake","description":"Vanilla cupcake with a swirl of buttercream.","price_cents":2000,"sort_order":5}]'::jsonb),
  ('morning-rise-bakery', '[{"name":"Fresh white bread loaf","description":"Soft, freshly baked everyday loaf.","price_cents":2800,"sort_order":1},{"name":"Cinnamon rolls (2)","description":"Two soft rolls with cinnamon sugar icing.","price_cents":3500,"sort_order":2},{"name":"Koeksisters (3)","description":"Traditional syrup-soaked twists.","price_cents":2500,"sort_order":3},{"name":"Chicken pie","description":"Golden pastry filled with creamy chicken.","price_cents":3200,"sort_order":4},{"name":"Chocolate muffin","description":"Rich chocolate muffin baked fresh today.","price_cents":2200,"sort_order":5}]'::jsonb),
  ('kota-corner-lebo', '[{"name":"Classic quarter kota","description":"Quarter loaf filled with slap chips, polony, atchar and sauce.","price_cents":4500,"sort_order":1},{"name":"Russian & egg kota","description":"Quarter kota with Russian sausage, egg, chips and atchar.","price_cents":6200,"sort_order":2},{"name":"Cheese-and-egg kota","description":"A loaded kota with melted cheese, egg, chips and atchar.","price_cents":5800,"sort_order":3},{"name":"Full house kota","description":"Big kota loaded with Russian, polony, egg, cheese, chips and atchar.","price_cents":8500,"sort_order":4},{"name":"Slap chips","description":"Fresh-cut soft-centred chips with seasoning.","price_cents":2800,"sort_order":5},{"name":"Kota & cold drink combo","description":"Classic quarter kota with a chilled 500 ml drink.","price_cents":5900,"sort_order":6}]'::jsonb),
  ('bun-chow-stop', '[{"name":"Chicken mayo quarter kota","description":"Quarter loaf with chicken mayo, chips and a little atchar.","price_cents":5800,"sort_order":1},{"name":"Russian, egg & cheese kota","description":"A hearty kota with Russian, fried egg, cheese and chips.","price_cents":7200,"sort_order":2},{"name":"Polony & atchar kota","description":"The classic polony, chips, atchar and sauce combination.","price_cents":4200,"sort_order":3},{"name":"Big bun chow","description":"Full loaf loaded with chips, Russian, egg, cheese and atchar.","price_cents":9200,"sort_order":4},{"name":"Cheesy chips","description":"Golden chips topped with melted cheese.","price_cents":4200,"sort_order":5},{"name":"Kota, chips & drink","description":"Russian-and-egg kota, a side of chips and a cold drink.","price_cents":8900,"sort_order":6}]'::jsonb),
  ('lebo-garden-basket', '[{"name":"Fresh spinach bunch","description":"A generous bunch of locally grown spinach.","price_cents":1800,"sort_order":1},{"name":"Tomatoes (1 kg)","description":"Ripe seasonal tomatoes, sold by the kilogram.","price_cents":3200,"sort_order":2},{"name":"Green peppers (3)","description":"Three crisp green peppers for your kitchen.","price_cents":2200,"sort_order":3},{"name":"Seasonal veg bundle","description":"A mixed bundle of fresh vegetables for the family.","price_cents":6500,"sort_order":4},{"name":"Butternut squash","description":"One fresh whole butternut squash.","price_cents":2800,"sort_order":5}]'::jsonb),
  ('unit-r-fresh-produce', '[{"name":"Potatoes (2 kg)","description":"A two-kilogram bag of everyday potatoes.","price_cents":4200,"sort_order":1},{"name":"Onions (1 kg)","description":"A kilogram of fresh brown onions.","price_cents":2500,"sort_order":2},{"name":"Fresh cabbage","description":"One firm, locally sourced cabbage.","price_cents":3000,"sort_order":3},{"name":"Morogo & spinach mix","description":"A fresh leafy greens mix, ready to cook.","price_cents":2800,"sort_order":4},{"name":"Soup veg pack","description":"Seasonal vegetables bundled for a family pot.","price_cents":5800,"sort_order":5}]'::jsonb),
  ('chill-sip-snacks', '[{"name":"Stoney Ginger Beer (500 ml)","description":"Chilled fizzy ginger beer.","price_cents":1800,"sort_order":1},{"name":"Still water (500 ml)","description":"Cold bottled still water.","price_cents":1200,"sort_order":2},{"name":"Fruit juice (1 L)","description":"A family-size fruit juice.","price_cents":2800,"sort_order":3},{"name":"Potato crisps","description":"A packet of crunchy salted crisps.","price_cents":1600,"sort_order":4},{"name":"Fresh popcorn","description":"A sharing bag of freshly popped popcorn.","price_cents":1800,"sort_order":5}]'::jsonb),
  ('lebowakgomo-cool-corner', '[{"name":"Cream soda (500 ml)","description":"A chilled South African cream soda.","price_cents":1800,"sort_order":1},{"name":"Orange juice (1 L)","description":"Orange juice to share at home.","price_cents":3000,"sort_order":2},{"name":"Energy drink (500 ml)","description":"A cold energy drink.","price_cents":2600,"sort_order":3},{"name":"Roasted peanuts","description":"A savoury packet of roasted peanuts.","price_cents":1500,"sort_order":4},{"name":"Chocolate biscuits","description":"A packet of chocolate biscuits for tea time.","price_cents":2200,"sort_order":5}]'::jsonb)
) as seed(slug, menu)
join vendors on vendors.slug = seed.slug
cross join lateral jsonb_to_recordset(seed.menu) as menu(name text, description text, price_cents int, sort_order int)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  price_cents = excluded.price_cents,
  is_available = true,
  ready_now = true,
  sort_order = excluded.sort_order,
  deleted_at = null;

insert into product_images (id, product_id, path, sort_order)
select md5(products.id::text || ':demo-image')::uuid, products.id,
       '/demo/menus/' || categories.slug || '.svg', 0
from products
join vendors on vendors.id = products.vendor_id
join categories on categories.id = vendors.category_id
where vendors.is_demo and vendors.slug in (
  'mmas-home-kitchen', 'unit-b-flame-grill', 'palesas-fresh-bakes', 'morning-rise-bakery',
  'kota-corner-lebo', 'bun-chow-stop', 'lebo-garden-basket', 'unit-r-fresh-produce',
  'chill-sip-snacks', 'lebowakgomo-cool-corner'
)
on conflict (id) do update set path = excluded.path, sort_order = excluded.sort_order;
