create table wa_contacts (
  phone_e164      text primary key,
  user_id         uuid references profiles(id) on delete set null,
  vendor_id       uuid references vendors(id) on delete set null,
  wa_name         text,
  last_inbound_at timestamptz,
  opted_in        boolean not null default true,
  conversation_id text                       -- provider conversation id (Zernio); needed to reply inside the 24h window
);

create table wa_messages (
  id                  uuid primary key default gen_random_uuid(),
  direction           text not null check (direction in ('in','out')),
  phone_e164          text not null,
  provider_message_id text,
  type                text,
  body                jsonb,
  status              text,
  created_at          timestamptz not null default now(),
  unique (direction, provider_message_id)         -- inbound dedupe
);
create index wa_messages_phone_idx on wa_messages(phone_e164, created_at desc);

create table wa_sessions (
  phone_e164 text primary key,
  state      text not null default 'idle',
  ctx        jsonb not null default '{}'::jsonb,
  vendor_id  uuid references vendors(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  kind       text not null check (kind in ('webpush','fcm')),
  endpoint   text not null,             -- webpush endpoint or FCM token
  keys       jsonb,                     -- webpush p256dh/auth
  user_agent text,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create table notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  channel         text not null check (channel in ('push','whatsapp')),
  user_id         uuid references profiles(id) on delete cascade,
  phone_e164      text,
  event           text not null,
  payload         jsonb not null,
  status          text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  error           text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index outbox_due_idx on notification_outbox(next_attempt_at) where status = 'pending';

