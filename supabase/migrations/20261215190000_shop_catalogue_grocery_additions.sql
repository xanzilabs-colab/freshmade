insert into public.shop_catalogue_departments (name, sort_order, is_active)
values
  ('Coffee, Tea & Hot Drinks', 25, true),
  ('Maize', 75, true)
on conflict (name) do nothing;

insert into public.shop_catalogue_categories (department_id, name, sort_order, is_active)
select department.id, category.name, category.sort_order, true
from public.shop_catalogue_departments department
cross join (values
  ('Personal Care', 'Bath, Shower & Soap', 10),
  ('Personal Care', 'Beauty & Skin', 20),
  ('Personal Care', 'Body Care', 30),
  ('Personal Care', 'Deodorants', 40),
  ('Personal Care', 'Facial Care', 50),
  ('Personal Care', 'Hair Care', 60),
  ('Personal Care', 'Oral Care', 70),
  ('Personal Care', 'Sanitary Products', 80),
  ('Personal Care', 'Sexual Health', 90),
  ('Personal Care', 'Shaving', 100),
  ('Pantry & Dry Goods', 'Breakfast Cereals, Porridge & Pap', 10),
  ('Pantry & Dry Goods', 'Cans, Tins & Jars', 20),
  ('Pantry & Dry Goods', 'Condiments, Sauces & Marinades', 30),
  ('Pantry & Dry Goods', 'Cook-In Sauces & Kits', 40),
  ('Pantry & Dry Goods', 'Crackers & Crispbreads', 50),
  ('Pantry & Dry Goods', 'Custard, Jellies & Puddings', 60),
  ('Pantry & Dry Goods', 'Flour & Baking', 70),
  ('Pantry & Dry Goods', 'Health Foods', 80),
  ('Pantry & Dry Goods', 'Herbs, Spices & Seasoning', 90),
  ('Pantry & Dry Goods', 'Jams, Honey & Spreads', 100),
  ('Pantry & Dry Goods', 'Long Life Milk & Dairy Alternatives', 110),
  ('Pantry & Dry Goods', 'Oils, Salad Dressing & Vinegars', 120),
  ('Pantry & Dry Goods', 'Packed Soup, Stocks & Gravy', 130),
  ('Pantry & Dry Goods', 'Pasta, Rice, Grains & Legumes', 140),
  ('Pantry & Dry Goods', 'Sugar & Sweeteners', 150),
  ('Baby', 'Baby Food & Formula', 10),
  ('Baby', 'Baby Toiletries', 20),
  ('Coffee, Tea & Hot Drinks', 'Beans, Ground & Capsules', 10),
  ('Coffee, Tea & Hot Drinks', 'Coffee Creamer & Milk Powders', 20),
  ('Coffee, Tea & Hot Drinks', 'Coffee Syrups & Accessories', 30),
  ('Coffee, Tea & Hot Drinks', 'Creamers & Milk Powders', 40),
  ('Coffee, Tea & Hot Drinks', 'Instant Coffees', 50),
  ('Coffee, Tea & Hot Drinks', 'Powdered Drinks', 60),
  ('Coffee, Tea & Hot Drinks', 'Teas', 70),
  ('Maize', 'White', 10),
  ('Maize', 'Brown', 20)
) as category(department_name, name, sort_order)
where department.name = category.department_name
on conflict (department_id, name) do nothing;
