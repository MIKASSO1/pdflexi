-- A refused sign-up is remembered by address, not by device.
-- Run after 0017.
--
-- The device fingerprint refused relatives, shared laptops and the owner's own test
-- browsers, and it never stopped someone determined: a clean browser or a VPN changes
-- it in a minute. So the sign-up gate now says no to the address (and a paid domain)
-- only; the fingerprint is still recorded on a refusal so the admin panel can show it,
-- but nothing is ever refused because of it.
--
-- The restricted-activity sentence keeps its neutral refusal on every path. The real
-- enforcement for suspicious accounts lives inside the workspace, not here.

-- 1. The preflight behind the company step: address only.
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

  -- A refused sign-up stays refused on the same address; the device no longer decides.
  if v_email is not null and exists (
    select 1 from public.blocked_fingerprints f
    where f.status = 'active'
      and f.kind = 'email'
      and f.value_hash = public.compliance_hash(v_email)
  ) then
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

      -- Recorded for the admin panel only; it refuses nothing by itself.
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
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.compliance_preview_activity(text, text, text) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_preview_activity(text, text, text) to authenticated';
  end if;
end $$;

-- 2. The signed-in gate after a provider return: address only.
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
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.compliance_account_block(text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_account_block(text) to authenticated';
  end if;
end $$;

-- 3. The company declaration on the signed-in path: no device refusal.
create or replace function public.submit_company_registration(
  p_payload jsonb,
  p_fingerprint text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fingerprint text := public.compliance_signup_fingerprint(p_fingerprint);
  v_answer jsonb;
begin
  v_answer := public.submit_company_registration_core(p_payload);

  -- A refused declaration is still recorded against the device for the admin panel.
  if v_fingerprint is not null
     and v_answer ->> 'code' = 'restricted_activity'
     and not public.compliance_test_mode() then
    perform public.compliance_block_identity(
      'fingerprint', v_fingerprint, 'device ' || left(v_fingerprint, 8),
      'Restricted activity at sign-up', 'registration'
    );
  end if;

  return v_answer;
end;
$$;

revoke all on function public.submit_company_registration(jsonb, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.submit_company_registration(jsonb, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.submit_company_registration(jsonb, text) to authenticated';
  end if;
end $$;

-- 4. The finish door from 0016, with the device branch removed.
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
  v_email text;
  v_domain text;
  v_account_type text;
  v_company jsonb;
  v_meta jsonb;
  v_answer jsonb;
  v_industry text;
  v_interests text[] := '{}'::text[];
  v_profile public.profiles;
begin
  if v_uid is null then
    return jsonb_build_object('decision', 'rejected', 'code', 'sign_in_required',
                              'message', 'Sign in first.');
  end if;

  select lower(btrim(u.email)), u.raw_user_meta_data
    into v_email, v_meta
  from auth.users u where u.id = v_uid;
  v_domain := public.compliance_domain(split_part(coalesce(v_email, ''), '@', 2));

  if not (
    public.is_super_admin()
    or public.compliance_test_mode()
    or public.compliance_whitelisted(v_email, v_domain, null)
  ) then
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
        )
    ) then
      return jsonb_build_object('decision', 'rejected', 'code', 'blocked_identity',
                                'message', v_message, 'blocked', true);
    end if;
  end if;

  v_account_type := case
    when p_payload ->> 'accountType' = 'enterprise' then 'enterprise'
    else 'personal'
  end;

  v_industry := nullif(btrim(coalesce(p_payload ->> 'industry', '')), '');
  v_company := p_payload -> 'company';

  if v_account_type = 'enterprise' and v_company is not null and jsonb_typeof(v_company) = 'object' then
    v_answer := public.submit_company_registration(v_company, p_fingerprint);
    if coalesce(v_answer ->> 'decision', '') in ('rejected', 'invalid', 'locked', 'reverification') then
      return v_answer;
    end if;
    v_industry := coalesce(nullif(v_answer ->> 'industry_label', ''), v_industry);
  end if;

  if jsonb_typeof(p_payload -> 'interests') = 'array' then
    select coalesce(array_agg(value), '{}'::text[])
      into v_interests
    from jsonb_array_elements_text(p_payload -> 'interests') as value;
  end if;

  insert into public.profiles as p (
    id, email, full_name, workspace_name, account_type, personal_purpose,
    enterprise_industry, interests, interest_other, onboarding_completed, updated_at
  ) values (
    v_uid,
    v_email,
    coalesce(
      nullif(btrim(coalesce(p_payload ->> 'companyName', '')), ''),
      nullif(btrim(coalesce(v_meta ->> 'full_name', '')), ''),
      nullif(btrim(coalesce(v_meta ->> 'name', '')), '')
    ),
    nullif(btrim(coalesce(p_payload ->> 'workspaceName', '')), ''),
    v_account_type,
    nullif(btrim(coalesce(p_payload ->> 'purpose', '')), ''),
    v_industry,
    v_interests,
    nullif(btrim(coalesce(p_payload ->> 'interestOther', '')), ''),
    true,
    now()
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = coalesce(excluded.full_name, p.full_name),
    workspace_name = excluded.workspace_name,
    account_type = excluded.account_type,
    personal_purpose = excluded.personal_purpose,
    enterprise_industry = excluded.enterprise_industry,
    interests = excluded.interests,
    interest_other = excluded.interest_other,
    onboarding_completed = true,
    updated_at = now()
  returning * into v_profile;

  return jsonb_build_object('decision', 'accepted', 'profile', to_jsonb(v_profile));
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
