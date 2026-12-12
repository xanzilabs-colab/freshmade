alter table public.checkout_groups
  add column if not exists delivery_location_accuracy_m integer
    check (
      delivery_location_accuracy_m is null
      or delivery_location_accuracy_m between 0 and 100000
    );
