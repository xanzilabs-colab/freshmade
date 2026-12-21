do $$
begin
  if not exists (
    select 1
    from cron.job
    where jobname = 'cron-history-retention'
  ) then
    perform cron.schedule(
      'cron-history-retention',
      '0 3 * * *',
      $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$
    );
  end if;
end
$$;
