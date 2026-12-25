alter table public.marketplace_promotion_banners
  add column banner_mode text not null default 'template'
    constraint marketplace_promotion_banners_mode_check
    check (banner_mode in ('template', 'image'));

grant select (banner_mode) on public.marketplace_promotion_banners to anon, authenticated;
