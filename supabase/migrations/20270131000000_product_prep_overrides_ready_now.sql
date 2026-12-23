create or replace function public.enforce_catalogue_product_readiness()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.catalogue_product_id is not null then
    new.ready_now := true;
    new.prep_minutes := null;
  elsif new.prep_minutes is not null then
    new.ready_now := false;
  end if;
  return new;
end;
$$;

update public.products
set ready_now = false
where catalogue_product_id is null
  and ready_now
  and prep_minutes is not null;
