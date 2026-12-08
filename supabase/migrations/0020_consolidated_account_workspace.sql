-- Consolidated account + workspace settings schema (0004 + 0005 + 0006 + 0019).
--
-- One paste for the Supabase SQL editor. It creates the account-area tables
-- (notifications, user_files, credit_usage, invoices), the team and API-key
-- tables (workspace_members, developer_api_keys), every profiles column the
-- Company Settings and Workspace Settings pages save to, plus the public
-- company-logos bucket. Safe to re-run: every statement is conditional.
--
-- The profiles-based model is kept exactly as it is: workspaces live on
-- profiles, workspace_members is owned by the admin profile, account_type and
-- plan are untouched.

-- Preflight: everything below alters public.profiles, created by 0001.
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles is missing - run 0001_profiles.sql first';
  end if;
end $$;

-- ===== 0004: account area =================================================

alter table public.profiles
  add column if not exists plan text not null default 'free'
    check (plan in ('free', 'core', 'professional', 'enterprise')),
  add column if not exists credits_total integer not null default 0,
  add column if not exists credits_used integer not null default 0,
  add column if not exists credits_reset_at timestamptz,
  add column if not exists company_name text,
  add column if not exists billing_email text;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select using (auth.uid() = user_id);

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, update on public.notifications to authenticated;

create table if not exists public.user_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists user_files_user_created_idx
  on public.user_files (user_id, created_at desc);

alter table public.user_files enable row level security;

drop policy if exists "user_files_select_own" on public.user_files;
create policy "user_files_select_own" on public.user_files
  for select using (auth.uid() = user_id);

drop policy if exists "user_files_insert_own" on public.user_files;
create policy "user_files_insert_own" on public.user_files
  for insert with check (auth.uid() = user_id);

grant select, insert on public.user_files to authenticated;

-- ===== 0005: account area v2 ==============================================

alter table public.profiles
  add column if not exists locale text not null default 'en',
  add column if not exists timezone text not null default 'UTC',
  add column if not exists notify_email boolean not null default true,
  add column if not exists notify_inapp boolean not null default true;

alter table public.notifications
  add column if not exists type text not null default 'system'
    check (type in ('files', 'billing', 'system'));

alter table public.user_files
  add column if not exists kind text not null default 'pdf',
  add column if not exists status text not null default 'processed',
  add column if not exists storage_path text;

create table if not exists public.credit_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  credits_used numeric not null default 0,
  primary key (user_id, day)
);

alter table public.credit_usage enable row level security;

drop policy if exists "credit_usage_select_own" on public.credit_usage;
create policy "credit_usage_select_own" on public.credit_usage
  for select using (auth.uid() = user_id);

grant select on public.credit_usage to authenticated;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  number text not null,
  amount_cents integer not null default 0,
  currency text not null default 'USD',
  status text not null default 'paid' check (status in ('paid', 'open', 'void')),
  issued_at timestamptz not null default now()
);

create index if not exists invoices_user_issued_idx
  on public.invoices (user_id, issued_at desc);

alter table public.invoices enable row level security;

drop policy if exists "invoices_select_own" on public.invoices;
create policy "invoices_select_own" on public.invoices
  for select using (auth.uid() = user_id);

grant select on public.invoices to authenticated;

create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- ===== 0006: workspace, team members and API keys =========================

alter table public.profiles
  add column if not exists workspace_role text;

update public.profiles set workspace_role = case when account_type = 'enterprise' then 'admin' else 'member' end
  where workspace_role is null;

alter table public.profiles alter column workspace_role set default 'member';
alter table public.profiles alter column workspace_role set not null;

alter table public.profiles drop constraint if exists profiles_workspace_role_check;
alter table public.profiles add constraint profiles_workspace_role_check
  check (workspace_role in ('admin', 'member'));

create or replace function public.set_enterprise_workspace_admin()
returns trigger
language plpgsql
as $$
begin
  if new.account_type = 'enterprise' then
    new.workspace_role := 'admin';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_enterprise_admin on public.profiles;
create trigger profiles_enterprise_admin
  before insert or update of account_type on public.profiles
  for each row execute function public.set_enterprise_workspace_admin();

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'invited' check (status in ('invited', 'active', 'removed')),
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  unique (owner_id, email)
);

-- In case an older run created the table without every column.
alter table public.workspace_members
  add column if not exists full_name text,
  add column if not exists role text not null default 'member',
  add column if not exists status text not null default 'invited',
  add column if not exists invited_at timestamptz not null default now(),
  add column if not exists joined_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'workspace_members_role_check'
                   and conrelid = 'public.workspace_members'::regclass) then
    alter table public.workspace_members
      add constraint workspace_members_role_check check (role in ('admin', 'member'));
  end if;
  if not exists (select 1 from pg_constraint
                 where conname = 'workspace_members_status_check'
                   and conrelid = 'public.workspace_members'::regclass) then
    alter table public.workspace_members
      add constraint workspace_members_status_check check (status in ('invited', 'active', 'removed'));
  end if;
end $$;

create index if not exists workspace_members_owner_invited_idx
  on public.workspace_members (owner_id, invited_at desc);

alter table public.workspace_members enable row level security;

drop policy if exists "workspace_members_select_own" on public.workspace_members;
create policy "workspace_members_select_own" on public.workspace_members
  for select using (
    auth.uid() = owner_id
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists "workspace_members_admin_write" on public.workspace_members;
create policy "workspace_members_admin_write" on public.workspace_members
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

grant select, insert, update, delete on public.workspace_members to authenticated;

create table if not exists public.developer_api_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default 'Workspace key',
  key_prefix text not null unique,
  key_hash text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists developer_api_keys_owner_created_idx
  on public.developer_api_keys (owner_id, created_at desc);

alter table public.developer_api_keys enable row level security;

drop policy if exists "developer_api_keys_select_own" on public.developer_api_keys;
create policy "developer_api_keys_select_own" on public.developer_api_keys
  for select using (auth.uid() = owner_id);

drop policy if exists "developer_api_keys_update_own" on public.developer_api_keys;
create policy "developer_api_keys_update_own" on public.developer_api_keys
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "developer_api_keys_delete_own" on public.developer_api_keys;
create policy "developer_api_keys_delete_own" on public.developer_api_keys
  for delete using (auth.uid() = owner_id);

grant select, update, delete on public.developer_api_keys to authenticated;

create or replace function public.invite_workspace_member(p_email text, p_role text default 'member')
returns public.workspace_members
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Prefixed so they cannot shadow the table columns inside ON CONFLICT.
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  rec public.workspace_members;
begin
  if v_uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_uid and plan = 'enterprise' and workspace_role = 'admin'
  ) then
    raise exception 'Only an Enterprise workspace admin can invite members' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'Role must be admin or member' using errcode = '22023';
  end if;

  insert into public.workspace_members (owner_id, email, role)
  values (v_uid, v_email, p_role)
  on conflict (owner_id, email) do update
    set role = excluded.role, status = 'invited', invited_at = now()
  returning * into rec;

  return rec;
end;
$$;

revoke all on function public.invite_workspace_member(text, text) from public;
grant execute on function public.invite_workspace_member(text, text) to authenticated;

create or replace function public.create_workspace_api_key(p_name text default 'Workspace key')
returns table (api_key text, key_prefix text, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  raw_key text;
  prefix text;
  inserted public.developer_api_keys;
begin
  if uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = uid and plan = 'enterprise' and workspace_role = 'admin'
  ) then
    raise exception 'Only an Enterprise workspace admin can create API keys' using errcode = '42501';
  end if;

  raw_key := 'pdfx_live_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  prefix := left(raw_key, 18);

  insert into public.developer_api_keys (owner_id, name, key_prefix, key_hash)
  values (uid, coalesce(nullif(trim(p_name), ''), 'Workspace key'), prefix,
          encode(sha256(convert_to(raw_key, 'UTF8')), 'hex'))
  returning * into inserted;

  return query select raw_key, inserted.key_prefix, inserted.created_at;
end;
$$;

revoke all on function public.create_workspace_api_key(text) from public;
grant execute on function public.create_workspace_api_key(text) to authenticated;

create or replace function public.revoke_workspace_api_key(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  update public.developer_api_keys
    set revoked_at = now()
    where id = p_id and owner_id = uid and revoked_at is null;
  if not found then
    raise exception 'API key not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.revoke_workspace_api_key(uuid) from public;
grant execute on function public.revoke_workspace_api_key(uuid) to authenticated;

-- ===== 0019: company and workspace settings ===============================

alter table public.profiles
  add column if not exists company_website text,
  add column if not exists company_country text,
  add column if not exists company_logo_url text,
  add column if not exists workspace_description text,
  add column if not exists workspace_icon text,
  add column if not exists workspace_color text,
  add column if not exists default_export text not null default 'pdf',
  add column if not exists ocr_quality text not null default 'standard';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_default_export_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_default_export_check check (default_export in ('pdf', 'word', 'excel'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_ocr_quality_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_ocr_quality_check check (ocr_quality in ('standard', 'high'));
  end if;
end $$;

alter table public.workspace_members
  add column if not exists permission text not null default 'view';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workspace_members_permission_check'
      and conrelid = 'public.workspace_members'::regclass
  ) then
    alter table public.workspace_members
      add constraint workspace_members_permission_check check (permission in ('edit', 'view', 'comment'));
  end if;
end $$;

-- The logo bucket lives in Supabase Storage; skip it only if Storage is absent.
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects not found - skipping the company-logos bucket';
    return;
  end if;

  insert into storage.buckets (id, name, public)
  values ('company-logos', 'company-logos', true)
  on conflict (id) do nothing;

  execute 'drop policy if exists "company_logos_public_read" on storage.objects';
  execute 'create policy "company_logos_public_read" on storage.objects
    for select using (bucket_id = ''company-logos'')';

  execute 'drop policy if exists "company_logos_owner_insert" on storage.objects';
  execute 'create policy "company_logos_owner_insert" on storage.objects
    for insert to authenticated with check (
      bucket_id = ''company-logos''
      and (storage.foldername(name))[1] = auth.uid()::text
    )';

  execute 'drop policy if exists "company_logos_owner_update" on storage.objects';
  execute 'create policy "company_logos_owner_update" on storage.objects
    for update to authenticated using (
      bucket_id = ''company-logos''
      and (storage.foldername(name))[1] = auth.uid()::text
    )';

  execute 'drop policy if exists "company_logos_owner_delete" on storage.objects';
  execute 'create policy "company_logos_owner_delete" on storage.objects
    for delete to authenticated using (
      bucket_id = ''company-logos''
      and (storage.foldername(name))[1] = auth.uid()::text
    )';
end $$;

-- Verification in the SQL editor after the run: every row below should report t.
--   select to_regclass('public.workspace_members') is not null as workspace_members,
--          to_regclass('public.developer_api_keys') is not null as developer_api_keys,
--          to_regclass('public.notifications') is not null as notifications,
--          to_regclass('public.user_files') is not null as user_files,
--          to_regclass('public.credit_usage') is not null as credit_usage,
--          to_regclass('public.invoices') is not null as invoices;
--   select count(*) as settings_columns from information_schema.columns
--     where table_schema = 'public' and table_name = 'profiles'
--       and column_name in ('company_name','company_website','company_country',
--         'company_logo_url','workspace_name','workspace_description',
--         'workspace_icon','workspace_color','default_export','ocr_quality');

-- ===== Table Editor checklist after running this file ==================
-- 1. public.workspace_members exists, with columns: id, owner_id, email,
--    full_name, role, status, invited_at, joined_at, permission.
-- 2. public.developer_api_keys exists: id, owner_id, name, key_prefix,
--    key_hash, created_at, last_used_at, revoked_at.
-- 3. public.notifications, public.user_files, public.credit_usage and
--    public.invoices exist.
-- 4. public.profiles has: plan, credits_total, credits_used, credits_reset_at,
--    company_name, billing_email, locale, timezone, notify_email, notify_inapp,
--    workspace_role, company_website, company_country, company_logo_url,
--    workspace_description, workspace_icon, workspace_color, default_export,
--    ocr_quality.
-- 5. Storage > Buckets shows company-logos with Public = on.
-- 6. Authentication > Policies shows the same tables with RLS enabled
--    (the lock icon on each table in Table Editor).
