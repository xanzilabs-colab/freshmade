create table public.shop_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id),
  customer_id uuid not null references public.profiles(id),
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 2000),
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger shop_reviews_updated
before update on public.shop_reviews
for each row execute function public.set_updated_at();

create index shop_reviews_vendor_created_idx
  on public.shop_reviews(vendor_id, created_at desc);

create table public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  vendor_id uuid not null references public.vendors(id),
  customer_id uuid not null references public.profiles(id),
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, product_id)
);

create trigger product_reviews_updated
before update on public.product_reviews
for each row execute function public.set_updated_at();

create index product_reviews_product_created_idx
  on public.product_reviews(product_id, created_at desc);

alter table public.shop_reviews enable row level security;
alter table public.product_reviews enable row level security;

revoke all on public.shop_reviews from public, anon, authenticated;
revoke all on public.product_reviews from public, anon, authenticated;
grant all on public.shop_reviews to service_role;
grant all on public.product_reviews to service_role;

create or replace function public.save_order_reviews(
  p_order_id uuid,
  p_customer_id uuid,
  p_shop_rating integer,
  p_shop_body text,
  p_photo_paths text[],
  p_product_reviews jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_item jsonb;
  v_product_id uuid;
  v_rating integer;
  v_body text;
  v_path text;
begin
  select o.vendor_id, o.customer_id, o.status::text as status, o.is_demo
    into v_order
    from public.orders o
   where o.id = p_order_id
   for update;

  if not found or v_order.customer_id <> p_customer_id then
    raise exception 'review_order_not_found';
  end if;
  if v_order.status not in ('delivered', 'collected') or v_order.is_demo then
    raise exception 'review_order_not_eligible';
  end if;
  if p_shop_rating is null or p_shop_rating not between 1 and 5 then
    raise exception 'review_rating_invalid';
  end if;
  if char_length(coalesce(p_shop_body, '')) > 2000 then
    raise exception 'review_text_too_long';
  end if;
  if coalesce(cardinality(p_photo_paths), 0) > 3 then
    raise exception 'review_photo_limit';
  end if;
  if p_product_reviews is null or jsonb_typeof(p_product_reviews) <> 'array' then
    raise exception 'review_items_invalid';
  end if;

  foreach v_path in array coalesce(p_photo_paths, '{}'::text[]) loop
    if v_path not like p_customer_id::text || '/' || p_order_id::text || '/%' then
      raise exception 'review_photo_path_invalid';
    end if;
  end loop;

  insert into public.shop_reviews as current_review (order_id, vendor_id, customer_id, rating, body, photo_paths)
  values (p_order_id, v_order.vendor_id, p_customer_id, p_shop_rating, coalesce(p_shop_body, ''), coalesce(p_photo_paths, '{}'::text[]))
  on conflict (order_id) do update
    set rating = excluded.rating,
        body = excluded.body,
        photo_paths = excluded.photo_paths,
        updated_at = now()
  where current_review.customer_id = p_customer_id;

  delete from public.product_reviews
   where order_id = p_order_id and customer_id = p_customer_id;

  for v_item in select value from jsonb_array_elements(p_product_reviews)
  loop
    v_product_id := (v_item->>'productId')::uuid;
    v_rating := nullif(v_item->>'rating', '')::integer;
    v_body := coalesce(v_item->>'body', '');

    if char_length(v_body) > 2000 then
      raise exception 'review_text_too_long';
    end if;
    if v_rating is not null and v_rating not between 1 and 5 then
      raise exception 'review_rating_invalid';
    end if;
    if not exists (
      select 1
        from public.order_items oi
       where oi.order_id = p_order_id and oi.product_id = v_product_id
    ) then
      raise exception 'review_product_not_in_order';
    end if;

    if v_rating is not null then
      insert into public.product_reviews (order_id, product_id, vendor_id, customer_id, rating, body)
      values (p_order_id, v_product_id, v_order.vendor_id, p_customer_id, v_rating, v_body);
    end if;
  end loop;
end;
$$;

revoke all on function public.save_order_reviews(uuid, uuid, integer, text, text[], jsonb) from public, anon, authenticated;
grant execute on function public.save_order_reviews(uuid, uuid, integer, text, text[], jsonb) to service_role;

create or replace function public.review_stats(p_type text, p_id uuid)
returns table (average_rating numeric, review_count bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(round(avg(r.rating)::numeric, 1), 0), count(*)
    from (
      select rating from public.shop_reviews where p_type = 'shop' and vendor_id = p_id
      union all
      select rating from public.product_reviews where p_type = 'product' and product_id = p_id
    ) r;
$$;

revoke all on function public.review_stats(text, uuid) from public, anon, authenticated;
grant execute on function public.review_stats(text, uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('review-images', 'review-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy review_images_public_read
  on storage.objects for select
  using (bucket_id = 'review-images');

create policy review_images_customer_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'review-images' and name like auth.uid()::text || '/%');

create policy review_images_customer_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'review-images' and name like auth.uid()::text || '/%');
