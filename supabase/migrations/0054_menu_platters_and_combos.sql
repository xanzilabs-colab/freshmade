update public.products
set menu_category = 'Platters'
where lower(btrim(menu_category)) in ('platter', 'platters')
  and menu_category <> 'Platters';

update public.products
set menu_category = 'Combos'
where lower(btrim(menu_category)) in ('combo', 'combos')
  and menu_category <> 'Combos';

create index if not exists products_vendor_menu_category_idx
  on public.products (vendor_id, menu_category)
  where deleted_at is null;
