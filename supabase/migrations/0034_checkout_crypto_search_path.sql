create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

alter function public.place_checkout(
  uuid,
  public.fulfilment_type,
  public.payment_method,
  text,
  text,
  double precision,
  double precision,
  text,
  text,
  integer,
  jsonb,
  jsonb,
  integer
) set search_path = pg_catalog, extensions, public, pg_temp;
