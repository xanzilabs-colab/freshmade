alter table login_codes
  drop constraint if exists login_codes_purpose_check;

alter table login_codes
  add constraint login_codes_purpose_check
  check (purpose in ('vendor', 'customer', 'vendor_signup'));

alter table vendor_private
  add column if not exists privacy_accepted_at timestamptz;
