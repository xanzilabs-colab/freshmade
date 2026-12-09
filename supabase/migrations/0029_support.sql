create type ticket_status as enum ('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed');
create type ticket_priority as enum ('low', 'normal', 'high', 'urgent');

insert into platform_settings(key, value) values
  ('support_max_files', '4'),
  ('support_max_file_mb', '5'),
  ('support_max_total_mb', '15'),
  ('support_message_max', '2000'),
  ('support_tickets_per_day', '5'),
  ('support_uploads_per_day', '30'),
  ('support_order_window_days', '14'),
  ('support_reopen_days', '7'),
  ('support_first_response_hours', '24'),
  ('support_attachment_retention_days', '365'),
  ('support_whatsapp_e164', '""')
on conflict (key) do nothing;

create table support_categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  roles text[] not null,
  kind text not null check (kind in ('general', 'order')),
  priority ticket_priority not null default 'normal',
  sort_order int not null default 0,
  is_active boolean not null default true
);

insert into support_categories(slug, name, roles, kind, priority, sort_order) values
  ('c_late', 'Late delivery or collection', '{customer}', 'order', 'normal', 10),
  ('c_items', 'Wrong or missing items', '{customer}', 'order', 'normal', 20),
  ('c_quality', 'Food quality or freshness', '{customer}', 'order', 'high', 30),
  ('c_not_received', 'Order never arrived', '{customer}', 'order', 'high', 40),
  ('c_rider', 'Driver behaviour', '{customer}', 'order', 'high', 50),
  ('c_vendor', 'Vendor problem (cancelled, closed, rude)', '{customer}', 'order', 'normal', 60),
  ('c_charge', 'Charged the wrong amount', '{customer}', 'order', 'high', 70),
  ('c_refund', 'Refund question', '{customer}', 'order', 'normal', 80),
  ('c_code', 'Code (PIN) problem', '{customer}', 'order', 'normal', 90),
  ('c_other_order', 'Something else about this order', '{customer}', 'order', 'normal', 99),
  ('c_account', 'Account or login', '{customer}', 'general', 'normal', 110),
  ('c_payment', 'Payment problem', '{customer}', 'general', 'high', 120),
  ('c_bug', 'App problem', '{customer}', 'general', 'normal', 130),
  ('c_safety', 'Safety or abuse concern', '{customer}', 'general', 'urgent', 140),
  ('c_feedback', 'Suggestion or feedback', '{customer}', 'general', 'low', 150),
  ('c_other', 'Other', '{customer}', 'general', 'normal', 199),
  ('v_rider', 'Driver late or did not arrive', '{vendor}', 'order', 'normal', 10),
  ('v_customer', 'Customer problem (no-show, rude, wrong info)', '{vendor}', 'order', 'normal', 20),
  ('v_code', 'Code (PIN) problem', '{vendor}', 'order', 'normal', 30),
  ('v_amount', 'Wrong amount or earnings', '{vendor}', 'order', 'high', 40),
  ('v_system', 'App or order problem', '{vendor}', 'order', 'normal', 50),
  ('v_other_order', 'Something else about this order', '{vendor}', 'order', 'normal', 99),
  ('v_payout', 'Payout question', '{vendor}', 'general', 'high', 110),
  ('v_account', 'Account or login', '{vendor}', 'general', 'normal', 120),
  ('v_profile', 'Menu, profile or location help', '{vendor}', 'general', 'normal', 130),
  ('v_bug', 'App problem', '{vendor}', 'general', 'normal', 140),
  ('v_safety', 'Safety or abuse concern', '{vendor}', 'general', 'urgent', 150),
  ('v_feedback', 'Suggestion or feedback', '{vendor}', 'general', 'low', 160),
  ('v_other', 'Other', '{vendor}', 'general', 'normal', 199),
  ('d_vendor_delay', 'Vendor delay at pickup', '{driver}', 'order', 'normal', 10),
  ('d_items', 'Missing or wrong items at pickup', '{driver}', 'order', 'normal', 20),
  ('d_unreachable', 'Customer unreachable or not at address', '{driver}', 'order', 'high', 30),
  ('d_address', 'Wrong address or pin', '{driver}', 'order', 'normal', 40),
  ('d_unsafe', 'Unsafe situation', '{driver}', 'order', 'urgent', 50),
  ('d_code', 'Code (PIN) problem', '{driver}', 'order', 'high', 60),
  ('d_fee', 'Wrong fee or earnings', '{driver}', 'order', 'normal', 70),
  ('d_other_order', 'Something else about this order', '{driver}', 'order', 'normal', 99),
  ('d_account', 'Account or login', '{driver}', 'general', 'normal', 110),
  ('d_bug', 'App or location problem', '{driver}', 'general', 'normal', 120),
  ('d_feedback', 'Suggestion or feedback', '{driver}', 'general', 'low', 130),
  ('d_other', 'Other', '{driver}', 'general', 'normal', 199),
  ('admin_request', 'Request from FreshMade', '{customer,vendor,driver}', 'order', 'normal', 900);

create table tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  kind text not null check (kind in ('general', 'order')),
  reporter_id uuid not null references profiles(id),
  reporter_role text not null check (reporter_role in ('customer', 'vendor', 'driver')),
  category_id uuid not null references support_categories(id),
  subject text not null,
  status ticket_status not null default 'open',
  priority ticket_priority not null default 'normal',
  order_id uuid references orders(id),
  ref_customer_id uuid references profiles(id),
  ref_vendor_id uuid references vendors(id),
  ref_driver_id uuid references profiles(id),
  order_snapshot jsonb,
  contact_phone_e164 text,
  assigned_to uuid references profiles(id),
  opened_by_admin boolean not null default false,
  related_ticket_id uuid references tickets(id),
  resolution text,
  csat smallint check (csat between 1 and 5),
  csat_comment text,
  first_response_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  last_activity_at timestamptz not null default now(),
  reporter_last_read_at timestamptz,
  admin_last_read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_ticket_has_order check (kind <> 'order' or order_id is not null)
);

create trigger tickets_updated before update on tickets for each row execute function set_updated_at();
create index tickets_inbox_idx on tickets(reporter_role, status, last_activity_at desc);
create index tickets_reporter_idx on tickets(reporter_id, last_activity_at desc);
create index tickets_order_idx on tickets(order_id);
create index tickets_vendor_idx on tickets(ref_vendor_id);
create index tickets_driver_idx on tickets(ref_driver_id);
create unique index tickets_one_open_per_order on tickets(order_id, reporter_id)
  where kind = 'order' and not opened_by_admin and status in ('open', 'in_progress', 'waiting_on_user');

create table ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  author_id uuid references profiles(id),
  author_role text not null check (author_role in ('customer', 'vendor', 'driver', 'admin', 'system')),
  body text not null check (char_length(body) between 1 and 4000),
  internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index ticket_messages_ticket_idx on ticket_messages(ticket_id, created_at);

create table ticket_attachments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  message_id uuid references ticket_messages(id) on delete cascade,
  uploader_id uuid not null references profiles(id),
  path text not null,
  file_name text not null,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes int not null check (size_bytes > 0),
  created_at timestamptz not null default now()
);
create index ticket_attachments_ticket_idx on ticket_attachments(ticket_id);

create table ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  actor_id uuid,
  actor_role text not null,
  event text not null,
  data jsonb,
  created_at timestamptz not null default now()
);
create index ticket_events_ticket_idx on ticket_events(ticket_id, created_at);

create or replace function ticket_touch() returns trigger language plpgsql as $$
begin
  update tickets set
    last_activity_at = now(),
    first_response_at = case when new.author_role = 'admin' and not new.internal and first_response_at is null then now() else first_response_at end,
    status = case
      when new.author_role = 'admin' and not new.internal and status = 'open' then 'in_progress'::ticket_status
      when new.author_role in ('customer', 'vendor', 'driver') and status in ('waiting_on_user', 'resolved') then 'open'::ticket_status
      else status
    end
  where id = new.ticket_id;
  return new;
end
$$;
create trigger ticket_messages_touch after insert on ticket_messages for each row execute function ticket_touch();

alter table support_categories enable row level security;
alter table tickets enable row level security;
alter table ticket_messages enable row level security;
alter table ticket_attachments enable row level security;
alter table ticket_events enable row level security;

create policy support_categories_read on support_categories for select using (is_active);
create policy tickets_reporter on tickets for select using (reporter_id = auth.uid());
create policy ticket_messages_reporter on ticket_messages for select using (
  not internal and exists (select 1 from tickets t where t.id = ticket_id and t.reporter_id = auth.uid())
);
create policy ticket_attachments_reporter on ticket_attachments for select using (
  exists (select 1 from tickets t where t.id = ticket_id and t.reporter_id = auth.uid())
  and (message_id is null or exists (select 1 from ticket_messages m where m.id = message_id and not m.internal))
);

grant select on support_categories to authenticated;
grant select on tickets, ticket_messages, ticket_attachments to authenticated;
grant all on support_categories, tickets, ticket_messages, ticket_attachments, ticket_events to service_role;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('support-files', 'support-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

alter publication supabase_realtime add table tickets;
alter publication supabase_realtime add table ticket_messages;

create or replace view support_stats_vendor as
  select ref_vendor_id as vendor_id,
         count(*) as tickets_total,
         count(*) filter (where created_at > now() - interval '30 days') as tickets_30d,
         count(*) filter (where status in ('open', 'in_progress', 'waiting_on_user')) as open_now
  from tickets
  where kind = 'order' and ref_vendor_id is not null and reporter_role <> 'vendor' and not opened_by_admin
  group by ref_vendor_id;

create or replace view support_stats_driver as
  select ref_driver_id as driver_id,
         count(*) as tickets_total,
         count(*) filter (where created_at > now() - interval '30 days') as tickets_30d,
         count(*) filter (where status in ('open', 'in_progress', 'waiting_on_user')) as open_now
  from tickets
  where kind = 'order' and ref_driver_id is not null and reporter_role <> 'driver' and not opened_by_admin
  group by ref_driver_id;

revoke all on support_stats_vendor, support_stats_driver from public, anon, authenticated;
grant select on support_stats_vendor, support_stats_driver to service_role;
