-- Table privileges for signed-in users.
-- 0001 creates `profiles` with RLS policies, but a policy alone is not enough:
-- the role still needs a GRANT, otherwise every read fails with 42501
-- "permission denied for table profiles". Run in the Supabase SQL editor.
-- Safe to re-run.

grant select, insert, update on public.profiles to authenticated;

-- Anonymous visitors never read profiles; no grant for `anon`.
