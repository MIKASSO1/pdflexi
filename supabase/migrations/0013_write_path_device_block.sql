-- The write path checks the device too.
-- Run after 0012. Re-run 0010, 0011, 0012 then this file if the earlier migrations are re-applied.
--
-- 0012 blocks a refused sign-up by device, but only in the preflight, which the sheet
-- calls while there is no session. After a reload the sheet submits through
-- submit_company_registration instead, and that function only looked at the address —
-- so a refresh walked past the device block. The body of the original function is kept
-- as submit_company_registration_core, and this wrapper adds the device check before it
-- and records the device when the core refuses the declaration.

do $$
declare
  v_plain boolean;
  v_core boolean;
begin
  select exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_company_registration'
      and pg_get_function_identity_arguments(p.oid) = 'p_payload jsonb'
  ) into v_plain;
  select exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_company_registration_core'
      and pg_get_function_identity_arguments(p.oid) = 'p_payload jsonb'
  ) into v_core;

  if v_plain and v_core then
    -- A re-run after 0008 recreated the plain copy: the core already holds the body.
    drop function public.submit_company_registration(jsonb);
  elsif v_plain then
    alter function public.submit_company_registration(jsonb) rename to submit_company_registration_core;
  end if;
end $$;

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
  v_generic constant text := 'Sorry, this activity is not supported on our platform at this time.';
  v_fingerprint text := public.compliance_signup_fingerprint(p_fingerprint);
  v_email text;
  v_email_domain text;
  v_answer jsonb;
begin
  v_email := lower(btrim(coalesce(
    nullif(p_payload ->> 'email', ''),
    (select u.email from auth.users u where u.id = auth.uid()),
    ''
  )));
  v_email_domain := public.compliance_domain(split_part(v_email, '@', 2));

  -- The owner, the whitelist and the Super Admin are never blocked by a device.
  if v_fingerprint is not null
     and not public.is_super_admin()
     and not public.compliance_whitelisted(v_email, v_email_domain, null)
     and exists (
       select 1 from public.blocked_fingerprints f
       where f.status = 'active'
         and f.kind = 'fingerprint'
         and f.value_hash = public.compliance_hash(v_fingerprint)
     ) then
    return jsonb_build_object('decision', 'rejected', 'code', 'blocked_device',
                              'message', v_generic, 'blocked', true);
  end if;

  v_answer := public.submit_company_registration_core(p_payload);

  -- A refused declaration locks the device the same way the preflight does.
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
    revoke all on function public.submit_company_registration(jsonb, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.submit_company_registration(jsonb, text) to authenticated';
  end if;
end $$;
