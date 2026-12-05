-- Activity preflight: classify the Step 2 sentence before the email step.
-- Run after 0008. Re-run 0008 then this file if 0007 is re-applied, because 0007
-- rewrites the keyword arrays.
--
-- Why it exists: with email confirmation on, a new sign-up has no session at Step 2
-- and cannot call submit_company_registration (it needs auth.uid()). The account was
-- therefore created and the activation link sent before any classification ran.
-- compliance_preview_activity() runs the same rules, writes nothing and returns only
-- the decision; the write-side RPC keeps its own check unchanged.

-- 1. Keyword coverage for word variants the boundary match misses ---------------
-- compliance_forbidden_keyword() matches whole words, so "alcohol" does not catch
-- "alcoholic" and "pig" does not catch "pigs". Add the inflected forms explicitly.

update public.industry_taxonomy t
   set keywords = (
         select array_agg(distinct w order by w)
           from unnest(t.keywords || v.extra) as w
       )
  from (values
    ('alcohol',        array['alcoholic', 'alcoholism', 'wines', 'beers', 'liquors', 'booze']),
    ('trade-alcohol',  array['alcoholic', 'wines', 'beers', 'liquors', 'booze']),
    ('mfg-alcohol',    array['alcoholic', 'wines', 'beers', 'liquors', 'distillery']),
    ('fb-alcohol',     array['alcoholic', 'wines', 'beers', 'liquors', 'liquor store']),
    ('pork',           array['pigs', 'porcine', 'pork meat', 'pig meat']),
    ('trade-pork',     array['pig', 'pigs', 'swine', 'lard', 'porcine']),
    ('fb-pork',        array['pig', 'pigs', 'swine', 'lard', 'porcine']),
    ('tobacco',        array['cigarettes', 'cigars', 'nicotine', 'vapes', 'e-cigarette', 'ecigarette']),
    ('trade-tobacco',  array['cigarettes', 'cigars', 'nicotine', 'vapes']),
    ('gambling',       array['bets', 'casinos', 'lotteries', 'sports betting', 'betting shop']),
    ('banking-finance',array['interest', 'payday loan', 'payday lending']),
    ('it-fintech',     array['interest', 'payday loan']),
    ('re-mortgage',    array['interest', 'payday loan'])
  ) as v(slug, extra)
 where t.slug = v.slug;

-- 2. The preflight ---------------------------------------------------------------
-- Same order as submit_company_registration: whitelisted identity, forbidden scan,
-- supported match, then a human. No table writes, no fingerprint, no keyword or
-- taxonomy in the answer: the caller learns the decision and nothing else. The email
-- is optional and only lets an owner-whitelisted address through, as the RPC does.

create or replace function public.compliance_preview_activity(p_text text, p_email text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_text text := regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g');
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_answer jsonb;
begin
  if v_email <> ''
     and public.compliance_whitelisted(
           v_email,
           public.compliance_domain(split_part(v_email, '@', 2)),
           null) then
    return jsonb_build_object('decision', 'accepted');
  end if;

  if char_length(v_text) < 10 then
    return jsonb_build_object(
      'decision', 'invalid',
      'message', 'Describe your business activity in one sentence (at least 10 characters).'
    );
  end if;

  v_answer := public.compliance_classify_activity(v_text);

  if (v_answer ->> 'decision') = 'forbidden' then
    return jsonb_build_object(
      'decision', 'rejected',
      'message', 'Sorry, this activity is not supported on our platform at this time.'
    );
  end if;

  if (v_answer ->> 'decision') = 'supported' then
    return jsonb_build_object('decision', 'accepted');
  end if;

  return jsonb_build_object('decision', 'manual_review');
end;
$$;

revoke all on function public.compliance_preview_activity(text, text) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.compliance_preview_activity(text, text) to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_preview_activity(text, text) to authenticated';
  end if;
end $$;
