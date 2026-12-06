-- Restore the grants the client and the server roles need on profiles.
-- Run after 0016.
--
-- The live project answers 42501 ("permission denied for table profiles") to
-- `authenticated`, to `anon` and to `service_role`, so no one can read a profile:
-- the app treats every signed-in visitor as unfinished and cannot open the account.
-- Rows stay protected by the RLS policies from 0001; this only restores what 0003
-- intended, and keeps blocked_fingerprints unreadable from the browser.

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant usage on schema public to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant usage on schema public to authenticated';
    execute 'grant select, insert, update on public.profiles to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    -- The server-side key, used by the project's own checks; rows are RLS-free for it.
    execute 'grant usage on schema public to service_role';
    execute 'grant all on public.profiles to service_role';
    execute 'grant all on all tables in schema public to service_role';
    execute 'grant all on all sequences in schema public to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end $$;
