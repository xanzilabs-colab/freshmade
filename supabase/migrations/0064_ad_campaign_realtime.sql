do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ad_campaigns'
  ) then
    alter publication supabase_realtime add table public.ad_campaigns;
  end if;
end
$$;
