update public.shop_visibility_pricing
set is_active = true,
    updated_at = now()
where price_cents > 0;

update public.shop_visibility_discount_tiers
set is_active = true,
    updated_at = now();

update public.campaign_placements
set is_enabled = true,
    updated_at = now()
where booking_tab = 'shop_visibility';

update public.homepage_sections
set is_enabled = true,
    updated_at = now()
where id in (
  'popular_near_you',
  'featured_stores',
  'food_near_you',
  'kotas_near_you',
  'wings',
  'sponsored_collection_anchor',
  'fresh_bakes',
  'gardens_local_market',
  'all_stores'
);
