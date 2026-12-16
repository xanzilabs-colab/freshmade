alter table public.marketplace_promotion_banners
  drop constraint marketplace_promotion_banners_template_key_check;

alter table public.marketplace_promotion_banners
  add constraint marketplace_promotion_banners_template_key_check
  check (template_key in (
    'green',
    'orange',
    'weekend-feast-hero',
    'payday-combo-split',
    'flash-deal-strip'
  ));
