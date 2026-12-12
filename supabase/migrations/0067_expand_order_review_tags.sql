alter table public.shop_reviews
  drop constraint shop_reviews_tags_check;

alter table public.shop_reviews
  add constraint shop_reviews_tags_check
    check (
      cardinality(tags) <= 6
      and tags <@ array[
        'Tasty',
        'Fresh',
        'Good portion',
        'Well packed',
        'On time',
        'Friendly driver',
        'Cold food',
        'Late',
        'Small portion',
        'Wrong item',
        'Spilled',
        'Not fresh',
        'Fresh and hot',
        'Fast prep',
        'Generous portion',
        'Great packaging',
        'Friendly service'
      ]::text[]
    );

create or replace function public.save_order_reviews_with_tags(
  p_order_id uuid,
  p_customer_id uuid,
  p_shop_rating integer,
  p_shop_body text,
  p_shop_tags text[],
  p_photo_paths text[],
  p_product_reviews jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(cardinality(p_shop_tags), 0) > 6
    or exists (
      select 1
      from unnest(coalesce(p_shop_tags, '{}'::text[])) as selected(tag)
      where selected.tag is null
        or selected.tag not in (
          'Tasty',
          'Fresh',
          'Good portion',
          'Well packed',
          'On time',
          'Friendly driver',
          'Cold food',
          'Late',
          'Small portion',
          'Wrong item',
          'Spilled',
          'Not fresh',
          'Fresh and hot',
          'Fast prep',
          'Generous portion',
          'Great packaging',
          'Friendly service'
        )
    )
    or cardinality(coalesce(p_shop_tags, '{}'::text[])) <> (
      select count(distinct selected.tag)
      from unnest(coalesce(p_shop_tags, '{}'::text[])) as selected(tag)
    ) then
    raise exception 'review_tags_invalid';
  end if;

  perform public.save_order_reviews(
    p_order_id,
    p_customer_id,
    p_shop_rating,
    p_shop_body,
    p_photo_paths,
    p_product_reviews
  );

  update public.shop_reviews
     set tags = coalesce(p_shop_tags, '{}'::text[])
   where order_id = p_order_id
     and customer_id = p_customer_id;

  if not found then
    raise exception 'review_order_not_found';
  end if;
end;
$$;

revoke all on function public.save_order_reviews_with_tags(uuid, uuid, integer, text, text[], text[], jsonb)
  from public, anon, authenticated;
grant execute on function public.save_order_reviews_with_tags(uuid, uuid, integer, text, text[], text[], jsonb)
  to service_role;
