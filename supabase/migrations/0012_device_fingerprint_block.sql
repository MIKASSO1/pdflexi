-- Sign-up blocks follow the device as well as the address.
-- Run after 0011. Re-run 0010, 0011 then this file if the earlier migrations are re-applied.
--
-- 0011 remembers the address of a refused sign-up. A visitor with a second inbox gets
-- a second try, so here the same refusal also records a device fingerprint (a hash the
-- browser computes from its own visible settings) and every later attempt is refused if
-- either the address or the device is blocked.
--
-- The fingerprint is hashed again inside the database, exactly like an address, so the
-- table never stores anything that identifies a browser on its own. The owner whitelist
-- and the Super Admin still bypass the block; TEST_MODE still keeps testing off the list.

alter table public.blocked_fingerprints
  drop constraint if exists blocked_fingerprints_kind_check;
alter table public.blocked_fingerprints
  add constraint blocked_fingerprints_kind_check
  check (kind in ('email', 'domain', 'phone', 'website', 'tax_id', 'fingerprint'));

-- A 32-64 character hex hash and nothing else; anything else is ignored rather than
-- admitted, so a malformed value cannot be stored or looked up.
create or replace function public.compliance_signup_fingerprint(p_fingerprint text)
returns text
language sql
immutable
as $$
  select case
    when lower(btrim(coalesce(p_fingerprint, ''))) ~ '^[a-f0-9]{32,64}$'
      then lower(btrim(p_fingerprint))
  end;
$$;

-- The two-argument form from 0010/0011 would make positional calls ambiguous, and its
-- default argument covers those calls, so it goes.
drop function if exists public.compliance_preview_activity(text, text);

create or replace function public.compliance_preview_activity(
  p_text text,
  p_email text default null,
  p_fingerprint text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message constant text := 'Sorry, this activity is not supported on our platform at this time.';
  v_text text := regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g');
  v_email text := public.compliance_signup_email(p_email);
  v_fingerprint text := public.compliance_signup_fingerprint(p_fingerprint);
  v_domain text;
  v_keyword text;
  v_cap_open boolean;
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
  end if;

  -- A refused sign-up stays refused: the address or the device is remembered, so a
  -- supported sentence on the next attempt does not get through.
  if (v_email is not null and exists (
        select 1 from public.blocked_fingerprints f
        where f.status = 'active'
          and f.kind = 'email'
          and f.value_hash = public.compliance_hash(v_email)
      ))
     or (v_fingerprint is not null and exists (
        select 1 from public.blocked_fingerprints f
        where f.status = 'active'
          and f.kind = 'fingerprint'
          and f.value_hash = public.compliance_hash(v_fingerprint)
      )) then
    return jsonb_build_object('decision', 'rejected', 'message', v_message, 'blocked', true);
  end if;

  if char_length(v_text) < 2 then
    return jsonb_build_object(
      'decision', 'invalid',
      'message', 'Write your field of work.'
    );
  end if;

  v_keyword := public.compliance_forbidden_keyword(v_text);
  if v_keyword is not null then
    -- TEST_MODE and the capped window keep the owner's testing off the real list.
    v_cap_open := (select count(*) from public.blocked_fingerprints f
                   where f.source = 'preflight' and f.created_at > now() - interval '1 hour') < 300;

    if not public.compliance_test_mode() and v_cap_open then
      -- Remember the address itself, never the domain: free mailboxes must stay usable.
      if v_email is not null
         and exists (select 1 from auth.users u where lower(u.email) = v_email)
      then
        perform public.compliance_block_identity(
          'email', v_email, public.compliance_mask('email', v_email),
          'Restricted activity at sign-up: ' || v_keyword, 'preflight'
        );
      end if;

      -- The device is recorded on its own: it can only ever block the browser that
      -- asked, so a second inbox on the same machine is refused too.
      if v_fingerprint is not null then
        perform public.compliance_block_identity(
          'fingerprint', v_fingerprint, 'device ' || left(v_fingerprint, 8),
          'Restricted activity at sign-up: ' || v_keyword, 'preflight'
        );
      end if;
    end if;

    return jsonb_build_object('decision', 'rejected', 'message', v_message, 'blocked', true);
  end if;

  return jsonb_build_object('decision', 'accepted');
end;
$$;

revoke all on function public.compliance_preview_activity(text, text, text) from public;
revoke all on function public.compliance_signup_fingerprint(text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.compliance_preview_activity(text, text, text) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_preview_activity(text, text, text) to authenticated';
  end if;
end $$;
