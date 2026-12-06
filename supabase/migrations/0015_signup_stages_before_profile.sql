-- A sign-up is not an account in our database until its steps are finished.
-- Run after 0014.
--
-- Supabase Auth creates auth.users itself the moment a provider round trip
-- (Google, GitHub, Microsoft) or the email form completes. 0001 copied that row
-- into public.profiles immediately, so an abandoned or refused sign-up still left a
-- profile behind, and a provider session looked like a registered account before
-- anyone answered the onboarding questions.
--
-- The profile row is now written in exactly one place: the onboarding upsert the
-- sheet performs after the last step (`AuthProvider.saveOnboarding`). The workbooks
-- that key off the account (companies, blocks) keep reading auth.users, which the
-- provider owns.

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
