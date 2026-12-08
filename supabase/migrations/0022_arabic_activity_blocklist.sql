-- 0022: the activity blocklist understands Arabic.
--
-- 0010 matched whole English words only, so an Arabic field of work was never
-- refused. This adds Arabic terms and a second matching pass that normalizes
-- the sentence first: diacritics and tatweel removed, alef and yaa forms
-- unified, ta marbuta as haa, and the definite article dropped from each word.
-- English matching in compliance_forbidden_keyword is unchanged.
-- Safe to re-run.

create or replace function public.compliance_ar_normalize(p_text text)
returns text
language plpgsql
immutable
as $$
declare
  v text := lower(btrim(coalesce(p_text, '')));
begin
  if v = '' then
    return '';
  end if;
  -- harakat, tanween, shadda, sukun, superscript alef and tatweel
  v := regexp_replace(v, '[\u064B-\u0652\u0670\u0640]', '', 'g');
  v := translate(v, 'أإآٱ', 'اااا');
  v := translate(v, 'ىة', 'يه');
  v := regexp_replace(v, '\s+', ' ', 'g');
  -- definite article at the start of any word: "الخمور" -> "خمور"
  v := regexp_replace(v, '(^| )ال', '\1', 'g');
  return btrim(v);
end;
$$;

revoke all on function public.compliance_ar_normalize(text) from public;

-- 0010 allowed plain ASCII only (the term is spliced into a regex pattern), so
-- Arabic letters must be admitted here. They carry no regex metacharacters.
alter table public.activity_blocklist
  drop constraint if exists activity_blocklist_term_plain;
alter table public.activity_blocklist
  add constraint activity_blocklist_term_plain
  check (
    term = lower(btrim(term)) and term <> ''
    and (term ~ '^[a-z0-9 -]+$' or term ~ '^[\u0600-\u06FF ]+$')
  );

-- Terms are matched against the normalized sentence, so every variant written
-- here is stored once in its plain form.
insert into public.activity_blocklist (term, category) values
  -- Pork
  ('خنزير', 'pork'), ('خنازير', 'pork'), ('لحم الخنزير', 'pork'),
  ('دهن الخنزير', 'pork'), ('جيلاتين الحيوانات', 'pork'),
  -- Alcohol
  ('خمر', 'alcohol'), ('خمور', 'alcohol'), ('كحول', 'alcohol'),
  ('مسكرات', 'alcohol'), ('نبيذ', 'alcohol'), ('بيرة', 'alcohol'),
  ('ويسكي', 'alcohol'), ('فودكا', 'alcohol'), ('شمبانيا', 'alcohol'),
  ('مصنع خمور', 'alcohol'), ('بار', 'alcohol'),
  -- Gambling
  ('قمار', 'gambling'), ('مقامرة', 'gambling'), ('مراهنات', 'gambling'),
  ('مراهنة', 'gambling'), ('كازينو', 'gambling'), ('يانصيب', 'gambling'),
  ('بوكر', 'gambling'), ('ماكينات القمار', 'gambling'),
  -- Tobacco
  ('تبغ', 'tobacco'), ('سجائر', 'tobacco'), ('سيجارة', 'tobacco'),
  ('دخان', 'tobacco'), ('تدخين', 'tobacco'), ('شيشة', 'tobacco'),
  ('ارجيلة', 'tobacco'), ('فيب', 'tobacco'), ('سيجارة الكترونية', 'tobacco'),
  -- Drugs
  ('مخدرات', 'drugs'), ('مخدر', 'drugs'), ('حشيش', 'drugs'),
  ('ماريجوانا', 'drugs'), ('كوكايين', 'drugs'), ('هيروين', 'drugs'),
  ('كبتاجون', 'drugs'), ('ترامادول', 'drugs'), ('تجارة المخدرات', 'drugs'),
  -- Interest-based finance
  ('ربا', 'finance'), ('ربوي', 'finance'), ('فوائد ربوية', 'finance'),
  ('بنك تقليدي', 'finance'), ('بنك ربوي', 'finance'), ('قرض بفائدة', 'finance'),
  ('تامين تجاري', 'finance'),
  -- Adult content
  ('اباحية', 'adult'), ('اباحي', 'adult'), ('محتوى للبالغين', 'adult'),
  ('نوادي تعرية', 'adult'),
  -- Divination
  ('تنجيم', 'divination'), ('ابراج', 'divination'), ('عرافة', 'divination'),
  ('شعوذة', 'divination')
on conflict (term) do update set category = excluded.category;

-- One matcher for every caller: English whole words first (as in 0010), then
-- Arabic terms against the normalized sentence.
create or replace function public.compliance_forbidden_keyword(p_text text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_text text := lower(coalesce(p_text, ''));
  v_norm text;
  v_term text;
begin
  select b.term into v_term
  from public.activity_blocklist b
  where v_text ~ ('\m' || b.term || '\M')
  order by length(b.term) desc, b.term
  limit 1;

  if v_term is not null then
    return v_term;
  end if;

  v_norm := public.compliance_ar_normalize(p_text);
  if v_norm !~ '[\u0600-\u06FF]' then
    return null;
  end if;

  select b.term into v_term
  from public.activity_blocklist b
  where b.term ~ '[\u0600-\u06FF]'
    and position(
          ' ' || public.compliance_ar_normalize(b.term) || ' '
          in ' ' || v_norm || ' '
        ) > 0
  order by length(b.term) desc, b.term
  limit 1;

  return v_term;
end;
$$;

revoke all on function public.compliance_forbidden_keyword(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.compliance_forbidden_keyword(text) to authenticated';
  end if;
end $$;

-- ===== Refusal memory keyed by the normalized text =========================
-- 0021 hashed the sentence as typed, so "المخدرات" and "مخدرات" were different
-- keys. Both functions are redefined here to normalize first; behaviour is
-- otherwise identical to 0021.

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
  v_activity text := public.compliance_ar_normalize(p_activity);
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
          and f.value_hash = public.compliance_hash(public.compliance_ar_normalize(p_activity)))
        or (f.kind = 'ip' and p_ip is not null
          and f.value_hash = public.compliance_hash(p_ip))
      )
  );
$$;

revoke all on function public.compliance_refusal_hit(text, text) from public;
