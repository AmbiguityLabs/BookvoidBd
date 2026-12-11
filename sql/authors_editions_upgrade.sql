-- e-bookBd Optional Schema Upgrade: Author Directory, Publication Dates & Book Editions
-- Idempotent SQL script (run in Supabase SQL Editor for native DB indexing & RPC support).
-- The frontend also supports automatic metadata hydration without requiring immediate migration.

-- 1. Extend public.books with publication chronology, author photo & edition linkage
alter table public.books
  add column if not exists published_year integer,
  add column if not exists published_date date,
  add column if not exists edition_number integer default 1,
  add column if not exists edition_label text,
  add column if not exists parent_book_id uuid references public.books(id) on delete set null,
  add column if not exists work_group_id text,
  add column if not exists author_avatar_url text;

create index if not exists idx_books_author_pub_year
  on public.books (lower(author), published_year desc nulls last, created_at desc);

create index if not exists idx_books_work_group
  on public.books (work_group_id)
  where work_group_id is not null;

create index if not exists idx_books_parent_book
  on public.books (parent_book_id)
  where parent_book_id is not null;

-- 2. Optional public.authors metadata table (for persistent author portraits & bios)
create table if not exists public.authors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text generated always as (lower(btrim(name))) stored,
  avatar_url text,
  bio text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (normalized_name)
);

create or replace function public.authors_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  new.updated_at := now();
  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;

drop trigger if exists authors_before_write_trg on public.authors;
create trigger authors_before_write_trg
  before insert or update on public.authors
  for each row execute function public.authors_before_write();

alter table public.authors enable row level security;

drop policy if exists "Authors are viewable by everyone" on public.authors;
drop policy if exists "Authenticated users can add or update author metadata" on public.authors;
drop policy if exists "Authenticated users can update author metadata" on public.authors;
drop policy if exists authors_select on public.authors;
drop policy if exists authors_insert on public.authors;
drop policy if exists authors_update on public.authors;
drop policy if exists authors_delete on public.authors;

create policy authors_select on public.authors
  for select using (true);

create policy authors_insert on public.authors
  for insert to authenticated
  with check (
    not (select public.is_banned())
    and (updated_by is null or updated_by = (select auth.uid()))
  );

create policy authors_update on public.authors
  for update to authenticated
  using (not (select public.is_banned()))
  with check (
    not (select public.is_banned())
    and (updated_by is null or updated_by = (select auth.uid()))
  );

create policy authors_delete on public.authors
  for delete to authenticated
  using ((select public.is_staff()));
