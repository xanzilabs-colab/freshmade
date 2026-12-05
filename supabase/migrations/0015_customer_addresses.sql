create view customer_address_details
with (security_invoker = true) as
select id, customer_id, label, landmark, note, is_default, created_at,
       st_y(location::geometry) as lat,
       st_x(location::geometry) as lng
from customer_addresses;

revoke all on customer_address_details from public, anon, authenticated;
grant select on customer_address_details to service_role;

with ranked_defaults as (
  select id, row_number() over (partition by customer_id order by created_at desc, id) as rank
  from customer_addresses
  where is_default
)
update customer_addresses
set is_default = false
where id in (select id from ranked_defaults where rank > 1);

create unique index customer_addresses_one_default_per_customer
  on customer_addresses (customer_id)
  where is_default;

create or replace function save_customer_address(
  p_customer uuid,
  p_id uuid,
  p_label text,
  p_lat double precision,
  p_lng double precision,
  p_landmark text,
  p_note text,
  p_is_default boolean
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_id is null then
    insert into customer_addresses (customer_id, label, location, landmark, note, is_default)
    values (p_customer, p_label, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_landmark, p_note, false)
    returning id into v_id;
  else
    update customer_addresses
    set label = p_label,
        location = st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
        landmark = p_landmark,
        note = p_note
    where id = p_id and customer_id = p_customer
    returning id into v_id;
    if v_id is null then
      raise exception 'Address not found';
    end if;
  end if;

  if p_is_default then
    update customer_addresses set is_default = false where customer_id = p_customer and id <> v_id;
    update customer_addresses set is_default = true where id = v_id and customer_id = p_customer;
  elsif not exists (select 1 from customer_addresses where customer_id = p_customer and is_default) then
    update customer_addresses set is_default = true where id = v_id and customer_id = p_customer;
  end if;

  return v_id;
end;
$$;

create or replace function delete_customer_address(p_customer uuid, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_was_default boolean;
begin
  delete from customer_addresses
  where id = p_id and customer_id = p_customer
  returning is_default into v_was_default;

  if not found then
    return false;
  end if;

  if v_was_default then
    update customer_addresses
    set is_default = true
    where id = (
      select id from customer_addresses
      where customer_id = p_customer
      order by created_at desc
      limit 1
    );
  end if;

  return true;
end;
$$;

revoke all on function save_customer_address(uuid, uuid, text, double precision, double precision, text, text, boolean) from public, anon, authenticated;
revoke all on function delete_customer_address(uuid, uuid) from public, anon, authenticated;
grant execute on function save_customer_address(uuid, uuid, text, double precision, double precision, text, text, boolean) to service_role;
grant execute on function delete_customer_address(uuid, uuid) to service_role;
