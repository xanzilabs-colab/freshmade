create or replace function public.enforce_catalogue_product_readiness()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.catalogue_product_id is not null then
    new.ready_now := true;
    new.prep_minutes := null;
  end if;
  return new;
end;
$$;

drop trigger if exists products_enforce_catalogue_readiness on public.products;
create trigger products_enforce_catalogue_readiness
before insert or update of catalogue_product_id, ready_now, prep_minutes
on public.products
for each row execute function public.enforce_catalogue_product_readiness();

update public.products
set ready_now = true,
    prep_minutes = null
where catalogue_product_id is not null
  and (not ready_now or prep_minutes is not null);
