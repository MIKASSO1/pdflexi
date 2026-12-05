-- Step 2 activity rule: one free-text field, a fixed blocklist, no manual review.
-- Run after 0009. Re-runnable.
--
-- The rule is now exactly: if the sentence contains a blocklisted term, refuse it
-- with one neutral message; anything else is accepted. The list below is the single
-- source of truth and lives in this table, so the browser never holds a copy and the
-- decision is always made here. Whitelisted identities and the Super Admin still
-- bypass it; TEST_MODE still keeps test accounts out of the fingerprint list.

-- 1. The blocklist ---------------------------------------------------------------

create table if not exists public.activity_blocklist (
  term text primary key,
  category text not null,
  created_at timestamptz not null default now(),
  -- Plain lowercase words and spaces only: the matcher builds a word-boundary
  -- pattern from the term, so no regex metacharacter may enter it.
  constraint activity_blocklist_term_plain check (term = lower(btrim(term)) and term <> '' and term ~ '^[a-z0-9 -]+$')
);

alter table public.activity_blocklist enable row level security;
revoke all on table public.activity_blocklist from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.activity_blocklist from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.activity_blocklist from authenticated';
  end if;
end $$;

insert into public.activity_blocklist (term, category) values
  -- Pork and its products
  ('pork', 'pork'), ('pig', 'pork'), ('pigs', 'pork'), ('swine', 'pork'),
  ('ham', 'pork'), ('bacon', 'pork'), ('lard', 'pork'), ('pepperoni', 'pork'),
  -- Alcohol
  ('alcohol', 'alcohol'), ('alcoholic', 'alcohol'), ('wine', 'alcohol'),
  ('beer', 'alcohol'), ('liquor', 'alcohol'), ('spirits', 'alcohol'),
  ('vodka', 'alcohol'), ('whisky', 'alcohol'), ('whiskey', 'alcohol'),
  ('champagne', 'alcohol'), ('brewery', 'alcohol'), ('winery', 'alcohol'),
  ('bar', 'alcohol'), ('pub', 'alcohol'), ('nightclub', 'alcohol'),
  -- Gambling
  ('gambling', 'gambling'), ('gamble', 'gambling'), ('betting', 'gambling'),
  ('bet', 'gambling'), ('casino', 'gambling'), ('lottery', 'gambling'),
  ('poker', 'gambling'), ('slot', 'gambling'), ('slots', 'gambling'),
  ('bingo', 'gambling'),
  -- Tobacco
  ('tobacco', 'tobacco'), ('cigarette', 'tobacco'), ('cigarettes', 'tobacco'),
  ('cigar', 'tobacco'), ('cigars', 'tobacco'), ('vape', 'tobacco'),
  ('vaping', 'tobacco'), ('e-cigarette', 'tobacco'), ('hookah', 'tobacco'),
  ('shisha', 'tobacco'),
  -- Interest-based banking and finance
  ('bank', 'finance'), ('banking', 'finance'), ('conventional bank', 'finance'),
  ('commercial bank', 'finance'), ('interest', 'finance'), ('lending', 'finance'),
  ('loan', 'finance'), ('loans', 'finance'), ('credit card', 'finance'),
  ('usury', 'finance'), ('riba', 'finance'), ('pawn', 'finance'),
  ('payday loan', 'finance'),
  -- Drugs
  ('drugs', 'drugs'), ('drug', 'drugs'), ('cannabis', 'drugs'),
  ('marijuana', 'drugs'), ('cocaine', 'drugs'), ('heroin', 'drugs'),
  ('narcotics', 'drugs'),
  -- Adult content
  ('adult entertainment', 'adult'), ('porn', 'adult'), ('pornography', 'adult'),
  ('escort', 'adult'), ('strip club', 'adult'), ('sex shop', 'adult'),
  -- Divination
  ('horoscope', 'divination'), ('astrology', 'divination'),
  ('fortune telling', 'divination'), ('tarot', 'divination')
on conflict (term) do update set category = excluded.category;

-- 2. One matcher for every caller ------------------------------------------------
-- Whole-word match, longest term first. Only this list decides: the taxonomy's
-- older keyword arrays no longer gate a registration.

create or replace function public.compliance_forbidden_keyword(p_text text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select b.term
  from public.activity_blocklist b
  where lower(coalesce(p_text, '')) ~ ('\m' || b.term || '\M')
  order by length(b.term) desc, b.term
  limit 1;
$$;

revoke all on function public.compliance_forbidden_keyword(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_forbidden_keyword(text) to authenticated';
  end if;
end $$;

-- 3. Classifier: forbidden or accepted, nothing else ------------------------------
-- A single supported sub-industry still supplies a label for the admin panel, but
-- zero or several matches no longer send the signup to a human.

create or replace function public.compliance_classify_activity(p_text text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_text text := regexp_replace(lower(btrim(coalesce(p_text, ''))), '\s+', ' ', 'g');
  v_keyword text;
  v_hits jsonb;
  v_count integer := 0;
begin
  v_keyword := public.compliance_forbidden_keyword(v_text);
  if v_keyword is not null then
    return jsonb_build_object('decision', 'forbidden', 'keyword', v_keyword);
  end if;

  if v_text = '' then
    return jsonb_build_object('decision', 'accepted', 'matches', 0);
  end if;

  with hits as (
    select distinct sub.id as sub_id, sub.slug as sub_slug, sub.name as sub_name,
                    parent.id as main_id, parent.name as main_name
    from public.industry_taxonomy sub
    join public.industry_taxonomy parent on parent.id = sub.parent_id
    where sub.level = 2 and sub.status = 'supported'
      and parent.status = 'supported'
      and exists (
        select 1
        from unnest(sub.keywords) as k(word)
        where k.word <> ''
          and v_text ~ ('\m' || k.word || '\M')
      )
  )
  select count(*), jsonb_agg(jsonb_build_object(
           'sub_industry_id', sub_id, 'sub_slug', sub_slug, 'sub_name', sub_name,
           'main_industry_id', main_id, 'main_name', main_name))
    into v_count, v_hits
  from hits;

  if v_count = 1 then
    return jsonb_build_object('decision', 'accepted') || (v_hits -> 0);
  end if;

  return jsonb_build_object('decision', 'accepted', 'matches', v_count);
end;
$$;

revoke all on function public.compliance_classify_activity(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_classify_activity(text) to authenticated';
  end if;
end $$;

-- 4. The write-side RPC ----------------------------------------------------------
-- The blocklist scan runs before the disposable-inbox and fingerprint lookups, so a
-- restricted sentence is refused on its own merit. The whitelist and the Super Admin
-- still bypass it; nothing else does.

create or replace function public.submit_company_registration(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_generic constant text := 'We cannot create an account with this information at this time.';
  v_activity_message constant text := 'Sorry, this activity is not supported on our platform at this time.';
  v_uid uuid := auth.uid();
  v_name text;
  v_activity text;
  v_class jsonb;
  v_email text;
  v_email_domain text;
  v_website text;
  v_phone text;
  v_tax text;
  v_main_slug text;
  v_sub_slug text;
  v_other_main text;
  v_other_sub text;
  v_legacy boolean := false;
  v_main public.industry_taxonomy%rowtype;
  v_sub public.industry_taxonomy%rowtype;
  v_main_found boolean := false;
  v_sub_found boolean := false;
  v_other_mode boolean := false;
  v_products text[];
  v_scan text;
  v_keyword text;
  v_super boolean;
  v_whitelisted boolean;
  v_test boolean;
  v_hit public.blocked_fingerprints%rowtype;
  v_existing public.companies%rowtype;
  v_has_company boolean := false;
  v_locked boolean := false;
  v_company_id uuid;
  v_review_id uuid;
  v_industry_label text;
  v_status text;
  v_reason text;
begin
  -- 4.1 Sign in required -------------------------------------------------------
  if v_uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  -- 4.2 Company name and the one activity field --------------------------------
  v_name := btrim(coalesce(p_payload ->> 'company_name', ''));
  if length(v_name) < 2 or length(v_name) > 80 then
    return jsonb_build_object('decision', 'invalid', 'field', 'company_name',
                              'message', 'Tell us the company name.');
  end if;

  v_activity := regexp_replace(btrim(coalesce(p_payload ->> 'activity', '')), '\s+', ' ', 'g');
  if length(v_activity) < 10 then
    return jsonb_build_object('decision', 'invalid', 'field', 'activity',
                              'message', 'Write your field of work (at least 10 characters).');
  end if;
  if length(v_activity) > 600 then
    return jsonb_build_object('decision', 'invalid', 'field', 'activity',
                              'message', 'Keep the description within 600 characters.');
  end if;

  select coalesce(array_agg(btrim(item) order by ord), '{}')
    into v_products
  from jsonb_array_elements_text(coalesce(p_payload -> 'products', '[]'::jsonb))
       with ordinality as t(item, ord)
  where btrim(item) <> '';

  if array_length(v_products, 1) > 3 then
    return jsonb_build_object('decision', 'invalid', 'field', 'products',
                              'message', 'List at most three products or services.');
  end if;

  v_email := lower(btrim(coalesce(
    nullif(p_payload ->> 'email', ''),
    (select u.email from auth.users u where u.id = v_uid),
    ''
  )));
  v_email_domain := public.compliance_domain(split_part(v_email, '@', 2));
  v_website := public.compliance_domain(p_payload ->> 'website');
  v_phone := public.compliance_digits(p_payload ->> 'phone');
  v_tax := nullif(lower(regexp_replace(coalesce(p_payload ->> 'tax_id', ''), '[^a-zA-Z0-9]', '', 'g')), '');

  -- 4.3 Identify the caller ----------------------------------------------------
  v_super := public.is_super_admin();
  v_test := public.compliance_test_mode();
  v_whitelisted := public.compliance_whitelisted(v_email, v_email_domain, v_phone);

  select * into v_existing from public.companies c where c.owner_id = v_uid;
  v_has_company := found;
  v_locked := v_has_company and v_existing.industry_locked;

  -- 4.4 Optional legacy fields (company settings, older clients) ----------------
  -- Step 2 sends only the activity sentence, but an older payload is still read.
  v_main_slug := lower(btrim(coalesce(p_payload ->> 'main_industry', '')));
  v_sub_slug := lower(btrim(coalesce(p_payload ->> 'sub_industry', '')));
  v_other_main := btrim(coalesce(p_payload ->> 'other_main_industry', ''));
  v_other_sub := btrim(coalesce(p_payload ->> 'other_sub_industry', ''));
  v_legacy := v_main_slug <> '';

  if v_legacy and v_main_slug <> 'other' then
    select * into v_main from public.industry_taxonomy t where t.level = 1 and t.slug = v_main_slug;
    v_main_found := found;
  end if;

  if v_legacy then
    if v_main_slug = 'other' or v_other_main <> '' or not v_main_found then
      v_other_mode := true;
    else
      select * into v_sub
      from public.industry_taxonomy t
      where t.level = 2 and t.slug = v_sub_slug and t.parent_id = v_main.id;
      v_sub_found := found;
      if v_sub_slug = 'other' or v_other_sub <> '' or not v_sub_found then
        v_other_mode := true;
      end if;
    end if;
  end if;

  -- 4.5 The blocklist scan comes first -----------------------------------------
  -- Every free-text piece the caller sent is scanned before any other check.
  v_scan := concat_ws(' ', v_activity, v_other_main, v_other_sub,
                      array_to_string(v_products, ' '),
                      case when v_main_found then v_main.name end,
                      case when v_sub_found then v_sub.name end);
  v_keyword := public.compliance_forbidden_keyword(v_scan);
  if v_keyword is not null then
    v_reason := 'Activity mentions a restricted activity: ' || v_keyword;
  elsif v_main_found and v_main.status = 'forbidden' then
    v_reason := 'Main industry is restricted: ' || v_main.name;
  elsif v_sub_found and v_sub.status = 'forbidden' then
    v_reason := 'Sub-industry is restricted: ' || v_main.name || ' > ' || v_sub.name;
  end if;

  -- Anything not blocklisted passes. A single supported match only supplies a label.
  if (not v_legacy or v_other_mode) then
    v_class := public.compliance_classify_activity(v_activity);
    if v_class ? 'sub_industry_id' and v_reason is null then
      select * into v_main from public.industry_taxonomy t
       where t.id = (v_class ->> 'main_industry_id')::integer;
      select * into v_sub from public.industry_taxonomy t
       where t.id = (v_class ->> 'sub_industry_id')::integer;
      v_main_found := v_main.id is not null;
      v_sub_found := v_sub.id is not null;
      v_other_mode := false;
    end if;
  end if;

  v_industry_label :=
    case
      when v_main_found and v_sub_found then v_main.name || ' > ' || v_sub.name
      else coalesce(nullif(v_other_main, ''), 'Other') || ' > ' ||
           coalesce(nullif(v_other_sub, ''), 'Other')
    end;

  -- A certified industry is locked for the life of the account.
  if v_locked and v_sub_found
     and v_existing.sub_industry_id is distinct from v_sub.id then
    return jsonb_build_object('decision', 'locked', 'code', 'industry_locked',
                              'message', 'Your certified industry is locked. Contact support to change it.');
  end if;

  -- 4.6 Whitelisted or Super Admin never gets blocked ---------------------------
  if v_super or v_whitelisted then
    insert into public.companies (
      owner_id, name, activity, main_industry_id, sub_industry_id, main_industry, sub_industry,
      industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
    ) values (
      v_uid, v_name, v_activity,
      case when v_main_found then v_main.id end, case when v_sub_found then v_sub.id end,
      case when v_main_found then v_main.name else 'Other' end,
      case when v_sub_found then v_sub.name else 'Other' end,
      v_industry_label, v_products, v_website, v_phone, v_tax, v_email,
      case when v_has_company and v_existing.status in ('approved', 'suspended', 'banned')
           then v_existing.status else 'pending_verification' end,
      null
    )
    on conflict (owner_id) do update set
      name = excluded.name, activity = excluded.activity,
      main_industry_id = excluded.main_industry_id,
      sub_industry_id = excluded.sub_industry_id, main_industry = excluded.main_industry,
      sub_industry = excluded.sub_industry, industry_label = excluded.industry_label,
      products = excluded.products, website = excluded.website, phone = excluded.phone,
      tax_id = excluded.tax_id, contact_email = excluded.contact_email,
      status = excluded.status, rejection_code = null, updated_at = now()
    returning id into v_company_id;

    return jsonb_build_object(
      'decision', 'accepted', 'code', case when v_super then 'super_admin' else 'whitelisted' end,
      'message', 'Submitted for verification.', 'company_id', v_company_id,
      'industry_label', v_industry_label, 'status', 'pending_verification'
    );
  end if;

  -- 4.7 Restricted activity ----------------------------------------------------
  if v_reason is not null then
    -- A certified company that edits its declaration is sent back for
    -- re-verification instead of being fingerprinted and locked out.
    if v_has_company and v_existing.industry_locked then
      update public.companies
         set activity = v_activity, status = 'reverification', updated_at = now()
       where id = v_existing.id;

      insert into public.manual_review_queue (company_id, reason, snapshot)
      values (v_existing.id, v_reason, p_payload)
      returning id into v_review_id;

      return jsonb_build_object('decision', 'reverification', 'code', 'restricted_activity',
                                'message', 'Your declaration needs re-verification before it can go live.',
                                'company_id', v_existing.id, 'review_id', v_review_id);
    end if;

    insert into public.companies (
      owner_id, name, activity, main_industry_id, sub_industry_id, main_industry, sub_industry,
      industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
    ) values (
      v_uid, v_name, v_activity,
      case when v_main_found then v_main.id end, case when v_sub_found then v_sub.id end,
      case when v_main_found then v_main.name else 'Other' end,
      case when v_sub_found then v_sub.name else 'Other' end,
      v_industry_label, v_products, v_website, v_phone, v_tax, v_email,
      'rejected', 'restricted_activity'
    )
    on conflict (owner_id) do update set
      name = excluded.name, activity = excluded.activity,
      main_industry_id = excluded.main_industry_id,
      sub_industry_id = excluded.sub_industry_id, main_industry = excluded.main_industry,
      sub_industry = excluded.sub_industry, industry_label = excluded.industry_label,
      products = excluded.products, website = excluded.website, phone = excluded.phone,
      tax_id = excluded.tax_id, contact_email = excluded.contact_email,
      status = 'rejected', rejection_code = 'restricted_activity', updated_at = now()
    returning id into v_company_id;

    if not v_test then
      perform public.compliance_block_company_identities(
        v_email, v_website, v_phone, v_tax, v_reason, 'registration'
      );
    end if;

    return jsonb_build_object('decision', 'rejected', 'code', 'restricted_activity',
                              'message', v_activity_message, 'blocked', true);
  end if;

  -- 4.8 A locked company whose new sentence no longer resolves cleanly ---------
  if v_locked and not (v_main_found and v_sub_found) then
    update public.companies
       set activity = v_activity, status = 'reverification', updated_at = now()
     where id = v_existing.id;

    insert into public.manual_review_queue (company_id, reason, snapshot)
    values (v_existing.id, 'Locked industry with an unclear declaration: ' || v_activity, p_payload)
    returning id into v_review_id;

    return jsonb_build_object('decision', 'reverification', 'code', 'manual_review',
                              'message', 'Your declaration needs re-verification before it can go live.',
                              'company_id', v_existing.id, 'review_id', v_review_id);
  end if;

  -- 4.9 Disposable inboxes and fingerprint lookup -------------------------------
  if v_email_domain is not null
     and exists (select 1 from public.disposable_email_domains d where d.domain = v_email_domain) then
    return jsonb_build_object('decision', 'invalid', 'field', 'email',
                              'message', 'Use your work email address, not a temporary inbox.');
  end if;

  select f.* into v_hit
  from public.blocked_fingerprints f
  where f.status = 'active'
    and (
      (f.kind = 'email' and f.value_hash = public.compliance_hash(v_email))
      or (f.kind = 'domain' and v_email_domain is not null
          and not exists (select 1 from public.free_email_domains d where d.domain = v_email_domain)
          and f.value_hash = public.compliance_hash(v_email_domain))
      or (f.kind = 'website' and v_website is not null
          and f.value_hash = public.compliance_hash(v_website))
      or (f.kind = 'phone' and v_phone is not null
          and f.value_hash = public.compliance_hash(v_phone))
      or (f.kind = 'tax_id' and v_tax is not null
          and f.value_hash = public.compliance_hash(v_tax))
    )
  limit 1;

  if found then
    return jsonb_build_object('decision', 'rejected', 'code', 'blocked_identity',
                              'message', v_generic, 'blocked', true);
  end if;

  -- 4.10 Accepted ---------------------------------------------------------------
  insert into public.companies (
    owner_id, name, activity, main_industry_id, sub_industry_id, main_industry, sub_industry,
    industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
  ) values (
    v_uid, v_name, v_activity,
    case when v_main_found then v_main.id end, case when v_sub_found then v_sub.id end,
    case when v_main_found then v_main.name else 'Other' end,
    case when v_sub_found then v_sub.name else 'Other' end,
    v_industry_label, v_products, v_website, v_phone, v_tax, v_email,
    'pending_verification', null
  )
  on conflict (owner_id) do update set
    name = excluded.name, activity = excluded.activity,
    main_industry_id = excluded.main_industry_id,
    sub_industry_id = excluded.sub_industry_id, main_industry = excluded.main_industry,
    sub_industry = excluded.sub_industry, industry_label = excluded.industry_label,
    products = excluded.products, website = excluded.website, phone = excluded.phone,
    tax_id = excluded.tax_id, contact_email = excluded.contact_email,
    status = excluded.status, rejection_code = null, updated_at = now()
  returning id into v_company_id;

  v_status := 'pending_verification';
  return jsonb_build_object('decision', 'accepted', 'code', 'accepted',
                            'message', 'Submitted for verification.',
                            'company_id', v_company_id, 'industry_label', v_industry_label,
                            'status', v_status);
end;
$$;

revoke all on function public.submit_company_registration(jsonb) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.submit_company_registration(jsonb) to authenticated';
  end if;
end $$;

-- 5. The preflight before the email step ----------------------------------------
-- Signed out, no session: the sentence is scanned here and the answer is rejected or
-- accepted. No writes, no taxonomy, no matched word in the reply.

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
      'message', 'Write your field of work (at least 10 characters).'
    );
  end if;

  if public.compliance_forbidden_keyword(v_text) is not null then
    return jsonb_build_object(
      'decision', 'rejected',
      'message', 'Sorry, this activity is not supported on our platform at this time.'
    );
  end if;

  return jsonb_build_object('decision', 'accepted');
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
