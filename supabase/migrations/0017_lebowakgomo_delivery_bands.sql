update platform_settings
set value = '[
  {"max_m":3500,"fee_cents":1200},
  {"max_m":6500,"fee_cents":1800},
  {"max_m":9500,"fee_cents":2500},
  {"min_m":9600,"max_m":12000,"min_fee_cents":3200,"max_fee_cents":3500}
]'::jsonb,
updated_at = now()
where key = 'delivery_bands';

update platform_settings
set value = '12000'::jsonb,
updated_at = now()
where key = 'max_delivery_m';
