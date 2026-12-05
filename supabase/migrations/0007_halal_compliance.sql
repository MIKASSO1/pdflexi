-- Company registration and halal compliance verification.
-- Run once in the Supabase SQL editor (or `supabase db push`). Safe to re-run.
--
-- Every rule that must not be bypassable lives here, not in React: the industry
-- classification, the rejection fingerprints, the owner whitelist, the Super Admin
-- bypass, TEST_MODE, the manual review queue, the warning/suspension/ban strikes
-- and the publishing gate. The client only renders the answer.

-- 1. Reference data ------------------------------------------------------------

create table if not exists public.industry_taxonomy (
  id serial primary key,
  level smallint not null check (level in (1, 2)),
  parent_id integer references public.industry_taxonomy (id) on delete cascade,
  slug text not null unique,
  name text not null,
  status text not null check (status in ('supported', 'forbidden')),
  keywords text[] not null default '{}',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists industry_taxonomy_parent_idx
  on public.industry_taxonomy (parent_id, sort_order);

-- Free mail providers are shared by millions, so they are never fingerprinted as
-- a company domain; only the email address itself can be blocked.
create table if not exists public.free_email_domains (
  domain text primary key
);

insert into public.free_email_domains (domain) values
  ('gmail.com'), ('googlemail.com'), ('outlook.com'), ('hotmail.com'), ('live.com'),
  ('msn.com'), ('yahoo.com'), ('ymail.com'), ('icloud.com'), ('me.com'),
  ('proton.me'), ('protonmail.com'), ('pm.me'), ('aol.com'), ('gmx.com'),
  ('gmx.de'), ('mail.ru'), ('yandex.com'), ('yandex.ru'), ('zoho.com'),
  ('hey.com'), ('duck.com'), ('fastmail.com'), ('tutanota.com')
on conflict (domain) do nothing;

-- Throwaway inboxes can never carry a business verification.
create table if not exists public.disposable_email_domains (
  domain text primary key
);

insert into public.disposable_email_domains (domain) values
  ('mailinator.com'), ('guerrillamail.com'), ('guerrillamail.net'), ('10minutemail.com'),
  ('tempmail.com'), ('temp-mail.org'), ('yopmail.com'), ('trashmail.com'),
  ('sharklasers.com'), ('throwawaymail.com'), ('getnada.com'), ('dispostable.com'),
  ('fakeinbox.com'), ('maildrop.cc'), ('mintemail.com'), ('mohmal.com'),
  ('emailondeck.com'), ('spam4.me'), ('mailnesia.com'), ('inboxkitten.com')
on conflict (domain) do nothing;

-- Level 1: main industries. The owner's rule is that only these are offered, and
-- a main industry alone is never enough.
insert into public.industry_taxonomy (level, slug, name, status, keywords, sort_order) values
  (1, 'trade',               'Trade',                       'supported', '{}', 10),
  (1, 'manufacturing',       'Manufacturing',               'supported', '{}', 20),
  (1, 'technology-it',       'Technology & IT',             'supported', '{}', 30),
  (1, 'healthcare',          'Healthcare',                  'supported', '{}', 40),
  (1, 'legal',               'Legal Services',              'supported', '{}', 50),
  (1, 'education',           'Education',                   'supported', '{}', 60),
  (1, 'government',          'Government & Public Sector',  'supported', '{}', 70),
  (1, 'construction',        'Construction',                'supported', '{}', 80),
  (1, 'agriculture',         'Agriculture (Halal)',         'supported', '{}', 90),
  (1, 'logistics',           'Logistics & Transport',       'supported', '{}', 100),
  (1, 'professional',        'Professional Services',       'supported', '{}', 110),
  (1, 'real-estate',         'Real Estate (non-interest)',  'supported', '{}', 120),
  (1, 'food-beverage',       'Food & Beverage (Halal only)','supported', '{}', 130),
  (1, 'other',               'Other',                       'supported', '{}', 999),
  (1, 'banking-finance',     'Banking & Finance',           'forbidden',
      array['bank', 'banking', 'finance', 'financial service', 'lending', 'loan', 'loans',
            'interest based', 'interest-based', 'riba', 'mortgage', 'usury', 'credit card',
            'investment bank', 'stock trading', 'forex'], 900),
  (1, 'insurance',           'Insurance',                   'forbidden',
      array['insurance', 'underwriting', 'reinsurance', 'takaful'], 901),
  (1, 'alcohol',             'Alcohol',                     'forbidden',
      array['alcohol', 'beer', 'wine', 'spirits', 'liquor', 'brewery', 'distillery',
            'winery', 'pub', 'nightclub'], 902),
  (1, 'pork',                'Pork & Non-Halal Meat',       'forbidden',
      array['pork', 'ham', 'bacon', 'lard', 'pig', 'swine', 'non halal meat',
            'non-halal meat'], 903),
  (1, 'tobacco',             'Tobacco & Vaping',            'forbidden',
      array['tobacco', 'cigarette', 'cigar', 'shisha', 'vape', 'vaping', 'snuff'], 904),
  (1, 'gambling',            'Gambling & Betting',          'forbidden',
      array['gambling', 'betting', 'casino', 'lottery', 'poker', 'wagering', 'bookmaker'], 905),
  (1, 'adult',               'Adult Content',               'forbidden',
      array['adult content', 'pornography', 'porn', 'erotic', 'escort', 'adult entertainment'], 906),
  (1, 'cannabis',            'Cannabis & Recreational Drugs', 'forbidden',
      array['cannabis', 'marijuana', 'narcotic', 'recreational drug', 'drug paraphernalia',
            'hallucinogen'], 907),
  (1, 'astrology',           'Astrology & Occult',          'forbidden',
      array['astrology', 'horoscope', 'tarot', 'fortune telling', 'occult', 'palm reading',
            'numerology', 'superstition'], 908),
  (1, 'music-entertainment', 'Music, Clubs & Entertainment', 'forbidden',
      array['music', 'concert', 'nightlife', 'entertainment', 'dance club', 'karaoke'], 909),
  (1, 'weapons',             'Weapons & Arms',              'forbidden',
      array['weapon', 'weapons', 'firearm', 'ammunition', 'arms dealing', 'explosive',
            'gun'], 910)
on conflict (slug) do update set
  level = excluded.level,
  name = excluded.name,
  status = excluded.status,
  keywords = excluded.keywords,
  sort_order = excluded.sort_order;

-- Level 2: the exact sub-industry, which is what is actually certified and locked.
insert into public.industry_taxonomy (level, parent_id, slug, name, status, keywords, sort_order)
select 2, p.id, c.slug, c.name, c.status, c.keywords, c.sort_order
from (values
  -- Trade
  ('trade', 'trade-clothing',        'Clothing & Textiles',        'supported', '{}', 10),
  ('trade', 'trade-electronics',     'Electronics',                'supported', '{}', 20),
  ('trade', 'trade-building',        'Building Materials',         'supported', '{}', 30),
  ('trade', 'trade-halal-food',      'Halal Food & Groceries',     'supported', '{}', 40),
  ('trade', 'trade-furniture',       'Furniture & Homeware',       'supported', '{}', 50),
  ('trade', 'trade-general',         'General Goods',              'supported', '{}', 60),
  ('trade', 'trade-alcohol',         'Alcohol & Beverages',        'forbidden',
      array['alcohol', 'beer', 'wine', 'spirits', 'liquor'], 900),
  ('trade', 'trade-pork',            'Pork & Non-Halal Meat',      'forbidden',
      array['pork', 'ham', 'bacon', 'non halal meat', 'non-halal meat'], 901),
  ('trade', 'trade-tobacco',         'Tobacco Products',           'forbidden',
      array['tobacco', 'cigarette', 'cigar', 'shisha'], 902),
  -- Manufacturing
  ('manufacturing', 'mfg-halal-food',   'Halal Food Processing',   'supported', '{}', 10),
  ('manufacturing', 'mfg-textiles',     'Textiles & Garments',     'supported', '{}', 20),
  ('manufacturing', 'mfg-furniture',    'Furniture',               'supported', '{}', 30),
  ('manufacturing', 'mfg-packaging',    'Packaging',               'supported', '{}', 40),
  ('manufacturing', 'mfg-machinery',    'Machinery & Equipment',   'supported', '{}', 50),
  ('manufacturing', 'mfg-chemicals',    'Chemicals (non-pharma)',  'supported', '{}', 60),
  ('manufacturing', 'mfg-alcohol',      'Alcoholic Beverages',     'forbidden',
      array['alcohol', 'beer', 'wine', 'spirits', 'brewery'], 900),
  -- Technology & IT
  ('technology-it', 'it-software',   'Software & Applications',     'supported', '{}', 10),
  ('technology-it', 'it-hardware',   'Hardware & Devices',          'supported', '{}', 20),
  ('technology-it', 'it-hosting',    'Hosting & Cloud',             'supported', '{}', 30),
  ('technology-it', 'it-data',       'Data & Analytics',            'supported', '{}', 40),
  ('technology-it', 'it-services',   'IT Services & Support',       'supported', '{}', 50),
  ('technology-it', 'it-fintech',    'Fintech (interest-based)',    'forbidden',
      array['lending', 'loan', 'interest based', 'riba', 'credit card'], 900),
  -- Healthcare
  ('healthcare', 'health-clinics',   'Clinics & Hospitals',        'supported', '{}', 10),
  ('healthcare', 'health-pharmacy',  'Pharmacy (halal medicines)', 'supported', '{}', 20),
  ('healthcare', 'health-devices',   'Medical Devices',            'supported', '{}', 30),
  ('healthcare', 'health-labs',      'Laboratories',               'supported', '{}', 40),
  -- Legal Services
  ('legal', 'legal-firm',      'Law Firm',                        'supported', '{}', 10),
  ('legal', 'legal-compliance','Compliance & Governance',         'supported', '{}', 20),
  ('legal', 'legal-notary',    'Notary & Document Services',      'supported', '{}', 30),
  -- Education
  ('education', 'edu-schools',  'Schools & Universities',         'supported', '{}', 10),
  ('education', 'edu-training', 'Training & Courses',             'supported', '{}', 20),
  ('education', 'edu-edtech',   'EdTech',                         'supported', '{}', 30),
  -- Government
  ('government', 'gov-ministry',   'Ministry & Agency',           'supported', '{}', 10),
  ('government', 'gov-municipal',  'Municipality Services',       'supported', '{}', 20),
  ('government', 'gov-public',     'Public Services',             'supported', '{}', 30),
  -- Construction
  ('construction', 'con-contracting', 'Contracting',              'supported', '{}', 10),
  ('construction', 'con-engineering', 'Engineering',              'supported', '{}', 20),
  ('construction', 'con-materials',   'Materials Supply',         'supported', '{}', 30),
  ('construction', 'con-interiors',   'Interiors & Fit-out',      'supported', '{}', 40),
  -- Agriculture
  ('agriculture', 'agri-crops',    'Crops & Farming',             'supported', '{}', 10),
  ('agriculture', 'agri-livestock','Livestock (halal)',           'supported', '{}', 20),
  ('agriculture', 'agri-dairy',    'Dairy',                       'supported', '{}', 30),
  ('agriculture', 'agri-horticulture', 'Horticulture',            'supported', '{}', 40),
  -- Logistics
  ('logistics', 'log-freight',    'Freight Forwarding',           'supported', '{}', 10),
  ('logistics', 'log-courier',    'Courier & Delivery',           'supported', '{}', 20),
  ('logistics', 'log-warehouse',  'Warehousing',                  'supported', '{}', 30),
  ('logistics', 'log-shipping',   'Shipping & Ports',              'supported', '{}', 40),
  -- Professional services
  ('professional', 'pro-consulting', 'Consulting',                'supported', '{}', 10),
  ('professional', 'pro-accounting', 'Accounting (non-interest)', 'supported', '{}', 20),
  ('professional', 'pro-hr',         'Human Resources',           'supported', '{}', 30),
  ('professional', 'pro-marketing',  'Marketing & Design',        'supported', '{}', 40),
  -- Real estate
  ('real-estate', 're-brokerage', 'Brokerage',                    'supported', '{}', 10),
  ('real-estate', 're-development','Development',                 'supported', '{}', 20),
  ('real-estate', 're-property',  'Property Management',          'supported', '{}', 30),
  ('real-estate', 're-mortgage',  'Mortgage & Financing',         'forbidden',
      array['mortgage', 'loan', 'interest based', 'riba', 'lending'], 900),
  -- Food & beverage
  ('food-beverage', 'fb-restaurant', 'Halal Restaurant',          'supported', '{}', 10),
  ('food-beverage', 'fb-catering',   'Halal Catering',            'supported', '{}', 20),
  ('food-beverage', 'fb-retail',     'Halal Food Retail',         'supported', '{}', 30),
  ('food-beverage', 'fb-bakery',     'Halal Bakery',              'supported', '{}', 40),
  ('food-beverage', 'fb-alcohol',    'Alcohol Service',           'forbidden',
      array['alcohol', 'bar', 'beer', 'wine', 'pub'], 900),
  ('food-beverage', 'fb-pork',       'Pork Service',              'forbidden',
      array['pork', 'ham', 'bacon'], 901)
) as c(parent_slug, slug, name, status, keywords, sort_order)
join public.industry_taxonomy p on p.slug = c.parent_slug and p.level = 1
on conflict (slug) do update set
  parent_id = excluded.parent_id,
  name = excluded.name,
  status = excluded.status,
  keywords = excluded.keywords,
  sort_order = excluded.sort_order;

-- 2. Settings and roles --------------------------------------------------------

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value) values ('test_mode', 'false'::jsonb)
on conflict (key) do nothing;

alter table public.profiles
  add column if not exists platform_role text not null default 'user';

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_platform_role_check'
  ) then
    alter table public.profiles
      add constraint profiles_platform_role_check
      check (platform_role in ('user', 'super_admin'));
  end if;
end $$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.platform_role = 'super_admin' from public.profiles p where p.id = auth.uid()),
    false
  );
$$;

-- A user must never be able to promote himself through the plain profile update
-- policy; the role only moves in the SQL editor or through a Super Admin session.
create or replace function public.guard_platform_role()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.platform_role is distinct from old.platform_role then
    -- Runs as the caller (no security definer), so current_user is the role that
    -- issued the statement: authenticated/anon on the API, postgres in the editor.
    if current_user not in ('postgres', 'supabase_admin', 'service_role')
       and not coalesce(
         (select r.rolsuper or r.rolbypassrls from pg_roles r where r.rolname = current_user),
         false
       )
       and not coalesce(
         (select pg_has_role(current_user, sr.rolname, 'member')
          from pg_roles sr where sr.rolname = 'service_role'),
         false
       )
       and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
       and not public.is_super_admin() then
      raise exception 'Only the Super Admin can change platform roles' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_platform_role on public.profiles;
create trigger profiles_guard_platform_role
  before update on public.profiles
  for each row execute function public.guard_platform_role();

-- 3. Companies, fingerprints, whitelist, review queue ---------------------------

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users (id) on delete cascade,
  name text not null,
  main_industry_id integer references public.industry_taxonomy (id),
  sub_industry_id integer references public.industry_taxonomy (id),
  main_industry text,
  sub_industry text,
  industry_label text,
  products text[] not null default '{}',
  website text,
  phone text,
  tax_id text,
  contact_email text,
  status text not null default 'pending_verification'
    check (status in ('pending_verification', 'approved', 'rejected', 'manual_review',
                      'reverification', 'suspended', 'banned')),
  rejection_code text,
  industry_locked boolean not null default false,
  locked_at timestamptz,
  probation_ends_at timestamptz,
  strike_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists companies_status_idx on public.companies (status);

create table if not exists public.blocked_fingerprints (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email', 'domain', 'phone', 'website', 'tax_id')),
  value_hash text not null,
  label text not null,
  reason text not null,
  source text not null default 'registration',
  status text not null default 'active' check (status in ('active', 'lifted')),
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_by uuid,
  unique (kind, value_hash)
);

create index if not exists blocked_fingerprints_status_idx
  on public.blocked_fingerprints (status, created_at desc);

create table if not exists public.owner_whitelist (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email', 'domain', 'phone')),
  value_normalized text not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (kind, value_normalized)
);

create table if not exists public.manual_review_queue (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  reason text not null,
  snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'approved', 'rejected', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);

create index if not exists manual_review_queue_open_idx
  on public.manual_review_queue (status, created_at desc);

create table if not exists public.verification_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('commercial_registration', 'tax_certificate',
                                     'website_proof', 'phone_proof')),
  storage_path text,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.verification_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('warning', 'suspension', 'ban', 'reverification', 'note')),
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);

-- 4. Normalisation helpers ------------------------------------------------------

create or replace function public.compliance_hash(p_value text)
returns text
language sql
immutable
as $$
  select case
    when nullif(btrim(coalesce(p_value, '')), '') is null then null
    else encode(sha256(convert_to(lower(btrim(p_value)), 'UTF8')), 'hex')
  end;
$$;

create or replace function public.compliance_domain(p_value text)
returns text
language sql
immutable
as $$
  with normalised as (
    select regexp_replace(lower(btrim(coalesce(p_value, ''))), '^[a-z][a-z0-9+.-]*://', '') as raw
  )
  select case
    when raw = '' then null
    else nullif(
      regexp_replace(
        regexp_replace(
          regexp_replace(split_part(raw, '/', 1), '^www\.', ''),
          ':[0-9]+$', ''),
        '\.$', ''),
      '')
  end
  from normalised;
$$;

create or replace function public.compliance_digits(p_value text)
returns text
language sql
immutable
as $$
  select nullif(regexp_replace(coalesce(p_value, ''), '[^0-9]', '', 'g'), '');
$$;

create or replace function public.compliance_mask(p_kind text, p_value text)
returns text
language sql
immutable
as $$
  select case
    when nullif(btrim(coalesce(p_value, '')), '') is null then null
    when p_kind = 'email' and position('@' in p_value) > 0 then
      left(split_part(p_value, '@', 1), 1) || '***@' || split_part(p_value, '@', 2)
    when p_kind = 'phone' then '***' || right(public.compliance_digits(p_value), 4)
    when p_kind in ('domain', 'website') then p_value
    else '***' || right(p_value, 3)
  end;
$$;

create or replace function public.compliance_test_mode()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (s.value)::text::boolean from public.app_settings s where s.key = 'test_mode'),
    false
  );
$$;

-- The first forbidden keyword in the text, or null. Keywords must be plain words;
-- word boundaries keep "bar" from matching "barbecue".
create or replace function public.compliance_forbidden_keyword(p_text text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select k.keyword
  from public.industry_taxonomy t
  cross join lateral unnest(t.keywords) as k(keyword)
  where t.status = 'forbidden'
    and k.keyword <> ''
    and lower(coalesce(p_text, '')) ~ ('\m' || k.keyword || '\M')
  limit 1;
$$;

create or replace function public.compliance_whitelisted(p_email text, p_domain text, p_phone text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.owner_whitelist w
    where (w.kind = 'email' and p_email is not null
           and w.value_normalized = lower(btrim(p_email)))
       or (w.kind = 'domain' and p_domain is not null
           and w.value_normalized = public.compliance_domain(p_domain))
       or (w.kind = 'phone' and p_phone is not null
           and w.value_normalized = public.compliance_digits(p_phone))
  );
$$;

-- 5. Writing fingerprints -------------------------------------------------------

create or replace function public.compliance_block_identity(
  p_kind text, p_value text, p_label text, p_reason text, p_source text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text := public.compliance_hash(p_value);
begin
  if v_hash is null then
    return;
  end if;
  insert into public.blocked_fingerprints (kind, value_hash, label, reason, source, status)
  values (p_kind, v_hash, coalesce(p_label, '***'), p_reason, coalesce(p_source, 'registration'), 'active')
  on conflict (kind, value_hash) do update set
    reason = excluded.reason,
    source = excluded.source,
    status = 'active',
    created_at = now(),
    lifted_at = null,
    lifted_by = null;
end;
$$;

create or replace function public.compliance_block_company_identities(
  p_email text, p_website text, p_phone text, p_tax text, p_reason text, p_source text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email_domain text := public.compliance_domain(split_part(coalesce(p_email, ''), '@', 2));
begin
  perform public.compliance_block_identity('email', p_email, public.compliance_mask('email', p_email), p_reason, p_source);

  if v_email_domain is not null
     and not exists (select 1 from public.free_email_domains d where d.domain = v_email_domain) then
    perform public.compliance_block_identity('domain', v_email_domain, v_email_domain, p_reason, p_source);
  end if;

  if nullif(btrim(coalesce(p_website, '')), '') is not null then
    perform public.compliance_block_identity('website', p_website, p_website, p_reason, p_source);
  end if;

  if public.compliance_digits(p_phone) is not null then
    perform public.compliance_block_identity('phone', p_phone, public.compliance_mask('phone', p_phone), p_reason, p_source);
  end if;

  if nullif(btrim(coalesce(p_tax, '')), '') is not null then
    perform public.compliance_block_identity('tax_id', p_tax, public.compliance_mask('tax_id', p_tax), p_reason, p_source);
  end if;
end;
$$;

-- 6. The decision function ------------------------------------------------------

create or replace function public.submit_company_registration(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_generic constant text := 'We cannot create an account with this information at this time.';
  v_uid uuid := auth.uid();
  v_name text;
  v_email text;
  v_email_domain text;
  v_website text;
  v_phone text;
  v_tax text;
  v_main_slug text;
  v_sub_slug text;
  v_other_main text;
  v_other_sub text;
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
  if v_uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  -- 6.1 Input normalisation -----------------------------------------------------
  v_name := btrim(coalesce(p_payload ->> 'company_name', ''));
  if length(v_name) < 2 then
    return jsonb_build_object('decision', 'invalid', 'field', 'company_name',
                              'message', 'Tell us the company name.');
  end if;

  select coalesce(array_agg(btrim(item) order by ord), '{}')
    into v_products
  from jsonb_array_elements_text(coalesce(p_payload -> 'products', '[]'::jsonb))
       with ordinality as t(item, ord)
  where btrim(item) <> '';

  if coalesce(array_length(v_products, 1), 0) = 0 then
    return jsonb_build_object('decision', 'invalid', 'field', 'products',
                              'message', 'Declare at least one product or service.');
  end if;
  if array_length(v_products, 1) > 3 then
    return jsonb_build_object('decision', 'invalid', 'field', 'products',
                              'message', 'Declare at most three products or services.');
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

  -- 6.2 Identify the caller -----------------------------------------------------
  v_super := public.is_super_admin();
  v_test := public.compliance_test_mode();
  v_whitelisted := public.compliance_whitelisted(v_email, v_email_domain, v_phone);

  select * into v_existing from public.companies c where c.owner_id = v_uid;
  v_has_company := found;
  v_locked := v_has_company and v_existing.industry_locked;

  -- 6.3 Classification ------------------------------------------------------------
  v_main_slug := lower(btrim(coalesce(p_payload ->> 'main_industry', '')));
  v_sub_slug := lower(btrim(coalesce(p_payload ->> 'sub_industry', '')));
  v_other_main := btrim(coalesce(p_payload ->> 'other_main_industry', ''));
  v_other_sub := btrim(coalesce(p_payload ->> 'other_sub_industry', ''));

  if v_main_slug <> '' and v_main_slug <> 'other' then
    select * into v_main from public.industry_taxonomy t where t.level = 1 and t.slug = v_main_slug;
    v_main_found := found;
  end if;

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

  -- A certified industry is locked for the life of the account.
  if v_locked
     and (v_existing.main_industry_id is distinct from v_main.id
          or v_existing.sub_industry_id is distinct from v_sub.id)
     and v_main_slug <> 'other' then
    return jsonb_build_object('decision', 'locked', 'code', 'industry_locked',
                              'message', 'Your certified industry is locked. Contact support to change it.');
  end if;

  v_industry_label :=
    case
      when v_other_mode then
        coalesce(nullif(v_other_main, ''), case when v_main_found then v_main.name end, 'Other')
        || ' > ' ||
        coalesce(nullif(v_other_sub, ''), case when v_sub_found then v_sub.name end, 'Other')
      else v_main.name || ' > ' || v_sub.name
    end;

  -- 6.4 Whitelisted or Super Admin never gets blocked -----------------------------
  if v_super or v_whitelisted then
    insert into public.companies (
      owner_id, name, main_industry_id, sub_industry_id, main_industry, sub_industry,
      industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
    ) values (
      v_uid, v_name, case when v_main_found then v_main.id end, case when v_sub_found then v_sub.id end,
      case when v_main_found then v_main.name else 'Other' end,
      case when v_sub_found then v_sub.name else 'Other' end,
      v_industry_label, v_products, v_website, v_phone, v_tax, v_email,
      case when v_has_company and v_existing.status in ('approved', 'suspended', 'banned')
           then v_existing.status else 'pending_verification' end,
      null
    )
    on conflict (owner_id) do update set
      name = excluded.name, main_industry_id = excluded.main_industry_id,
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

  -- 6.5 Disposable inboxes and fingerprint lookup --------------------------------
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

  -- 6.6 Forbidden industry or declared product -----------------------------------
  if v_main_found and not v_other_mode and v_main.status = 'forbidden' then
    v_reason := 'Main industry is restricted: ' || v_main.name;
  elsif v_sub_found and not v_other_mode and v_sub.status = 'forbidden' then
    v_reason := 'Sub-industry is restricted: ' || v_main.name || ' > ' || v_sub.name;
  end if;

  v_scan := concat_ws(' ', v_other_main, v_other_sub, array_to_string(v_products, ' '),
                      case when v_main_found then v_main.name end,
                      case when v_sub_found then v_sub.name end);
  v_keyword := public.compliance_forbidden_keyword(v_scan);

  if v_reason is null and v_keyword is not null then
    v_reason := 'Declared products mention a restricted activity: ' || v_keyword;
  end if;

  if v_reason is not null then
    -- A certified company that edits its declaration is sent back for
    -- re-verification instead of being fingerprinted and locked out.
    if v_has_company and v_existing.industry_locked then
      update public.companies
         set status = 'reverification', updated_at = now()
       where id = v_existing.id;

      insert into public.manual_review_queue (company_id, reason, snapshot)
      values (v_existing.id, v_reason, p_payload)
      returning id into v_review_id;

      return jsonb_build_object('decision', 'reverification', 'code', 'restricted_activity',
                                'message', 'Your declaration needs re-verification before it can go live.',
                                'company_id', v_existing.id, 'review_id', v_review_id);
    end if;

    insert into public.companies (
      owner_id, name, main_industry_id, sub_industry_id, main_industry, sub_industry,
      industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
    ) values (
      v_uid, v_name, case when v_main_found then v_main.id end, case when v_sub_found then v_sub.id end,
      case when v_main_found then v_main.name else 'Other' end,
      case when v_sub_found then v_sub.name else 'Other' end,
      v_industry_label, v_products, v_website, v_phone, v_tax, v_email,
      'rejected', 'restricted_industry'
    )
    on conflict (owner_id) do update set
      name = excluded.name, main_industry_id = excluded.main_industry_id,
      sub_industry_id = excluded.sub_industry_id, main_industry = excluded.main_industry,
      sub_industry = excluded.sub_industry, industry_label = excluded.industry_label,
      products = excluded.products, website = excluded.website, phone = excluded.phone,
      tax_id = excluded.tax_id, contact_email = excluded.contact_email,
      status = 'rejected', rejection_code = 'restricted_industry', updated_at = now()
    returning id into v_company_id;

    if not v_test then
      perform public.compliance_block_company_identities(
        v_email, v_website, v_phone, v_tax, v_reason, 'registration'
      );
    end if;

    return jsonb_build_object('decision', 'rejected', 'code', 'restricted_industry',
                              'message', v_generic, 'blocked', true);
  end if;

  -- 6.7 Everything custom goes to a human, never to an automatic approval --------
  if v_other_mode then
    insert into public.companies (
      owner_id, name, main_industry_id, sub_industry_id, main_industry, sub_industry,
      industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
    ) values (
      v_uid, v_name, null, null, coalesce(nullif(v_other_main, ''), 'Other'),
      coalesce(nullif(v_other_sub, ''), 'Other'), v_industry_label, v_products,
      v_website, v_phone, v_tax, v_email, 'manual_review', 'manual_review'
    )
    on conflict (owner_id) do update set
      name = excluded.name,
      main_industry = excluded.main_industry, sub_industry = excluded.sub_industry,
      main_industry_id = null, sub_industry_id = null,
      industry_label = excluded.industry_label, products = excluded.products,
      website = excluded.website, phone = excluded.phone, tax_id = excluded.tax_id,
      contact_email = excluded.contact_email, status = 'manual_review',
      rejection_code = 'manual_review', updated_at = now()
    returning id into v_company_id;

    insert into public.manual_review_queue (company_id, reason, snapshot)
    values (v_company_id, 'Custom classification: ' || v_industry_label, p_payload)
    returning id into v_review_id;

    return jsonb_build_object('decision', 'manual_review', 'code', 'manual_review',
                              'message', 'Your application is under review. We will email you shortly.',
                              'company_id', v_company_id, 'review_id', v_review_id,
                              'industry_label', v_industry_label, 'status', 'manual_review');
  end if;

  -- 6.8 Accepted ----------------------------------------------------------------
  insert into public.companies (
    owner_id, name, main_industry_id, sub_industry_id, main_industry, sub_industry,
    industry_label, products, website, phone, tax_id, contact_email, status, rejection_code
  ) values (
    v_uid, v_name, v_main.id, v_sub.id, v_main.name, v_sub.name, v_industry_label,
    v_products, v_website, v_phone, v_tax, v_email, 'pending_verification', null
  )
  on conflict (owner_id) do update set
    name = excluded.name, main_industry_id = excluded.main_industry_id,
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

-- 7. Publishing gate and strikes ------------------------------------------------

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

  v_keyword := public.compliance_forbidden_keyword(p_text);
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

-- Warning at 1, suspension at 2, permanent ban with fingerprints at 3.
create or replace function public.record_compliance_strike(p_company_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company public.companies%rowtype;
  v_count integer;
  v_kind text;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can record strikes' using errcode = '42501';
  end if;

  select * into v_company from public.companies c where c.id = p_company_id;
  if not found then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;

  v_count := v_company.strike_count + 1;

  update public.companies
     set strike_count = v_count,
         status = case when v_count >= 3 then 'banned'
                       when v_count = 2 then 'suspended'
                       else status end,
         updated_at = now()
   where id = p_company_id;

  v_kind := case when v_count >= 3 then 'ban' when v_count = 2 then 'suspension' else 'warning' end;

  insert into public.verification_events (company_id, kind, note, created_by)
  values (p_company_id, v_kind, p_reason, auth.uid());

  if v_count >= 3
     and not public.compliance_whitelisted(v_company.contact_email,
           public.compliance_domain(split_part(coalesce(v_company.contact_email, ''), '@', 2)),
           v_company.phone)
     and not exists (
       select 1 from public.profiles p
       where p.id = v_company.owner_id and p.platform_role = 'super_admin'
     ) then
    perform public.compliance_block_company_identities(
      v_company.contact_email, v_company.website, v_company.phone, v_company.tax_id,
      coalesce(p_reason, 'Third compliance strike'), 'strike'
    );
  end if;

  return jsonb_build_object('strike', v_count, 'kind', v_kind);
end;
$$;

-- 8. Admin API (Super Admin only) ----------------------------------------------

create or replace function public.am_i_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin();
$$;

create or replace function public.admin_list_blocked(p_search text default null)
returns table (
  id uuid, kind text, label text, reason text, source text, status text,
  created_at timestamptz, lifted_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_term text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can view blocked identities' using errcode = '42501';
  end if;

  return query
  select f.id, f.kind, f.label, f.reason, f.source, f.status, f.created_at, f.lifted_at
  from public.blocked_fingerprints f
  where v_term is null
     or f.label ilike '%' || v_term || '%'
     or f.reason ilike '%' || v_term || '%'
     or f.value_hash = public.compliance_hash(v_term)
     or f.value_hash = public.compliance_hash(public.compliance_domain(v_term))
     or f.value_hash = public.compliance_hash(public.compliance_digits(v_term))
  order by (f.status = 'active') desc, f.created_at desc
  limit 500;
end;
$$;

create or replace function public.admin_unblock_fingerprint(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.blocked_fingerprints%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can unblock identities' using errcode = '42501';
  end if;

  update public.blocked_fingerprints
     set status = 'lifted', lifted_at = now(), lifted_by = auth.uid()
   where id = p_id
  returning * into v_row;

  if not found then
    raise exception 'Blocked identity not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'label', v_row.label);
end;
$$;

create or replace function public.admin_list_whitelist()
returns table (id uuid, kind text, value_normalized text, note text, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can view the whitelist' using errcode = '42501';
  end if;
  return query
  select w.id, w.kind, w.value_normalized, w.note, w.created_at
  from public.owner_whitelist w
  order by w.kind, w.value_normalized;
end;
$$;

create or replace function public.admin_add_whitelist(p_kind text, p_value text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value text;
  v_row public.owner_whitelist%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can edit the whitelist' using errcode = '42501';
  end if;
  if p_kind not in ('email', 'domain', 'phone') then
    raise exception 'Unknown whitelist kind' using errcode = '22023';
  end if;

  v_value := case
    when p_kind = 'email' then lower(btrim(coalesce(p_value, '')))
    when p_kind = 'domain' then public.compliance_domain(p_value)
    else public.compliance_digits(p_value)
  end;

  if v_value is null or length(v_value) < 3 then
    raise exception 'Enter a valid value' using errcode = '22023';
  end if;

  insert into public.owner_whitelist (kind, value_normalized, note, created_by)
  values (p_kind, v_value, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (kind, value_normalized) do update set note = excluded.note
  returning * into v_row;

  return jsonb_build_object('id', v_row.id, 'kind', v_row.kind, 'value', v_row.value_normalized);
end;
$$;

create or replace function public.admin_remove_whitelist(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can edit the whitelist' using errcode = '42501';
  end if;
  delete from public.owner_whitelist where id = p_id;
end;
$$;

create or replace function public.admin_set_test_mode(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can change TEST_MODE' using errcode = '42501';
  end if;
  insert into public.app_settings (key, value, updated_at)
  values ('test_mode', to_jsonb(coalesce(p_enabled, false)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return public.compliance_test_mode();
end;
$$;

create or replace function public.admin_list_review_queue()
returns table (
  id uuid, company_id uuid, company_name text, reason text, status text, created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can view the review queue' using errcode = '42501';
  end if;
  return query
  select q.id, q.company_id, c.name, q.reason, q.status, q.created_at
  from public.manual_review_queue q
  left join public.companies c on c.id = q.company_id
  order by (q.status = 'open') desc, q.created_at desc
  limit 200;
end;
$$;

create or replace function public.admin_resolve_review(p_id uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_queue public.manual_review_queue%rowtype;
  v_status text;
begin
  if not public.is_super_admin() then
    raise exception 'Only the Super Admin can resolve reviews' using errcode = '42501';
  end if;

  select * into v_queue from public.manual_review_queue q where q.id = p_id;
  if not found then
    raise exception 'Review not found' using errcode = 'P0002';
  end if;

  if p_action not in ('approve', 'reject', 'dismiss') then
    raise exception 'Unknown review action' using errcode = '22023';
  end if;

  v_status := case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'dismissed' end;

  update public.manual_review_queue
     set status = v_status, resolved_at = now(), resolved_by = auth.uid()
   where id = p_id;

  if v_queue.company_id is not null then
    if p_action = 'approve' then
      update public.companies
         set status = 'approved',
             industry_locked = true,
             locked_at = now(),
             probation_ends_at = now() + interval '30 days',
             updated_at = now()
       where id = v_queue.company_id;
    elsif p_action = 'reject' then
      update public.companies
         set status = 'rejected', rejection_code = 'manual_review', updated_at = now()
       where id = v_queue.company_id;
    end if;
  end if;

  return jsonb_build_object('id', p_id, 'status', v_status);
end;
$$;

-- 9. Row level security and grants ---------------------------------------------

alter table public.industry_taxonomy enable row level security;
alter table public.free_email_domains enable row level security;
alter table public.app_settings enable row level security;
alter table public.companies enable row level security;
alter table public.blocked_fingerprints enable row level security;
alter table public.owner_whitelist enable row level security;
alter table public.manual_review_queue enable row level security;
alter table public.verification_documents enable row level security;
alter table public.verification_events enable row level security;

drop policy if exists "industry_taxonomy_read" on public.industry_taxonomy;
create policy "industry_taxonomy_read" on public.industry_taxonomy
  for select using (true);

drop policy if exists "companies_select_own" on public.companies;
create policy "companies_select_own" on public.companies
  for select using (owner_id = auth.uid() or public.is_super_admin());

drop policy if exists "verification_documents_select_own" on public.verification_documents;
create policy "verification_documents_select_own" on public.verification_documents
  for select using (
    public.is_super_admin()
    or exists (select 1 from public.companies c where c.id = company_id and c.owner_id = auth.uid())
  );

-- No policy above means no client access at all: fingerprints, the whitelist, the
-- queue and the settings are reachable only through the security-definer RPCs.

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant select on public.industry_taxonomy to anon;
    grant select on public.companies to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.industry_taxonomy to authenticated;
    grant select on public.companies to authenticated;
    grant select on public.verification_documents to authenticated;
  end if;
end $$;

revoke all on function public.submit_company_registration(jsonb) from public;
revoke all on function public.assert_company_can_publish(uuid, text) from public;
revoke all on function public.record_compliance_strike(uuid, text) from public;
revoke all on function public.admin_list_blocked(text) from public;
revoke all on function public.admin_unblock_fingerprint(uuid) from public;
revoke all on function public.admin_list_whitelist() from public;
revoke all on function public.admin_add_whitelist(text, text, text) from public;
revoke all on function public.admin_remove_whitelist(uuid) from public;
revoke all on function public.admin_set_test_mode(boolean) from public;
revoke all on function public.admin_list_review_queue() from public;
revoke all on function public.admin_resolve_review(uuid, text) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.submit_company_registration(jsonb) to authenticated;
    grant execute on function public.assert_company_can_publish(uuid, text) to authenticated;
    grant execute on function public.record_compliance_strike(uuid, text) to authenticated;
    grant execute on function public.am_i_super_admin() to authenticated;
    grant execute on function public.admin_list_blocked(text) to authenticated;
    grant execute on function public.admin_unblock_fingerprint(uuid) to authenticated;
    grant execute on function public.admin_list_whitelist() to authenticated;
    grant execute on function public.admin_add_whitelist(text, text, text) to authenticated;
    grant execute on function public.admin_remove_whitelist(uuid) to authenticated;
    grant execute on function public.admin_set_test_mode(boolean) to authenticated;
    grant execute on function public.admin_list_review_queue() to authenticated;
    grant execute on function public.admin_resolve_review(uuid, text) to authenticated;
  end if;
end $$;
