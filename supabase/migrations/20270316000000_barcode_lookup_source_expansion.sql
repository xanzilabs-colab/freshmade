begin;

alter table public.barcode_cache
  add column if not exists category text;

alter table public.barcode_cache
  drop constraint if exists barcode_cache_source_check,
  add constraint barcode_cache_source_check
    check (source in (
      'own-catalogue',
      'upcitemdb',
      'open-products-facts',
      'open-food-facts',
      'open-beauty-facts',
      'open-pet-food-facts'
    ));

notify pgrst, 'reload schema';
commit;
