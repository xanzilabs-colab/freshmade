insert into public.shop_catalogue_departments (name, sort_order, is_active)
values ('Electronics', 155, true)
on conflict (name) do nothing;

insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Cellphone Accessories', 10),
  ('Computers & Accessories', 20),
  ('Wearables', 30),
  ('Headphones & Earphones', 40),
  ('Handsets & Tablets', 50)
) as category(name, sort_order)
where department.name = 'Electronics'
on conflict (department_id, name) do nothing;

insert into public.shop_catalogue_products (
  name, brand, size_label, price_cents, image_path, external_id, source_url, department_id, category_id, is_active
)
select
  product.name,
  'Xceed',
  product.size_label,
  product.price_cents,
  product.image_path,
  product.external_id,
  product.source_url,
  department.id,
  category.id,
  true
from public.shop_catalogue_departments department
join public.shop_catalogue_categories category
  on category.department_id = department.id
 and category.name = 'Cellphone Accessories'
cross join (values
  ('Xceed Talk Power Bank 5000mAh', '5000mAh', 19999, '10898844EA', 'https://www.checkers.co.za/product/xceed-talk-power-bank-5000mah-10898844EA', 'https://catalog.sixty60.co.za/v2/files/6a989aa4c4bbb637333382c0?width=320&height=320'),
  ('Xceed Black Dual USB Car Charger', null, 9999, '10532102EA', 'https://www.checkers.co.za/product/xceed-black-dual-usb-car-charger-10532102EA', 'https://catalog.sixty60.co.za/v2/files/6a604433c46aed02e0a37554?width=320&height=320'),
  ('Xceed Talk Black Micro USB Data Cable 1.2m', '1.2m', 4999, '10526698EA', 'https://www.checkers.co.za/product/xceed-talk-black-micro-usb-data-cable-12m-10526698EA', 'https://catalog.sixty60.co.za/v2/files/6a6948cb30db47cbcfa4d936?width=320&height=320'),
  ('Xceed Talk White Quick Charge 3.0 Single Port USB Charger', null, 12999, '10539294EA', 'https://www.checkers.co.za/product/xceed-talk-white-quick-charge-30-single-port-usb-charger-10539294EA', 'https://catalog.sixty60.co.za/v2/files/6a6044321ff69132c54c4320?width=320&height=320'),
  ('Xceed White Travel Charger PD20W + QC3.0', null, 15999, '10794919EA', 'https://www.checkers.co.za/product/xceed-white-travel-charger-pd20w-qc30-10794919EA', 'https://catalog.sixty60.co.za/v2/files/6a604439c46aed02e0a37562?width=320&height=320'),
  ('Xceed Black Type-C To Type-C Cable 1.2m', '1.2m', 5999, '10731087EA', 'https://www.checkers.co.za/product/xceed-black-type-c-to-type-c-cable-12m-10731087EA', 'https://catalog.sixty60.co.za/v2/files/6a6948d6af8ac8a528d1551a?width=320&height=320'),
  ('Xceed Type C To AUX Adaptor 13cm', '13cm', 5999, '10794454EA', 'https://www.checkers.co.za/product/xceed-type-c-to-aux-adaptor-13cm-10794454EA', 'https://catalog.sixty60.co.za/v2/files/6a98a14a5982adeb85ec6ce4?width=320&height=320'),
  ('Xceed Talk Black USB 2.0 To Type-C Data Cable 1.2m', '1.2m', 4999, '10455790EA', 'https://www.checkers.co.za/product/xceed-talk-black-usb-20-to-type-c-data-cable-12m-10455790EA', 'https://catalog.sixty60.co.za/v2/files/6a6948e7b0c8d7e7bebe677a?width=320&height=320'),
  ('Xceed Talk Black AUX Cable 1m', '1m', 4999, '10649147EA', 'https://www.checkers.co.za/product/xceed-talk-black-aux-cable-1m-10649147EA', 'https://catalog.sixty60.co.za/v2/files/6a98a1291e7b86be786332eb?width=320&height=320'),
  ('Xceed Talk Black 3-in-1 USB Data Cable 1.2m', '1.2m', 9999, '10898851EA', 'https://www.checkers.co.za/product/xceed-talk-black-3-in-1-usb-data-cable-12m-10898851EA', 'https://catalog.sixty60.co.za/v2/files/6a694b274705ecdafb25e663?width=320&height=320'),
  ('Xceed Black USB Type-C to Lightning Cable 1.2m', '1.2m', 16999, '10731086EA', 'https://www.checkers.co.za/product/xceed-black-usb-type-c-to-lightning-cable-12m-10731086EA', 'https://catalog.sixty60.co.za/v2/files/6a6948c9705c0e69aeb167ce?width=320&height=320')
) as product(name, size_label, price_cents, external_id, source_url, image_path)
where department.name = 'Electronics'
on conflict (external_id) where external_id is not null do update
set name = excluded.name,
    brand = excluded.brand,
    size_label = excluded.size_label,
    price_cents = excluded.price_cents,
    image_path = excluded.image_path,
    source_url = excluded.source_url,
    department_id = excluded.department_id,
    category_id = excluded.category_id,
    is_active = excluded.is_active;
