alter table public.vendors
  alter column accepts_delivery set default true,
  alter column accepts_collection set default true;
