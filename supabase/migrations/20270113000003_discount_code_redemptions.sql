alter table public.discount_code_campaigns
  drop constraint if exists discount_code_campaigns_code_check;

alter table public.discount_code_campaigns
  add constraint discount_code_campaigns_code_format
  check (code ~ '^[A-Z0-9]{4,8}$' and code ~ '[A-Z]') not valid;

create unique index if not exists discount_code_campaigns_upper_code_uniq
  on public.discount_code_campaigns (upper(code));

create or replace function public.validate_discount_code_format()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.code is not distinct from old.code then
    return new;
  end if;
  if new.code !~ '^[A-Z0-9]{4,8}$'
    or new.code !~ '[A-Z]' then
    raise exception 'invalid_discount_code_format';
  end if;
  return new;
end;
$$;

drop trigger if exists discount_code_campaigns_validate_format on public.discount_code_campaigns;
create trigger discount_code_campaigns_validate_format
before insert or update of code on public.discount_code_campaigns
for each row execute function public.validate_discount_code_format();

create table public.discount_code_redemptions (
  code_id uuid not null references public.discount_code_campaigns(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  checkout_group_id uuid not null references public.checkout_groups(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (code_id, customer_id),
  unique (code_id, checkout_group_id)
);

insert into public.discount_code_redemptions (code_id, customer_id, checkout_group_id, created_at)
select distinct on (promotion.discount_campaign_id, orders.customer_id)
  promotion.discount_campaign_id, orders.customer_id, orders.group_id, orders.created_at
from public.order_items item
join public.promotions promotion on promotion.id = item.promotion_id
join public.orders orders on orders.id = item.order_id
where promotion.discount_campaign_id is not null
  and orders.payment_status = 'paid'
order by promotion.discount_campaign_id, orders.customer_id, orders.created_at, orders.group_id;

alter table public.discount_code_redemptions enable row level security;
revoke all on public.discount_code_redemptions from public, anon, authenticated;
grant select, insert, update, delete on public.discount_code_redemptions to service_role;

create or replace function public.mark_checkout_group_paid(
  p_group uuid,
  p_provider text,
  p_reference text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  checkout public.checkout_groups%rowtype;
  attempt_row public.checkout_attempts%rowtype;
  campaign_id uuid;
  existing_group_id uuid;
  inserted_count integer;
  payment_result text;
begin
  select * into checkout
  from public.checkout_groups
  where id = p_group
  for update;
  if not found then return 'not_found'; end if;

  select * into attempt_row
  from public.checkout_attempts
  where group_id = p_group
  for update;
  if not found then return 'not_found'; end if;

  select promotion.discount_campaign_id
  into campaign_id
  from jsonb_array_elements(attempt_row.line_snapshots) line
  join public.promotions promotion
    on promotion.id = nullif(line->>'promotion_id', '')::uuid
  where promotion.discount_campaign_id is not null
  limit 1;

  if campaign_id is not null then
    if exists (
      select 1
      from jsonb_array_elements(attempt_row.line_snapshots) line
      join public.promotions promotion
        on promotion.id = nullif(line->>'promotion_id', '')::uuid
      where promotion.discount_campaign_id is not null
        and promotion.discount_campaign_id <> campaign_id
    ) then
      raise exception 'multiple_discount_codes_in_checkout';
    end if;

    insert into public.discount_code_redemptions(code_id, customer_id, checkout_group_id)
    values (campaign_id, checkout.customer_id, p_group)
    on conflict (code_id, customer_id) do nothing;
    get diagnostics inserted_count = row_count;

    if inserted_count = 0 then
      select checkout_group_id into existing_group_id
      from public.discount_code_redemptions
      where code_id = campaign_id and customer_id = checkout.customer_id;
      if existing_group_id is distinct from p_group then
        return 'discount_code_already_used';
      end if;
    end if;
  end if;

  payment_result := public.mark_group_paid(p_group, p_provider, p_reference);
  if payment_result = 'late' or payment_result = 'not_found' then
    delete from public.discount_code_redemptions
    where code_id = campaign_id and customer_id = checkout.customer_id
      and checkout_group_id = p_group;
  end if;
  return payment_result;
end;
$$;

revoke all on function public.mark_checkout_group_paid(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mark_checkout_group_paid(uuid, text, text)
  to service_role;
