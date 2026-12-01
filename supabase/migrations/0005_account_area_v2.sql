-- Account area v2: profile preferences, notification types, file details,
-- per-day credit usage, invoices, account deletion. Run once in the Supabase
-- SQL editor. Safe to re-run.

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

-- Credit usage per day, used by the 30-day chart on the Billing page.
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

-- Invoice history for the Billing page.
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

-- Real account deletion: removes the auth user (cascades to profiles,
-- notifications, user_files, credit_usage and invoices).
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
