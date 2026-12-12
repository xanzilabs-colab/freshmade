do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'vendors'
  ) then
    alter publication supabase_realtime add table public.vendors;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'product_images'
  ) then
    alter publication supabase_realtime add table public.product_images;
  end if;
end
$$;
