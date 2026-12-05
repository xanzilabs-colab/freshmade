-- Enable pg_cron and pg_net in Supabase, then add `freshamade_app_url` and
-- `freshamade_cron_secret` to Vault before applying this migration.
-- Secrets are read from Vault and are never committed to this repository.
do $$
declare
  app_url text;
  cron_secret text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net')
     and to_regclass('vault.decrypted_secrets') is not null then
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into app_url using 'freshamade_app_url';
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into cron_secret using 'freshamade_cron_secret';
    if coalesce(app_url, '') <> '' and coalesce(cron_secret, '') <> '' then
      perform cron.schedule('freshamade-sweep', '* * * * *',
        format(
          'select net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb);',
          rtrim(app_url, '/') || '/api/cron/sweep',
          jsonb_build_object('Authorization', 'Bearer ' || cron_secret, 'Content-Type', 'application/json')::text,
          '{}'::text
        ));
    end if;
  end if;
end $$;
