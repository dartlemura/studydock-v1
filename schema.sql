-- StudyDock V1 database + private file storage setup.
-- Run this entire script in Supabase Dashboard > SQL Editor.

create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  folder_id uuid references public.folders(id) on delete set null,
  type text not null check (type in ('note', 'file')),
  title text not null check (char_length(title) between 1 and 160),
  content text,
  storage_path text,
  original_name text,
  mime_type text,
  file_size bigint,
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint file_item_has_path check (type <> 'file' or storage_path is not null)
);

create index if not exists folders_user_id_idx on public.folders(user_id);
create index if not exists items_user_id_created_at_idx on public.items(user_id, created_at desc);
create index if not exists items_user_id_folder_id_idx on public.items(user_id, folder_id);

alter table public.folders enable row level security;
alter table public.items enable row level security;

drop policy if exists "Users manage their own folders" on public.folders;
create policy "Users manage their own folders"
on public.folders for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage their own items" on public.items;
create policy "Users manage their own items"
on public.items for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- Create a PRIVATE bucket with a 50 MB per-file limit.
insert into storage.buckets (id, name, public, file_size_limit)
values ('study-files', 'study-files', false, 52428800)
on conflict (id) do update
set public = false, file_size_limit = 52428800;

-- Every user's objects live under a first-level folder named with their auth user ID.
drop policy if exists "Users read their own study files" on storage.objects;
create policy "Users read their own study files"
on storage.objects for select to authenticated
using (
  bucket_id = 'study-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users upload their own study files" on storage.objects;
create policy "Users upload their own study files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'study-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users delete their own study files" on storage.objects;
create policy "Users delete their own study files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'study-files'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

-- Enable live database updates for folders and items (safe to re-run).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'folders'
  ) then
    alter publication supabase_realtime add table public.folders;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'items'
  ) then
    alter publication supabase_realtime add table public.items;
  end if;
end $$;
