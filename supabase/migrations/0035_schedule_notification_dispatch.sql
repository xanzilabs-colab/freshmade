create schema if not exists extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
declare
  app_url text;
  cron_secret text;
  scheduled_job record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise exception 'Enable pg_cron and pg_net before applying migration 0035.';
  end if;
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Add freshamade_app_url and freshamade_cron_secret to Supabase Vault before applying migration 0035.';
  end if;

  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into app_url using 'freshamade_app_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into cron_secret using 'freshamade_cron_secret';
  if coalesce(app_url, '') = '' or coalesce(cron_secret, '') = '' then
    raise exception 'Set freshamade_app_url and freshamade_cron_secret in Supabase Vault before applying migration 0035.';
  end if;

  for scheduled_job in select jobid from cron.job where jobname = 'freshamade-sweep'
  loop
    perform cron.unschedule(scheduled_job.jobid);
  end loop;

  perform cron.schedule(
    'freshamade-sweep',
    '* * * * *',
    format(
      'select net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb);',
      rtrim(app_url, '/') || '/api/cron/sweep',
      jsonb_build_object('Authorization', 'Bearer ' || cron_secret, 'Content-Type', 'application/json')::text,
      '{}'::text
    )
  );
end $$;
