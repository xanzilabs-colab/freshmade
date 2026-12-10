create table public.marketplace_promotion_banners (
  id uuid primary key default gen_random_uuid(),
  template_key text not null check (template_key in ('green', 'orange')),
  eyebrow text not null check (length(eyebrow) between 1 and 100),
  title text not null check (length(title) between 1 and 120),
  description text not null check (length(description) between 1 and 240),
  cta_label text not null check (length(cta_label) between 1 and 40),
  href text not null check (length(href) between 1 and 500),
  image_url text,
  image_path text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marketplace_promotion_banners_image_source_check
    check ((image_url is not null) <> (image_path is not null)),
  constraint marketplace_promotion_banners_image_path_check
    check (image_path is null or image_path like id::text || '/%'),
  constraint marketplace_promotion_banners_duration_check
    check (ends_at is null or ends_at > starts_at)
);

create index marketplace_promotion_banners_active_order_idx
  on public.marketplace_promotion_banners(is_active, sort_order, created_at);

alter table public.marketplace_promotion_banners enable row level security;
revoke all on public.marketplace_promotion_banners from public, anon, authenticated;
grant all on public.marketplace_promotion_banners to service_role;
grant select (
  id,
  template_key,
  eyebrow,
  title,
  description,
  cta_label,
  href,
  image_url,
  image_path,
  sort_order,
  is_active,
  starts_at,
  ends_at,
  created_at
) on public.marketplace_promotion_banners to anon, authenticated;

create policy marketplace_promotion_banners_public_active
  on public.marketplace_promotion_banners
  for select
  to anon, authenticated
  using (
    is_active
    and starts_at <= now()
    and (ends_at is null or ends_at > now())
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'promotion-banners',
  'promotion-banners',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into public.marketplace_promotion_banners (
  template_key,
  eyebrow,
  title,
  description,
  cta_label,
  href,
  image_url,
  sort_order,
  is_active
)
values
  (
    'green',
    'FRESH FROM YOUR NEIGHBOURHOOD',
    'Good food, made close.',
    'Meet the cooks, bakers and growers around you.',
    'Explore local food',
    '#market-results',
    'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=85',
    0,
    true
  ),
  (
    'orange',
    'MADE HERE, FOR YOU',
    'Find your new favourite.',
    'Explore fresh menus from local shops.',
    'Explore local food',
    '#market-results',
    'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=85',
    1,
    true
  );

create or replace function public.reorder_marketplace_promotion_banners(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  updated_count integer;
begin
  if p_ids is null or cardinality(p_ids) = 0
    or cardinality(p_ids) <> (select count(distinct ordered.id) from unnest(p_ids) as ordered(id)) then
    raise exception 'invalid_promotion_banner_order';
  end if;

  update public.marketplace_promotion_banners as banner
  set sort_order = ordered.position - 1,
      updated_at = clock_timestamp()
  from unnest(p_ids) with ordinality as ordered(id, position)
  where banner.id = ordered.id;

  get diagnostics updated_count = row_count;
  if updated_count <> cardinality(p_ids) then
    raise exception 'promotion_banner_order_mismatch';
  end if;
end;
$$;

revoke all on function public.reorder_marketplace_promotion_banners(uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_marketplace_promotion_banners(uuid[]) to service_role;

alter publication supabase_realtime add table public.marketplace_promotion_banners;
