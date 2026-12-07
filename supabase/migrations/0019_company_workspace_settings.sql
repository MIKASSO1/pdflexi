-- Company and Workspace settings pages: the columns their forms save to, the
-- per-member workspace permission, and the public bucket that holds company
-- logos. Run once in the Supabase SQL editor. Safe to re-run.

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
    select 1 from pg_constraint where conname = 'profiles_default_export_check'
  ) then
    alter table public.profiles
      add constraint profiles_default_export_check check (default_export in ('pdf', 'word', 'excel'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_ocr_quality_check'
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
    select 1 from pg_constraint where conname = 'workspace_members_permission_check'
  ) then
    alter table public.workspace_members
      add constraint workspace_members_permission_check check (permission in ('edit', 'view', 'comment'));
  end if;
end $$;

-- Logos are public to read (the URL is rendered in the app) and writable only
-- by the signed-in user inside their own folder.
insert into storage.buckets (id, name, public)
values ('company-logos', 'company-logos', true)
on conflict (id) do nothing;

drop policy if exists "company_logos_public_read" on storage.objects;
create policy "company_logos_public_read" on storage.objects
  for select using (bucket_id = 'company-logos');

drop policy if exists "company_logos_owner_insert" on storage.objects;
create policy "company_logos_owner_insert" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "company_logos_owner_update" on storage.objects;
create policy "company_logos_owner_update" on storage.objects
  for update to authenticated using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "company_logos_owner_delete" on storage.objects;
create policy "company_logos_owner_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
