create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create or replace function public.assert_real_domain(url text)
returns void
language plpgsql
as $$
begin
  if url is null
     or url ilike '%YOUR-%'
     or url ilike '%placeholder%'
     or url not like 'https://%' then
    raise exception 'Refusing to schedule: placeholder or invalid URL: %', url;
  end if;
end;
$$;
