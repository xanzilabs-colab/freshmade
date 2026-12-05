alter table notification_outbox
  add column dedupe_key text unique;
