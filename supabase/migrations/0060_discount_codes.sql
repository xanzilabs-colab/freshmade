create table public.discount_code_campaigns (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and code ~ '^[A-Z0-9][A-Z0-9-]{4,23}$'),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.promotions
  add column discount_campaign_id uuid references public.discount_code_campaigns(id) on delete cascade,
  add column discount_scope text not null default 'items'
    check (discount_scope in ('all', 'categories', 'items'));

alter table public.promotions
  add constraint discount_code_promotion_shape check (
    discount_campaign_id is null or type in ('percent', 'amount')
  );

create index promotions_discount_campaign_idx
  on public.promotions(discount_campaign_id, vendor_id)
  where discount_campaign_id is not null;

create table public.promotion_categories (
  promotion_id uuid not null references public.promotions(id) on delete cascade,
  menu_category text not null,
  primary key (promotion_id, menu_category)
);

alter table public.discount_code_campaigns enable row level security;
alter table public.promotion_categories enable row level security;
