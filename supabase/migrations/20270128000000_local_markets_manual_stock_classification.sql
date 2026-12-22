begin;

create or replace function public.vendor_requires_daily_stock(
  p_vendor_id uuid,
  p_primary_category_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with category_ids as (
    select p_primary_category_id as id where p_primary_category_id is not null
    union
    select assignment.category_id
    from public.vendor_category_assignments assignment
    where assignment.vendor_id = p_vendor_id
  )
  select exists (
    select 1
    from public.vendors vendor
    where vendor.id = p_vendor_id
      and not exists (
        select 1
        from category_ids selected
        join public.categories category on category.id = selected.id
        left join public.categories parent on parent.id = category.parent_id
        where category.slug in (
          'shisanyama-braai',
          'street-food-kotas',
          'traditional-plates',
          'wings',
          'offal-walkaways',
          'bakeries-cafes',
          'desserts-ice-cream',
          'restaurants-fast-food',
          'local-markets'
        )
        or parent.slug in (
          'shisanyama-braai',
          'street-food-kotas',
          'traditional-plates',
          'wings',
          'offal-walkaways',
          'bakeries-cafes',
          'desserts-ice-cream',
          'restaurants-fast-food',
          'local-markets'
        )
      )
  );
$$;

update public.products
set is_available = case
      when track_stock and coalesce(stock_count, 0) = 0 then true
      else is_available
    end,
    track_stock = false,
    stock_count = null,
    low_stock_threshold = null
where local_market_category_id is not null
  and deleted_at is null
  and (track_stock or stock_count is not null or low_stock_threshold is not null);

commit;
