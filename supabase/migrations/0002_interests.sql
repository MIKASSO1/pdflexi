-- Profiles gain the "fields of interest" answers from the onboarding modal:
-- a list of chosen interests plus free text for "Something else".
alter table public.profiles
  add column if not exists interests text[] not null default '{}',
  add column if not exists interest_other text;

-- The client may upsert these alongside the existing columns; RLS is unchanged.
