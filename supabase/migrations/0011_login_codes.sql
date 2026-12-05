create table login_codes (
  id          uuid primary key default gen_random_uuid(),
  phone_e164  text not null,
  purpose     text not null check (purpose in ('vendor','customer')),
  code_hash   text not null,
  attempts    int  not null default 0,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index login_codes_phone_idx on login_codes(phone_e164, created_at desc);
alter table login_codes enable row level security;        -- no policies: service role only

