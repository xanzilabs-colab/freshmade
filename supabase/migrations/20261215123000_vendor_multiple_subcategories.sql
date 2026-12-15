create table public.vendor_category_assignments (
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (vendor_id, category_id)
);

create index vendor_category_assignments_category_idx
  on public.vendor_category_assignments (category_id, vendor_id);

insert into public.vendor_category_assignments (vendor_id, category_id)
select vendor.id, vendor.category_id
from public.vendors vendor
where vendor.category_id is not null
on conflict do nothing;

alter table public.vendor_category_assignments enable row level security;

create policy vendor_category_assignments_read
  on public.vendor_category_assignments for select to authenticated
  using (true);

grant select on public.vendor_category_assignments to authenticated;
