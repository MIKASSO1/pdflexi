-- Enterprise workspace: role on the profile, team members and developer API keys.
-- Run once in the Supabase SQL editor (or `supabase db push`). Safe to re-run.

-- The person who owns an Enterprise workspace is its admin. Everyone else the
-- workspace invites is a member; the menu and the pages read this flag.
alter table public.profiles
  add column if not exists workspace_role text;

update public.profiles set workspace_role = case when account_type = 'enterprise' then 'admin' else 'member' end
  where workspace_role is null;

alter table public.profiles alter column workspace_role set default 'member';
alter table public.profiles alter column workspace_role set not null;

alter table public.profiles drop constraint if exists profiles_workspace_role_check;
alter table public.profiles add constraint profiles_workspace_role_check
  check (workspace_role in ('admin', 'member'));

-- An account that becomes (or starts as) Enterprise owns its workspace.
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

-- Team members of an Enterprise workspace. Invites are rows owned by the admin.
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

-- Developer API keys. Only the SHA-256 hash and a readable prefix are stored;
-- the plaintext key is returned once by create_workspace_api_key().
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

-- Only an Enterprise workspace admin can invite, and the row is owned by them.
create or replace function public.invite_workspace_member(p_email text, p_role text default 'member')
returns public.workspace_members
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  email text := lower(trim(coalesce(p_email, '')));
  rec public.workspace_members;
begin
  if uid is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = uid and plan = 'enterprise' and workspace_role = 'admin'
  ) then
    raise exception 'Only an Enterprise workspace admin can invite members' using errcode = '42501';
  end if;
  if email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  if p_role not in ('admin', 'member') then
    raise exception 'Role must be admin or member' using errcode = '22023';
  end if;

  insert into public.workspace_members (owner_id, email, role)
  values (uid, email, p_role)
  on conflict (owner_id, email) do update
    set role = excluded.role, status = 'invited', invited_at = now()
  returning * into rec;

  return rec;
end;
$$;

revoke all on function public.invite_workspace_member(text, text) from public;
grant execute on function public.invite_workspace_member(text, text) to authenticated;

-- Creates a key server-side and returns the plaintext exactly once.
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

-- Revoking keeps the audit row and only closes the key.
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
