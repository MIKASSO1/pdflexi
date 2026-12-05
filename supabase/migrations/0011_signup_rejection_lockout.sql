-- A rejected sign-up is final.
-- Run after 0010. Re-run 0008, 0009, 0010 then this file if 0007 is re-applied.
--
-- Step 2 runs before the email is confirmed, so a new sign-up has no session and the
-- write-side RPC cannot run: the preflight answers alone. Until now it wrote nothing,
-- so the same address could come back with an allowed field of work and register.
-- Here the preflight remembers the address of a rejected sign-up and refuses it from
-- then on, whatever sentence it sends. The blocklist itself still lives in
-- activity_blocklist (0010) and is not changed by this file.
--
-- Recording is limited to a real, not-yet-confirmed sign-up: the address must already
-- exist in auth.users, so a visitor cannot block an arbitrary inbox through the public
-- preflight. The owner whitelist, the Super Admin and TEST_MODE never record.

create or replace function public.compliance_signup_email(p_email text)
returns text
language sql
immutable
as $$
  select case
    when lower(btrim(coalesce(p_email, '')))
         ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
      then lower(btrim(p_email))
  end;
$$;

create or replace function public.compliance_preview_activity(p_text text, p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message constant text := 'Sorry, this activity is not supported on our platform at this time.';
  v_text text := regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g');
  v_email text := public.compliance_signup_email(p_email);
  v_domain text;
  v_keyword text;
begin
  if v_email is not null then
    v_domain := public.compliance_domain(split_part(v_email, '@', 2));

    -- The owner's own addresses are never refused and never recorded.
    if public.compliance_whitelisted(v_email, v_domain, null)
       or exists (
         select 1
         from auth.users u
         join public.profiles p on p.id = u.id
         where lower(u.email) = v_email and p.platform_role = 'super_admin'
       ) then
      return jsonb_build_object('decision', 'accepted');
    end if;

    -- A refused sign-up stays refused: the address is remembered, so a supported
    -- sentence on the next attempt does not get through.
    if exists (
      select 1 from public.blocked_fingerprints f
      where f.status = 'active'
        and f.kind = 'email'
        and f.value_hash = public.compliance_hash(v_email)
    ) then
      return jsonb_build_object('decision', 'rejected', 'message', v_message, 'blocked', true);
    end if;
  end if;

  if char_length(v_text) < 2 then
    return jsonb_build_object(
      'decision', 'invalid',
      'message', 'Write your field of work.'
    );
  end if;

  v_keyword := public.compliance_forbidden_keyword(v_text);
  if v_keyword is not null then
    -- Remember the address itself, never the domain: free mailboxes must stay usable.
    -- TEST_MODE and the capped window keep the owner's testing off the real list.
    if v_email is not null
       and not public.compliance_test_mode()
       and exists (select 1 from auth.users u where lower(u.email) = v_email)
       and (select count(*) from public.blocked_fingerprints f
            where f.source = 'preflight' and f.created_at > now() - interval '1 hour') < 300
    then
      perform public.compliance_block_identity(
        'email', v_email, public.compliance_mask('email', v_email),
        'Restricted activity at sign-up: ' || v_keyword, 'preflight'
      );
    end if;

    return jsonb_build_object('decision', 'rejected', 'message', v_message, 'blocked', true);
  end if;

  return jsonb_build_object('decision', 'accepted');
end;
$$;

revoke all on function public.compliance_preview_activity(text, text) from public;
revoke all on function public.compliance_signup_email(text) from public;
-- The write helpers are internal: only the definer functions above may call them, so a
-- visitor cannot fingerprint an arbitrary inbox through the public API.
revoke all on function public.compliance_block_identity(text, text, text, text, text) from public;
revoke all on function public.compliance_block_company_identities(text, text, text, text, text, text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.compliance_preview_activity(text, text) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_preview_activity(text, text) to authenticated';
  end if;
end $$;
