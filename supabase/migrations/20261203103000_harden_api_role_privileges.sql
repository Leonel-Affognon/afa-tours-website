-- AFA Tours security hardening — privilege minimization
-- Apply only after review and after confirming the public-read table list.
-- This migration does not alter rows, policies, storage objects, or application data.

-- Remove direct anonymous table privileges. Public pages retain SELECT only on
-- the explicitly published/read-only datasets below. Public submissions are
-- handled by the public-intake Edge Function using its server-side key.
revoke all privileges on all tables in schema public from anon;

grant select on table
  public.tours,
  public.destinations,
  public.site_items,
  public.reviews,
  public.public_media,
  public.fx_rates,
  public.afa_site_settings
to anon;

-- RLS does not protect against TRUNCATE. Remove this table-level privilege
-- from browser roles while retaining the row-level policies for normal DML.
revoke truncate on all tables in schema public from anon, authenticated;

-- Historical snapshots must never be exposed through the API roles.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'backup') then
    execute 'revoke all privileges on all tables in schema backup from anon, authenticated';
    execute 'revoke all privileges on all sequences in schema backup from anon, authenticated';
  end if;
end
$$;

-- Internal service-managed counters/log IDs do not need anonymous sequence access.
revoke all privileges on all sequences in schema public from anon;

-- Prevent future objects created by the migration owner from inheriting broad
-- anonymous access. Existing public-read access is granted explicitly above.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- Trigger functions are invoked by PostgreSQL's trigger mechanism, not by
-- browser clients. Remove direct RPC execution grants; the attached trigger
-- continues to run on row updates.
revoke execute on function public.tg_notify_status() from public, anon, authenticated;
