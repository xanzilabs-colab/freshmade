alter table public.marketplace_promotion_banners
  add column group_key text not null default 'full_banner'
  check (group_key in ('full_banner', 'two_liner', 'single_hook'));

grant select (group_key) on public.marketplace_promotion_banners to anon, authenticated;

create index marketplace_promotion_banners_group_order_idx
  on public.marketplace_promotion_banners(group_key, sort_order, created_at);
