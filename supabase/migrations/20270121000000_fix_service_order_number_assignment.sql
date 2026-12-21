create or replace function public.prevent_service_order_number_change()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if old.service_number is not null
    and new.service_number is distinct from old.service_number then
    raise exception 'service_order_number_is_immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_service_order_number_change()
  from public, anon, authenticated;
