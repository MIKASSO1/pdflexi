-- One server-side door finishes onboarding, whatever sign-in method was used.
-- Run after 0015.
--
-- 0015 stopped creating a profile with the auth user, and the sheet writes the profile
-- row after the last step. That write ran from the browser with the `authenticated`
-- role, so it depended on table grants the live project does not always carry
-- ("permission denied for table profiles"), and it repeated the identity rules the
-- database already owns (blocklist on both the address and the device, company
-- classification before the account is finished).
--
-- complete_onboarding keeps every rule in one SECURITY DEFINER function: it reads the
-- session, asks the same blocklist the email paths ask, hands a company declaration to
-- submit_company_registration, and only then writes the profile row with
-- onboarding_completed = true. A blocked address or device, or a restricted company
-- declaration, returns a decision instead of writing anything.
--
-- The owner whitelist, Super Admin and TEST_MODE keep bypassing the blocklist, as they
-- do on every other path.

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
  v_fingerprint text := public.compliance_signup_fingerprint(p_fingerprint);
  v_account_type text;
  v_company jsonb;
  v_meta jsonb;
  v_answer jsonb;
  v_industry text;
  v_interests text[] := '{}'::text[];
  v_profile public.profiles;
begin
  -- Only a signed-in caller can finish; providers create that session themselves.
  if v_uid is null then
    return jsonb_build_object('decision', 'rejected', 'code', 'sign_in_required',
                              'message', 'Sign in first.');
  end if;

  select lower(btrim(u.email)), u.raw_user_meta_data
    into v_email, v_meta
  from auth.users u where u.id = v_uid;
  v_domain := public.compliance_domain(split_part(coalesce(v_email, ''), '@', 2));

  -- Whitelist, Super Admin and TEST_MODE bypass the identity block only; the company
  -- classifier still answers for a company declaration.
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
          or (f.kind = 'fingerprint' and v_fingerprint is not null
              and f.value_hash = public.compliance_hash(v_fingerprint))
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
