-- One sign-up rule for every sign-in method.
-- Run after 0013.
--
-- Email sign-up is gated before the address is confirmed (preflight) and again on the
-- signed-in write path. Google, Microsoft and GitHub never pass through those: Supabase
-- creates the session itself, so a refused address could sign in with a provider and
-- finish onboarding through a path that never asks the classifier (the Personal path
-- writes profiles directly).
--
-- Two gates close that, both reading the same blocklist:
--   * compliance_account_block(p_fingerprint) answers for the signed-in session, so the
--     client signs the account out and shows the neutral message before any step.
--   * a trigger on profiles refuses onboarding_completed for a blocked address, so no
--     client and no provider can finish onboarding around the check.
-- The owner whitelist, the Super Admin and TEST_MODE keep bypassing both, as they do on
-- the email paths.

create or replace function public.compliance_account_block(p_fingerprint text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message constant text := 'Sorry, this activity is not supported on our platform at this time.';
  v_uid uuid := auth.uid();
  v_email text;
  v_domain text;
  v_fingerprint text := public.compliance_signup_fingerprint(p_fingerprint);
begin
  -- No session: the preflight and the write path answer for themselves.
  if v_uid is null then
    return jsonb_build_object('decision', 'accepted', 'blocked', false);
  end if;

  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;
  v_domain := public.compliance_domain(split_part(coalesce(v_email, ''), '@', 2));

  if public.is_super_admin()
     or public.compliance_test_mode()
     or public.compliance_whitelisted(v_email, v_domain, null) then
    return jsonb_build_object('decision', 'accepted', 'blocked', false);
  end if;

  if exists (
    select 1
    from public.blocked_fingerprints f
    where f.status = 'active'
      and (
        (f.kind = 'email' and v_email is not null
            and f.value_hash = public.compliance_hash(v_email))
        or (f.kind = 'domain' and v_domain is not null
            and not exists (select 1 from public.free_email_domains d where d.domain = v_domain)
            and f.value_hash = public.compliance_hash(v_domain))
        or (f.kind = 'fingerprint' and v_fingerprint is not null
            and f.value_hash = public.compliance_hash(v_fingerprint))
      )
  ) then
    return jsonb_build_object('decision', 'rejected', 'code', 'blocked_identity',
                              'message', v_message, 'blocked', true);
  end if;

  return jsonb_build_object('decision', 'accepted', 'blocked', false);
end $$;

revoke all on function public.compliance_account_block(text) from public;
do $$
begin
  execute 'revoke all on function public.compliance_account_block(text) from anon';
exception when undefined_object then null;
end $$;
grant execute on function public.compliance_account_block(text) to authenticated;

-- The profile is the last step every sign-in method shares, so it checks too.
create or replace function public.profiles_enforce_identity_block()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_domain text;
begin
  if coalesce(new.onboarding_completed, false) is not true then
    return new;
  end if;

  v_email := lower(btrim(coalesce(
    nullif(new.email, ''),
    (select u.email from auth.users u where u.id = new.id),
    ''
  )));
  v_domain := public.compliance_domain(split_part(v_email, '@', 2));

  if public.is_super_admin()
     or public.compliance_test_mode()
     or public.compliance_whitelisted(v_email, v_domain, null) then
    return new;
  end if;

  if exists (
    select 1
    from public.blocked_fingerprints f
    where f.status = 'active'
      and (
        (f.kind = 'email' and v_email <> ''
            and f.value_hash = public.compliance_hash(v_email))
        or (f.kind = 'domain' and v_domain is not null
            and not exists (select 1 from public.free_email_domains d where d.domain = v_domain)
            and f.value_hash = public.compliance_hash(v_domain))
      )
  ) then
    raise exception 'Sorry, this activity is not supported on our platform at this time.'
      using errcode = 'P0001';
  end if;

  return new;
end $$;

drop trigger if exists profiles_identity_block on public.profiles;
create trigger profiles_identity_block
  before insert or update on public.profiles
  for each row execute function public.profiles_enforce_identity_block();
