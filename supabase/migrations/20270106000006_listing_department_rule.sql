create or replace function public.enforce_listing_department()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_dept department;
  p_dept department;
  p_override boolean;
begin
  select department into v_dept
  from public.vendors
  where id = (
    select vendor_id
    from public.shop_run_partners
    where id = new.partner_id
  );

  select department, department_override
    into p_dept, p_override
  from public.shop_catalogue_products
  where id = new.catalogue_product_id;

  if p_override is not true and v_dept is distinct from p_dept then
    raise exception 'Vendor department % cannot list a % product', v_dept, p_dept;
  end if;
  return new;
end;
$$;

drop trigger if exists vendor_listing_department on public.shop_catalogue_partner_products;
create trigger vendor_listing_department
before insert or update on public.shop_catalogue_partner_products
for each row execute function public.enforce_listing_department();
