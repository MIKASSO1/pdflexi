-- Company activity compliance: one free-text declaration, decided in the database.
-- Run once in the Supabase SQL editor after 0007. Safe to re-run, but re-running
-- 0007 afterwards restores the old labels and empty keyword lists; run 0008 again.
--
-- The client sends { company_name, activity }. Everything else stays where it was:
-- fingerprints, whitelist, Super Admin bypass, TEST_MODE, the review queue and the
-- warning/suspension/ban strikes. No browser fingerprinting, no client-side decision.

-- 1. The declared sentence ------------------------------------------------------

alter table public.companies add column if not exists activity text;

-- 2. Neutral, global-facing labels ----------------------------------------------
-- The rule set is unchanged; only words that assume a religion are removed from
-- everything the UI and the admin panel display.

update public.industry_taxonomy t
   set name = n.name
  from (values
    ('agriculture',    'Agriculture'),
    ('real-estate',    'Real Estate'),
    ('food-beverage',  'Food & Beverage'),
    ('pork',           'Pork & Processed Meat'),
    ('trade-halal-food', 'Food & Groceries'),
    ('trade-pork',       'Pork & Processed Meat'),
    ('mfg-halal-food',   'Food Processing'),
    ('health-pharmacy',  'Pharmacy'),
    ('agri-livestock',   'Livestock'),
    ('pro-accounting',   'Accounting'),
    ('it-fintech',       'Lending & Credit'),
    ('fb-restaurant',    'Restaurant'),
    ('fb-catering',      'Catering'),
    ('fb-retail',        'Food Retail'),
    ('fb-bakery',        'Bakery')
  ) as n(slug, name)
 where t.slug = n.slug and t.name <> n.name;

-- Supported sub-industries carry keyword lists so a clear one-sentence
-- declaration can be recognised without a picker. Forbidden rows keep their
-- own lists from 0007.
update public.industry_taxonomy t
   set keywords = k.words
  from (values
    ('trade-clothing',      array['clothing', 'clothes', 'textile', 'textiles', 'apparel', 'garment', 'garments', 'fashion']),
    ('trade-electronics',   array['electronics', 'consumer electronics', 'appliances', 'gadgets']),
    ('trade-building',      array['building materials', 'cement', 'timber', 'hardware supplies']),
    ('trade-halal-food',    array['groceries', 'grocery', 'supermarket', 'packaged food']),
    ('trade-furniture',     array['furniture', 'homeware', 'home decor']),
    ('trade-general',       array['general goods', 'wholesale goods', 'retail goods', 'stationery']),
    ('mfg-halal-food',      array['food processing', 'food manufacturing', 'food production']),
    ('mfg-textiles',        array['textile mill', 'spinning', 'weaving', 'fabric production']),
    ('mfg-furniture',       array['furniture manufacturing', 'joinery', 'woodworking']),
    ('mfg-packaging',       array['packaging', 'cartons', 'container manufacturing']),
    ('mfg-machinery',       array['machinery', 'industrial equipment', 'machine tools']),
    ('mfg-chemicals',       array['chemicals', 'chemical manufacturing', 'industrial chemicals']),
    ('it-software',         array['software', 'saas', 'app development', 'programming']),
    ('it-hardware',         array['computer hardware', 'servers', 'hardware assembly']),
    ('it-hosting',          array['hosting', 'cloud hosting', 'data center', 'datacenter', 'colocation']),
    ('it-data',             array['data analytics', 'business intelligence', 'data science', 'analytics']),
    ('it-services',         array['it support', 'managed services', 'technical support', 'helpdesk']),
    ('health-clinics',      array['clinic', 'clinics', 'hospital', 'hospitals', 'medical practice']),
    ('health-pharmacy',     array['pharmacy', 'pharmacies', 'chemist', 'prescriptions', 'medicines']),
    ('health-devices',      array['medical devices', 'medical equipment', 'prosthetics']),
    ('health-labs',         array['laboratory', 'laboratories', 'lab testing', 'diagnostics']),
    ('legal-firm',          array['law firm', 'lawyers', 'attorney', 'legal advice', 'litigation']),
    ('legal-compliance',    array['compliance', 'governance', 'regulatory affairs']),
    ('legal-notary',        array['notary', 'document services', 'attestation']),
    ('edu-schools',         array['school', 'schools', 'university', 'universities', 'academy', 'college']),
    ('edu-training',        array['training', 'courses', 'workshops', 'tutoring']),
    ('edu-edtech',          array['edtech', 'e-learning', 'online learning']),
    ('gov-ministry',        array['ministry', 'government agency', 'public authority']),
    ('gov-municipal',       array['municipality', 'municipal services', 'city services']),
    ('gov-public',          array['public services', 'civil service']),
    ('con-contracting',     array['contracting', 'general contractor', 'construction']),
    ('con-engineering',     array['engineering', 'structural engineering', 'civil engineering']),
    ('con-materials',       array['construction materials', 'aggregates', 'ready-mix']),
    ('con-interiors',       array['interior design', 'fit-out', 'fitout', 'interiors']),
    ('agri-crops',          array['farming', 'crops', 'agriculture', 'crop production']),
    ('agri-livestock',      array['livestock', 'cattle', 'poultry', 'sheep', 'animal husbandry']),
    ('agri-dairy',          array['dairy', 'milk production', 'cheese']),
    ('agri-horticulture',   array['horticulture', 'greenhouse', 'nursery']),
    ('log-freight',         array['freight', 'freight forwarding', 'cargo']),
    ('log-courier',         array['courier', 'delivery', 'parcel', 'last mile']),
    ('log-warehouse',       array['warehousing', 'warehouse', 'storage', 'fulfilment', 'fulfillment']),
    ('log-shipping',        array['shipping', 'ports', 'maritime', 'vessel']),
    ('pro-consulting',      array['management consulting', 'business consulting', 'advisory']),
    ('pro-accounting',      array['accounting', 'bookkeeping', 'auditing', 'tax preparation']),
    ('pro-hr',              array['human resources', 'recruitment', 'staffing', 'payroll']),
    ('pro-marketing',       array['marketing', 'advertising', 'branding', 'design agency', 'creative agency']),
    ('re-brokerage',        array['real estate brokerage', 'property brokerage', 'realtor']),
    ('re-development',      array['property development', 'real estate development']),
    ('re-property',         array['property management', 'facilities management', 'building management'])
  ) as k(slug, words)
 where t.slug = k.slug and t.status = 'supported';

-- 3. Classifying one sentence ----------------------------------------------------
-- Forbidden keywords win. Otherwise the sentence is accepted only when exactly one
-- supported sub-industry matches; zero or several matches go to a human.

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
  if v_text = '' then
    return jsonb_build_object('decision', 'review', 'matches', 0);
  end if;

  v_keyword := public.compliance_forbidden_keyword(v_text);
  if v_keyword is not null then
    return jsonb_build_object('decision', 'forbidden', 'keyword', v_keyword);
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
    return jsonb_build_object('decision', 'supported') || (v_hits -> 0);
  end if;

  return jsonb_build_object('decision', 'review', 'matches', v_count);
end;
$$;

revoke all on function public.compliance_classify_activity(text) from public;
grant execute on function public.compliance_classify_activity(text) to authenticated;

-- 4. The decision function ------------------------------------------------------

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

  -- 4.2 Company name and the one-sentence activity -----------------------------
  v_name := btrim(coalesce(p_payload ->> 'company_name', ''));
  if length(v_name) < 2 or length(v_name) > 80 then
    return jsonb_build_object('decision', 'invalid', 'field', 'company_name',
                              'message', 'Tell us the company name.');
  end if;

  v_activity := regexp_replace(btrim(coalesce(p_payload ->> 'activity', '')), '\s+', ' ', 'g');
  if length(v_activity) < 10 then
    return jsonb_build_object('decision', 'invalid', 'field', 'activity',
                              'message', 'Describe your business activity in one sentence.');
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

  -- 4.4 Classification ---------------------------------------------------------
  -- Optional legacy fields are still honoured (company settings, older clients),
  -- but Step 2 sends only the activity sentence.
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

  if v_main_found and v_main.status = 'forbidden' then
    v_reason := 'Main industry is restricted: ' || v_main.name;
  elsif v_sub_found and v_sub.status = 'forbidden' then
    v_reason := 'Sub-industry is restricted: ' || v_main.name || ' > ' || v_sub.name;
  end if;

  -- The free-text activity decides unless a full legacy classification was sent.
  if v_reason is null and (not v_legacy or v_other_mode) then
    v_class := public.compliance_classify_activity(v_activity);
    if v_class ->> 'decision' = 'forbidden' then
      v_reason := 'Activity mentions a restricted activity: ' || (v_class ->> 'keyword');
    elsif v_class ->> 'decision' = 'supported' then
      select * into v_main from public.industry_taxonomy t
       where t.id = (v_class ->> 'main_industry_id')::integer;
      select * into v_sub from public.industry_taxonomy t
       where t.id = (v_class ->> 'sub_industry_id')::integer;
      v_main_found := v_main.id is not null;
      v_sub_found := v_sub.id is not null;
      v_other_mode := false;
    else
      v_main_found := false;
      v_sub_found := false;
    end if;
  end if;

  -- Scan every piece of free text the caller sent, whatever the classification.
  v_scan := concat_ws(' ', v_activity, v_other_main, v_other_sub,
                      array_to_string(v_products, ' '),
                      case when v_main_found then v_main.name end,
                      case when v_sub_found then v_sub.name end);
  v_keyword := public.compliance_forbidden_keyword(v_scan);
  if v_reason is null and v_keyword is not null then
    v_reason := 'Declared activity mentions a restricted activity: ' || v_keyword;
  end if;

  -- A certified industry is locked for the life of the account.
  if v_locked and v_sub_found
     and v_existing.sub_industry_id is distinct from v_sub.id then
    return jsonb_build_object('decision', 'locked', 'code', 'industry_locked',
                              'message', 'Your certified industry is locked. Contact support to change it.');
  end if;

  v_industry_label :=
    case
      when v_main_found and v_sub_found then v_main.name || ' > ' || v_sub.name
      when v_other_mode then
        coalesce(nullif(v_other_main, ''), case when v_main_found then v_main.name end, 'Other')
        || ' > ' ||
        coalesce(nullif(v_other_sub, ''), case when v_sub_found then v_sub.name end, 'Other')
      else 'Custom review'
    end;

  -- 4.5 Whitelisted or Super Admin never gets blocked ---------------------------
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

  -- 4.6 Disposable inboxes and fingerprint lookup -------------------------------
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

  -- 4.9 Everything unclear goes to a human, never to an automatic approval ------
  if not (v_main_found and v_sub_found) then
    insert into public.companies (
      owner_id, name, activity, main_industry_id, sub_industry_id, main_industry, sub_industry,
      industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
    ) values (
      v_uid, v_name, v_activity, null, null, coalesce(nullif(v_other_main, ''), 'Other'),
      coalesce(nullif(v_other_sub, ''), 'Other'), v_industry_label, v_products,
      v_website, v_phone, v_tax, v_email, 'manual_review', 'manual_review'
    )
    on conflict (owner_id) do update set
      name = excluded.name, activity = excluded.activity,
      main_industry = excluded.main_industry, sub_industry = excluded.sub_industry,
      main_industry_id = null, sub_industry_id = null,
      industry_label = excluded.industry_label, products = excluded.products,
      website = excluded.website, phone = excluded.phone, tax_id = excluded.tax_id,
      contact_email = excluded.contact_email, status = 'manual_review',
      rejection_code = 'manual_review', updated_at = now()
    returning id into v_company_id;

    insert into public.manual_review_queue (company_id, reason, snapshot)
    values (v_company_id, 'Activity needs review: ' || v_activity, p_payload)
    returning id into v_review_id;

    return jsonb_build_object('decision', 'manual_review', 'code', 'manual_review',
                              'message', 'Your application is under review. We will email you shortly.',
                              'company_id', v_company_id, 'review_id', v_review_id,
                              'industry_label', v_industry_label, 'status', 'manual_review');
  end if;

  -- 4.10 Accepted ---------------------------------------------------------------
  insert into public.companies (
    owner_id, name, activity, main_industry_id, sub_industry_id, main_industry, sub_industry,
    industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
  ) values (
    v_uid, v_name, v_activity, v_main.id, v_sub.id, v_main.name, v_sub.name, v_industry_label,
    v_products, v_website, v_phone, v_tax, v_email, 'pending_verification', null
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

-- 5. The publishing gate also scans the stored declaration ----------------------

create or replace function public.assert_company_can_publish(p_company_id uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company public.companies%rowtype;
  v_keyword text;
begin
  select * into v_company from public.companies c where c.id = p_company_id;
  if not found then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;
  if not (v_company.owner_id = auth.uid() or public.is_super_admin()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  if v_company.status <> 'approved' then
    return jsonb_build_object('allowed', false, 'code', 'not_approved',
                              'message', 'This company is not verified yet.');
  end if;

  if v_company.probation_ends_at is not null
     and now() < v_company.probation_ends_at
     and v_company.strike_count > 0 then
    return jsonb_build_object('allowed', false, 'code', 'probation',
                              'message', 'Your account is inside the 30-day probation window.');
  end if;

  v_keyword := public.compliance_forbidden_keyword(
    concat_ws(' ', p_text, v_company.activity, v_company.products::text)
  );
  if v_keyword is not null then
    update public.companies
       set status = 'reverification', updated_at = now()
     where id = p_company_id;

    insert into public.manual_review_queue (company_id, reason, snapshot)
    select p_company_id, 'Listing mentions a restricted activity: ' || v_keyword,
           jsonb_build_object('text', left(coalesce(p_text, ''), 2000))
    where not exists (
      select 1 from public.manual_review_queue q
      where q.company_id = p_company_id and q.status = 'open'
    );

    return jsonb_build_object('allowed', false, 'code', 'restricted_activity',
                              'message', 'This listing needs re-verification.');
  end if;

  return jsonb_build_object('allowed', true, 'code', 'ok');
end;
$$;
