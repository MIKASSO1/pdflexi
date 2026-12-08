-- 0021: a refused sign-up is remembered by the activity text, the address and
-- the IP address, permanently. No device fingerprint is stored or judged.
--
-- Nothing here rewrites the classification rules in 0007-0018: the original
-- functions are kept under *_base names and are called unchanged. These
-- wrappers add two things only:
--   1. before the rule check, a refused activity or a refused IP is answered
--      with the same "not supported" reply without running the classifier;
--   2. after a refusal, the activity text (normalized), the address when it
--      belongs to a real Supabase user, and the request IP are recorded as
--      active blocks that never expire (lifted only by hand, as before).
-- Safe to re-run.

-- ===== 1. Two new block kinds =============================================

alter table public.blocked_fingerprints
  drop constraint if exists blocked_fingerprints_kind_check;
alter table public.blocked_fingerprints
  add constraint blocked_fingerprints_kind_check
  check (kind in ('email', 'domain', 'phone', 'website', 'tax_id', 'fingerprint', 'activity', 'ip'));

-- ===== 2. The request IP, read server-side =================================
-- PostgREST exposes the proxy headers it received; the browser never sends an
-- IP of its own, so this value cannot be chosen by the caller.

create or replace function public.compliance_request_ip()
returns text
language plpgsql
stable
as $$
declare
  v_headers jsonb;
  v_ip text;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;

  v_ip := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(v_headers ->> 'x-real-ip'), ''),
    nullif(btrim(v_headers ->> 'x-forwarded-for'), '')
  );
  v_ip := nullif(btrim(split_part(coalesce(v_ip, ''), ',', 1)), '');

  -- IPv4 or IPv6 and nothing else; a malformed header is ignored, not stored.
  if v_ip is null or v_ip !~ '^[0-9a-fA-F:.]{3,45}$' then
    return null;
  end if;
  return v_ip;
end;
$$;

revoke all on function public.compliance_request_ip() from public;

-- A readable label for the admin panel; the value itself is only ever hashed.
create or replace function public.compliance_refusal_label(p_kind text, p_value text)
returns text
language sql
immutable
as $$
  select case
    when p_kind = 'activity' then left(coalesce(p_value, ''), 60)
    when p_kind = 'ip' then regexp_replace(p_value, '\.[0-9]+$', '.*')
    else coalesce(p_value, '***')
  end;
$$;

revoke all on function public.compliance_refusal_label(text, text) from public;

-- ===== 3. One place that records a refusal =================================

create or replace function public.compliance_refusal_cap_open()
returns boolean
language sql
stable
as $$
  select not public.compliance_test_mode()
     and (select count(*) from public.blocked_fingerprints f
          where f.source = 'preflight' and f.created_at > now() - interval '1 hour') < 300;
$$;

revoke all on function public.compliance_refusal_cap_open() from public;

create or replace function public.compliance_record_refusal(
  p_activity text,
  p_email text,
  p_ip text,
  p_reason text,
  p_source text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_activity text := regexp_replace(btrim(coalesce(p_activity, '')), '\s+', ' ', 'g');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
begin
  if public.compliance_test_mode() then
    return;
  end if;

  if v_activity <> '' and char_length(v_activity) >= 2 then
    perform public.compliance_block_identity(
      'activity', v_activity, public.compliance_refusal_label('activity', v_activity),
      p_reason, p_source
    );
  end if;

  -- The address is remembered only when it belongs to a real Supabase user, so
  -- the public preflight cannot be used to block an arbitrary inbox.
  if v_email is not null
     and exists (select 1 from auth.users u where lower(u.email) = v_email)
  then
    perform public.compliance_block_identity(
      'email', v_email, public.compliance_mask('email', v_email),
      p_reason, p_source
    );
  end if;

  if p_ip is not null then
    perform public.compliance_block_identity(
      'ip', p_ip, public.compliance_refusal_label('ip', p_ip),
      p_reason, p_source
    );
  end if;
end;
$$;

revoke all on function public.compliance_record_refusal(text, text, text, text, text) from public;

create or replace function public.compliance_refusal_hit(p_activity text, p_ip text)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.blocked_fingerprints f
    where f.status = 'active'
      and (
        (f.kind = 'activity'
          and f.value_hash = public.compliance_hash(regexp_replace(btrim(coalesce(p_activity, '')), '\s+', ' ', 'g')))
        or (f.kind = 'ip' and p_ip is not null
          and f.value_hash = public.compliance_hash(p_ip))
      )
  );
$$;

revoke all on function public.compliance_refusal_hit(text, text) from public;

-- ===== 4. Preflight: refuse remembered activity/IP, record new refusals =====

do $$
begin
  if to_regprocedure('public.compliance_preview_activity_base(text, text, text)') is null then
    alter function public.compliance_preview_activity(text, text, text)
      rename to compliance_preview_activity_base;
  end if;
end $$;

revoke all on function public.compliance_preview_activity_base(text, text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.compliance_preview_activity_base(text, text, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.compliance_preview_activity_base(text, text, text) from authenticated';
  end if;
end $$;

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
  v_domain text;
  v_ip text := public.compliance_request_ip();
  v_answer jsonb;
begin
  if v_email is not null then
    v_domain := public.compliance_domain(split_part(v_email, '@', 2));
    if public.compliance_whitelisted(v_email, v_domain, null) then
      return public.compliance_preview_activity_base(p_text, p_email, p_fingerprint);
    end if;
  end if;

  if not public.compliance_test_mode() and public.compliance_refusal_hit(v_text, v_ip) then
    return jsonb_build_object('decision', 'rejected', 'message', v_message, 'blocked', true);
  end if;

  v_answer := public.compliance_preview_activity_base(p_text, p_email, p_fingerprint);

  if coalesce(v_answer ->> 'decision', '') = 'rejected'
     and public.compliance_refusal_cap_open() then
    perform public.compliance_record_refusal(
      v_text, v_email, v_ip,
      'Restricted activity at sign-up', 'preflight'
    );
  end if;

  return v_answer;
end;
$$;

revoke all on function public.compliance_preview_activity(text, text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.compliance_preview_activity(text, text, text) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_preview_activity(text, text, text) to authenticated';
  end if;
end $$;

-- ===== 5. Finishing onboarding: same memory on the signed-in path ==========

do $$
begin
  if to_regprocedure('public.complete_onboarding_base(jsonb, text)') is null then
    alter function public.complete_onboarding(jsonb, text)
      rename to complete_onboarding_base;
  end if;
end $$;

revoke all on function public.complete_onboarding_base(jsonb, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.complete_onboarding_base(jsonb, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.complete_onboarding_base(jsonb, text) from authenticated';
  end if;
end $$;

create or replace function public.complete_onboarding(
  p_payload jsonb,
  p_fingerprint text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message constant text := 'Sorry, this activity is not supported on our platform at this time.';
  v_uid uuid := auth.uid();
  v_activity text := regexp_replace(btrim(coalesce(p_payload -> 'company' ->> 'activity', '')), '\s+', ' ', 'g');
  v_email text;
  v_ip text := public.compliance_request_ip();
  v_answer jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('decision', 'rejected', 'code', 'sign_in_required',
                              'message', 'Sign in first.');
  end if;

  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;

  if not public.is_super_admin()
     and not public.compliance_test_mode()
     and public.compliance_refusal_hit(v_activity, v_ip) then
    -- The text or the IP is already refused: this account is refused with it,
    -- and its address and IP join the block so every later visit is refused.
    perform public.compliance_record_refusal(
      v_activity, v_email, v_ip,
      'Restricted activity at sign-up', 'registration'
    );
    return jsonb_build_object('decision', 'rejected', 'code', 'blocked_identity',
                              'message', v_message, 'blocked', true);
  end if;

  v_answer := public.complete_onboarding_base(p_payload, p_fingerprint);

  if coalesce(v_answer ->> 'decision', '') = 'rejected'
     and not public.is_super_admin() then
    perform public.compliance_record_refusal(
      v_activity, v_email, v_ip,
      'Restricted activity at sign-up', 'registration'
    );
  end if;

  return v_answer;
end;
$$;

revoke all on function public.complete_onboarding(jsonb, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.complete_onboarding(jsonb, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.complete_onboarding(jsonb, text) to authenticated';
  end if;
end $$;

-- ===== 6. Sign-in gate: a refused IP is refused here too ====================
-- This is what ends a Google sign-up that slipped past the preflight: the
-- account exists but every later visit is answered with the refusal.

do $$
begin
  if to_regprocedure('public.compliance_account_block_base(text)') is null then
    alter function public.compliance_account_block(text)
      rename to compliance_account_block_base;
  end if;
end $$;

revoke all on function public.compliance_account_block_base(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.compliance_account_block_base(text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.compliance_account_block_base(text) from authenticated';
  end if;
end $$;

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
  v_ip text := public.compliance_request_ip();
  v_answer jsonb;
begin
  v_answer := public.compliance_account_block_base(p_fingerprint);

  if coalesce(v_answer ->> 'decision', 'accepted') <> 'accepted'
     or v_uid is null
     or v_ip is null
     or public.is_super_admin()
     or public.compliance_test_mode() then
    return v_answer;
  end if;

  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;
  v_domain := public.compliance_domain(split_part(coalesce(v_email, ''), '@', 2));

  if public.compliance_whitelisted(v_email, v_domain, null) then
    return v_answer;
  end if;

  if exists (
    select 1 from public.blocked_fingerprints f
    where f.status = 'active' and f.kind = 'ip'
      and f.value_hash = public.compliance_hash(v_ip)
  ) then
    return jsonb_build_object('decision', 'rejected', 'code', 'blocked_identity',
                              'message', v_message, 'blocked', true);
  end if;

  return v_answer;
end;
$$;

revoke all on function public.compliance_account_block(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.compliance_account_block(text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_account_block(text) to authenticated';
  end if;
end $$;
