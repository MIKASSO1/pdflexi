-- Account area: plan, credits, company billing, notifications and the signed-in user's files.
-- Run once in the Supabase SQL editor (or `supabase db push`). Safe to re-run.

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
