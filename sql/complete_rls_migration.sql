-- ============================================================================
-- OpenShelf — Complete Unified Backend Schema, Safety & RLS Migration (One-Run)
-- Idempotent: Safe to run multiple times on fresh OR existing databases.
--
-- Includes:
--   1. Core extensions & search_path-hardened helper functions
--   2. Profiles (+ banner_url), public_profiles view & get_public_profile RPC
--   3. Categories tree (up to 4 levels), Tags & category_descendants/category_tree
--   4. Books (+ is_private, embed_allowed, archive/edition columns) & hardened guard/RLS
--   5. User activity (history, reading_progress, book_likes, bookmarks, book_reviews)
--   6. Authors (+ authors metadata table), author_follows & creator_follows
--   7. Book requests (+ cover_url), request_votes & fulfillment/rejection RPCs
--   8. Collections / Somogro (+ profile_pinned, profile_order, saves, RPCs & triggers)
--   9. Reports, Announcements, Jobs, Site Settings & Audit Log
--  10. Cloudflare Worker PDFGate v5.1.0 tables & RPCs:
--      hf_accounts, hf_usage_add, file_tickets, embed_events, book_hot, book_hit
--  11. Storage buckets (covers, avatars — WebP/JPEG/PNG/AVIF) & storage RLS
--  12. Full Row-Level Security (RLS) & least-privilege GRANT/REVOKE audit
--
-- Target: Supabase PostgreSQL 15+
-- ============================================================================

-- ── 0. Extensions & Core Helpers ─────────────────────────────────────────────
create extension if not exists pg_trgm with schema extensions;

-- Clean up legacy incompatible books table if upgrading from very old schema
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'books' and column_name = 'user_id')
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'books' and column_name = 'uploader_id') then
    drop table public.books cascade;
  end if;
end $$;

-- ── 1. Profiles, Site Settings & Audit Log ───────────────────────────────────
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name  text check (char_length(display_name) <= 60),
  avatar_url    text,
  banner_url    text,
  bio           text check (char_length(bio) <= 500),
  role          text not null default 'user' check (role in ('user','moderator','admin')),
  banned        boolean not null default false,
  banned_reason text,
  banned_at     timestamptz,
  banned_by     uuid references public.profiles(id) on delete set null,
  preferences   jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.profiles
  add column if not exists username      text,
  add column if not exists display_name  text,
  add column if not exists avatar_url    text,
  add column if not exists banner_url    text,
  add column if not exists bio           text,
  add column if not exists role          text not null default 'user',
  add column if not exists banned        boolean not null default false,
  add column if not exists banned_reason text,
  add column if not exists banned_at     timestamptz,
  add column if not exists banned_by     uuid,
  add column if not exists preferences   jsonb not null default '{}'::jsonb,
  add column if not exists created_at    timestamptz not null default now(),
  add column if not exists updated_at    timestamptz not null default now();

do $$ begin
  alter table public.profiles drop constraint if exists profiles_role_check;
  alter table public.profiles add constraint profiles_role_check check (role in ('user','moderator','admin')) not valid;
exception when others then null; end $$;

create unique index if not exists profiles_username_uq on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_role_idx on public.profiles (role) where role <> 'user';

-- Backfill banner_url from preferences->>'banner_url' if present
update public.profiles
set banner_url = coalesce(banner_url, preferences->>'banner_url')
where banner_url is null
  and preferences ? 'banner_url'
  and nullif(btrim(preferences->>'banner_url'), '') is not null;

create table if not exists public.site_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  is_public   boolean not null default false,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  target_type text,
  target_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists audit_created_idx on public.audit_log (created_at desc);
create index if not exists audit_actor_idx   on public.audit_log (actor_id, created_at desc);

-- Core security helpers (all search_path hardened)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' and not banned from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin','moderator') and not banned from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_banned() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select banned from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.setting_bool(k text, d boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::boolean from public.site_settings where key = k), d);
$$;

create or replace function public.audit(p_action text, p_type text, p_id text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_type, p_id, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- New user onboarding trigger (never trusts user metadata for role)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.setting_bool('registration_open', true) then
    raise exception 'এখন নতুন রেজিস্ট্রেশন বন্ধ আছে' using errcode = 'P0001';
  end if;
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'ব্যবহারকারী'
    ), 60),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for any existing auth.users rows
insert into public.profiles (id, display_name)
select u.id, left(coalesce(nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'ব্যবহারকারী'), 60)
from auth.users u
on conflict (id) do nothing;

create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is not null and not public.is_admin() then
    if new.id is distinct from old.id
       or new.role is distinct from old.role
       or new.banned is distinct from old.banned
       or new.banned_reason is distinct from old.banned_reason
       or new.banned_at is distinct from old.banned_at
       or new.banned_by is distinct from old.banned_by then
      raise exception 'এই তথ্য বদলানোর অনুমতি নেই' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_trg on public.profiles;
create trigger profiles_guard_trg before update on public.profiles
  for each row execute function public.profiles_guard();

create or replace function public.profiles_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    perform public.audit('user.role', 'user', new.id::text, jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  if new.banned is distinct from old.banned then
    perform public.audit(
      case when new.banned then 'user.ban' else 'user.unban' end,
      'user',
      new.id::text,
      jsonb_build_object('reason', new.banned_reason)
    );
  end if;
  return null;
end $$;

drop trigger if exists profiles_audit_trg on public.profiles;
create trigger profiles_audit_trg after update on public.profiles
  for each row execute function public.profiles_audit();

-- ── 2. Categories & Tags (Hierarchical Tree up to 4 Levels) ──────────────────
create table if not exists public.categories (
  id          bigint generated always as identity primary key,
  parent_id   bigint references public.categories(id) on delete restrict,
  name        text not null check (char_length(name) <= 80),
  slug        text unique,
  kind        text not null default 'general',
  description text,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

alter table public.categories
  add column if not exists parent_id   bigint references public.categories(id) on delete restrict,
  add column if not exists slug        text,
  add column if not exists kind        text not null default 'general',
  add column if not exists description text,
  add column if not exists sort_order  int not null default 0,
  add column if not exists is_active   boolean not null default true,
  add column if not exists created_at  timestamptz not null default now();

alter table public.categories drop constraint if exists categories_name_key;
alter table public.categories drop constraint if exists categories_kind_check;
alter table public.categories add constraint categories_kind_check
  check (kind in ('general','topic'));

create unique index if not exists categories_slug_uq on public.categories (slug) where slug is not null;
create unique index if not exists categories_parent_name_uq on public.categories (coalesce(parent_id, 0), name);
create index if not exists categories_parent_idx on public.categories (parent_id);

create or replace function public.categories_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  d int := 1;
  p bigint := new.parent_id;
begin
  while p is not null loop
    if new.id is not null and p = new.id then
      raise exception 'ক্যাটাগরি নিজের নিচে বসানো যায় না';
    end if;
    select parent_id into p from public.categories where id = p;
    d := d + 1;
    if d > 4 then
      raise exception 'ক্যাটাগরি সর্বোচ্চ ৪ স্তর হতে পারে';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists categories_guard_trg on public.categories;
create trigger categories_guard_trg before insert or update on public.categories
  for each row execute function public.categories_guard();

create table if not exists public.tags (
  id   bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9\-]{1,50}$'),
  name text not null check (char_length(name) <= 60),
  kind text not null default 'general'
);

alter table public.tags add column if not exists kind text not null default 'general';
alter table public.tags drop constraint if exists tags_kind_check;
alter table public.tags add constraint tags_kind_check check (kind in ('general','subject','topic','exam'));

-- ── 3. Books, Book Tags & Notifications ──────────────────────────────────────
create table if not exists public.books (
  id                uuid primary key default gen_random_uuid(),
  title             text not null check (char_length(title) between 1 and 500),
  author            text check (char_length(author) <= 300),
  category          text check (char_length(category) <= 120),
  category_id       bigint references public.categories(id) on delete set null,
  description       text check (char_length(description) <= 10000),
  language          text not null default 'en',
  pages             int check (pages is null or pages > 0),
  size_bytes        bigint check (size_bytes is null or size_bytes > 0),
  sha256            text unique check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  file_url          text,
  cover_url         text,
  source_type       text check (source_type in ('file','url','gdrive','manual')),
  status            text not null default 'pending' check (status in ('pending','approved','rejected','removed')),
  reject_reason     text,
  uploader_id       uuid references public.profiles(id) on delete set null,
  hf_repo           text,
  hf_path           text,
  rights_confirmed  boolean not null default false,
  is_private        boolean not null default false,
  embed_allowed     boolean not null default true,
  is_featured       boolean not null default false,
  featured_order    int,
  published_year    integer,
  published_date    date,
  edition_number    integer default 1,
  edition_label     text,
  parent_book_id    uuid references public.books(id) on delete set null,
  work_group_id     text,
  author_avatar_url text,
  view_count        bigint not null default 0,
  download_count    bigint not null default 0,
  like_count        int not null default 0,
  bookmark_count    int not null default 0,
  rating_count      int not null default 0,
  rating_avg        numeric(3,2) not null default 0,
  moderated_by      uuid references public.profiles(id) on delete set null,
  moderated_at      timestamptz,
  approved_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  search_vector     tsvector generated always as (
    to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(author,'') || ' ' || coalesce(category,'') || ' ' || coalesce(description,''))
  ) stored,
  constraint approved_needs_rights check (status <> 'approved' or rights_confirmed)
);

alter table public.books
  add column if not exists title             text,
  add column if not exists author            text,
  add column if not exists category          text,
  add column if not exists category_id       bigint references public.categories(id) on delete set null,
  add column if not exists description       text,
  add column if not exists language          text not null default 'en',
  add column if not exists pages             int,
  add column if not exists size_bytes        bigint,
  add column if not exists sha256            text,
  add column if not exists file_url          text,
  add column if not exists cover_url         text,
  add column if not exists source_type       text,
  add column if not exists status            text not null default 'pending',
  add column if not exists reject_reason     text,
  add column if not exists uploader_id       uuid,
  add column if not exists hf_repo           text,
  add column if not exists hf_path           text,
  add column if not exists rights_confirmed  boolean not null default false,
  add column if not exists is_private        boolean not null default false,
  add column if not exists embed_allowed     boolean not null default true,
  add column if not exists is_featured       boolean not null default false,
  add column if not exists featured_order    int,
  add column if not exists published_year    integer,
  add column if not exists published_date    date,
  add column if not exists edition_number    integer default 1,
  add column if not exists edition_label     text,
  add column if not exists parent_book_id    uuid references public.books(id) on delete set null,
  add column if not exists work_group_id     text,
  add column if not exists author_avatar_url text,
  add column if not exists view_count        bigint not null default 0,
  add column if not exists download_count    bigint not null default 0,
  add column if not exists like_count        int not null default 0,
  add column if not exists bookmark_count    int not null default 0,
  add column if not exists rating_count      int not null default 0,
  add column if not exists rating_avg        numeric(3,2) not null default 0,
  add column if not exists moderated_by      uuid,
  add column if not exists moderated_at      timestamptz,
  add column if not exists approved_at       timestamptz,
  add column if not exists created_at        timestamptz not null default now(),
  add column if not exists updated_at        timestamptz not null default now();

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'books' and column_name = 'search_vector') then
    alter table public.books add column search_vector tsvector generated always as (
      to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(author,'') || ' ' || coalesce(category,'') || ' ' || coalesce(description,''))
    ) stored;
  end if;
  alter table public.books drop constraint if exists books_status_check;
  alter table public.books add constraint books_status_check check (status in ('pending','approved','rejected','removed')) not valid;
  if not exists (select 1 from pg_constraint where conname = 'books_sha256_key' and conrelid = 'public.books'::regclass)
     and not exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'books' and indexdef ilike '%unique%(sha256)%') then
    create unique index books_sha256_uq on public.books (sha256);
  end if;
end $$;

create index if not exists books_status_created_idx on public.books (status, created_at desc);
create index if not exists idx_books_public_visible on public.books (status, is_private, created_at desc) where status = 'approved' and is_private = false;
create index if not exists books_approved_lang_idx    on public.books (language, created_at desc) where status = 'approved' and is_private = false;
create index if not exists books_approved_cat_created_idx on public.books (category, created_at desc) where status = 'approved' and is_private = false;
create index if not exists books_approved_downloads_idx on public.books (download_count desc, created_at desc) where status = 'approved' and is_private = false;
create index if not exists books_approved_views_idx   on public.books (view_count desc, created_at desc) where status = 'approved' and is_private = false;
create index if not exists books_approved_rating_idx  on public.books (rating_avg desc, rating_count desc) where status = 'approved' and is_private = false;
create index if not exists books_approved_author_norm_idx on public.books (lower(btrim(author)), created_at desc) where status = 'approved' and is_private = false;
create index if not exists books_category_idx       on public.books (category) where status = 'approved';
create index if not exists books_category_id_idx    on public.books (category_id) where status = 'approved';
create index if not exists books_uploader_idx       on public.books (uploader_id);
create index if not exists books_downloads_idx      on public.books (download_count desc) where status = 'approved';
create index if not exists books_rating_idx         on public.books (rating_avg desc) where status = 'approved';
create index if not exists books_featured_idx       on public.books (featured_order) where is_featured and status = 'approved';
create index if not exists books_search_idx         on public.books using gin (search_vector);
create index if not exists books_title_trgm_idx     on public.books using gin (title extensions.gin_trgm_ops);
create index if not exists books_author_trgm_idx    on public.books using gin (author extensions.gin_trgm_ops);
create index if not exists idx_books_author_pub_year on public.books (lower(author), published_year desc nulls last, created_at desc);
create index if not exists idx_books_work_group     on public.books (work_group_id) where work_group_id is not null;
create index if not exists idx_books_parent_book    on public.books (parent_book_id) where parent_book_id is not null;

-- Backfill category_id for books that only have category text
update public.books b
set category_id = c.id
from public.categories c
where b.category_id is null
  and c.parent_id is null
  and c.name = b.category;

create table if not exists public.book_tags (
  book_id uuid   not null references public.books(id) on delete cascade,
  tag_id  bigint not null references public.tags(id)  on delete cascade,
  primary key (book_id, tag_id)
);
create index if not exists book_tags_tag_idx on public.book_tags (tag_id);

create or replace function public.books_sync_category() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.category_id is not null then
    select name into new.category from public.categories where id = new.category_id;
  end if;
  return new;
end $$;

drop trigger if exists books_sync_category_trg on public.books;
create trigger books_sync_category_trg before insert or update on public.books
  for each row execute function public.books_sync_category();

create or replace function public.books_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  base  text[] := array[
    'title','author','category','category_id','description','language',
    'cover_url','is_private','published_year','published_date',
    'edition_number','edition_label','parent_book_id','work_group_id','author_avatar_url',
    'updated_at','search_vector'
  ];
  modr  text[] := array[
    'status','reject_reason','is_featured','featured_order',
    'embed_allowed','moderated_by','moderated_at','approved_at'
  ];
  diff  jsonb;
begin
  if tg_op = 'INSERT' then return new; end if;
  new.updated_at := now();
  if actor is null or current_setting('app.bypass_guard', true) = '1' then return new; end if;

  if new.status = 'approved' and old.status is distinct from 'approved' then
    raise exception 'অনুমোদন করতে Worker-এর /admin/approve ব্যবহার করুন' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.moderated_by := actor;
    new.moderated_at := now();
  end if;

  if public.is_admin() then return new; end if;
  diff := (to_jsonb(new) - base - modr);
  if public.is_staff() then
    if diff is distinct from (to_jsonb(old) - base - modr) then
      raise exception 'এই ফিল্ড বদলানোর অনুমতি নেই' using errcode = '42501';
    end if;
  else
    if (to_jsonb(new) - base) is distinct from (to_jsonb(old) - base) then
      raise exception 'আপনি শুধু বইয়ের তথ্য ও প্রাইভেসি সেটিংস বদলাতে পারবেন' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists books_guard_trg on public.books;
create trigger books_guard_trg before insert or update on public.books
  for each row execute function public.books_guard();

create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null default 'info',
  title      text not null,
  body       text,
  link       text,
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications
  add column if not exists kind       text not null default 'info',
  add column if not exists body       text,
  add column if not exists link       text,
  add column if not exists is_read    boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

create index if not exists notif_user_idx on public.notifications (user_id, is_read, created_at desc);

create or replace function public.books_after_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform public.audit('book.status', 'book', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status, 'reason', new.reject_reason, 'title', new.title));
    if new.uploader_id is not null then
      insert into public.notifications (user_id, kind, title, body, link)
      values (
        new.uploader_id,
        'book_' || new.status,
        case new.status
          when 'approved' then 'আপনার বই অনুমোদিত হয়েছে'
          when 'rejected' then 'আপনার বই গ্রহণ করা হয়নি'
          when 'removed'  then 'আপনার বই সরানো হয়েছে'
          else 'বইয়ের অবস্থা বদলেছে'
        end,
        left(new.title, 200) || coalesce(E'\nকারণ: ' || nullif(new.reject_reason, ''), ''),
        '/book/' || new.id
      );
    end if;
  end if;
  return null;
end $$;

drop trigger if exists books_status_trg on public.books;
create trigger books_status_trg after update on public.books
  for each row execute function public.books_after_status();

-- ── 4. User Activity: History, Progress, Likes, Bookmarks, Reviews ───────────
create table if not exists public.history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    uuid not null references public.books(id)    on delete cascade,
  action     text not null check (action in ('view','download','read')),
  last_page  int check (last_page is null or last_page > 0),
  created_at timestamptz not null default now()
);

alter table public.history
  add column if not exists user_id    uuid,
  add column if not exists book_id    uuid,
  add column if not exists action     text,
  add column if not exists last_page  int,
  add column if not exists created_at timestamptz not null default now();

create index if not exists history_user_idx on public.history (user_id, created_at desc);
create index if not exists history_book_idx on public.history (book_id, created_at desc);

create table if not exists public.reading_progress (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    uuid not null references public.books(id)    on delete cascade,
  last_page  int not null default 1 check (last_page > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, book_id)
);
create index if not exists progress_user_idx on public.reading_progress (user_id, updated_at desc);

create or replace function public.history_to_progress() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.action = 'read' and new.last_page is not null then
    insert into public.reading_progress (user_id, book_id, last_page, updated_at)
    values (new.user_id, new.book_id, new.last_page, now())
    on conflict (user_id, book_id) do update
      set last_page = excluded.last_page, updated_at = now();
  end if;
  return null;
end $$;

drop trigger if exists history_progress_trg on public.history;
create trigger history_progress_trg after insert on public.history
  for each row execute function public.history_to_progress();

create table if not exists public.book_likes (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    uuid not null references public.books(id)    on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, book_id)
);
create index if not exists likes_book_idx on public.book_likes (book_id);

create table if not exists public.bookmarks (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    uuid not null references public.books(id)    on delete cascade,
  note       text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  primary key (user_id, book_id)
);
alter table public.bookmarks add column if not exists note text, add column if not exists created_at timestamptz not null default now();
create index if not exists bookmarks_user_idx on public.bookmarks (user_id, created_at desc);
create index if not exists bookmarks_book_idx on public.bookmarks (book_id);

create table if not exists public.book_reviews (
  id         uuid primary key default gen_random_uuid(),
  book_id    uuid not null references public.books(id)    on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  rating     int  not null check (rating between 1 and 5),
  body       text check (char_length(body) <= 3000),
  status     text not null default 'visible' check (status in ('visible','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (book_id, user_id)
);
create index if not exists reviews_book_idx on public.book_reviews (book_id, created_at desc) where status = 'visible';

create or replace function public.trg_counter() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  bid uuid := coalesce(new.book_id, old.book_id);
begin
  perform set_config('app.bypass_guard', '1', true);
  if tg_table_name = 'book_likes' then
    update public.books set like_count = (select count(*) from public.book_likes where book_id = bid) where id = bid;
  elsif tg_table_name = 'bookmarks' then
    update public.books set bookmark_count = (select count(*) from public.bookmarks where book_id = bid) where id = bid;
  elsif tg_table_name = 'book_reviews' then
    update public.books b set rating_count = s.c, rating_avg = s.a
    from (
      select count(*)::int c, coalesce(round(avg(rating)::numeric, 2), 0) a
      from public.book_reviews where book_id = bid and status = 'visible'
    ) s
    where b.id = bid;
  end if;
  perform set_config('app.bypass_guard', '0', true);
  return null;
end $$;

drop trigger if exists likes_cnt_trg on public.book_likes;
create trigger likes_cnt_trg after insert or delete on public.book_likes
  for each row execute function public.trg_counter();

drop trigger if exists bm_cnt_trg on public.bookmarks;
create trigger bm_cnt_trg after insert or delete on public.bookmarks
  for each row execute function public.trg_counter();

drop trigger if exists rev_cnt_trg on public.book_reviews;
create trigger rev_cnt_trg after insert or update or delete on public.book_reviews
  for each row execute function public.trg_counter();

create or replace function public.reviews_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  new.book_id := old.book_id;
  new.user_id := old.user_id;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists reviews_guard_trg on public.book_reviews;
create trigger reviews_guard_trg before update on public.book_reviews
  for each row execute function public.reviews_guard();

-- Per-user PDF page bookmarks & normalized area highlights ("দাগানো পৃষ্ঠা")
create table if not exists public.page_marks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  book_id     uuid not null references public.books(id)    on delete cascade,
  page_number int  not null check (page_number > 0),
  mark_type   text not null check (mark_type in ('bookmark','highlight')),
  color       text not null default 'amber' check (color in ('amber','emerald','sky','rose')),
  note        text check (note is null or char_length(note) <= 500),
  rect        jsonb null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint page_marks_rect_chk check (
    (mark_type = 'bookmark' and rect is null)
    or (mark_type = 'highlight' and rect is not null and jsonb_typeof(rect) = 'object')
  )
);

create unique index if not exists page_marks_bookmark_uq
  on public.page_marks (user_id, book_id, page_number)
  where mark_type = 'bookmark';

create index if not exists page_marks_user_book_idx
  on public.page_marks (user_id, book_id, page_number, created_at);

drop trigger if exists page_marks_touch_trg on public.page_marks;
create trigger page_marks_touch_trg before update on public.page_marks
  for each row execute function public.touch_updated_at();

-- ── 5. Authors, Author Follows & Creator Follows ─────────────────────────────
create table if not exists public.authors (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  normalized_name  text generated always as (lower(btrim(name))) stored,
  avatar_url       text,
  bio              text check (bio is null or char_length(bio) <= 2000),
  book_count       int not null default 0,
  total_downloads  bigint not null default 0,
  total_views      bigint not null default 0,
  earliest_year    integer,
  latest_year      integer,
  latest_upload_at timestamptz,
  updated_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (normalized_name)
);

alter table public.authors
  add column if not exists book_count       int not null default 0,
  add column if not exists total_downloads  bigint not null default 0,
  add column if not exists total_views      bigint not null default 0,
  add column if not exists earliest_year    integer,
  add column if not exists latest_year      integer,
  add column if not exists latest_upload_at timestamptz;

create index if not exists authors_name_trgm_idx on public.authors using gin (name extensions.gin_trgm_ops);
create index if not exists authors_norm_trgm_idx on public.authors using gin (normalized_name extensions.gin_trgm_ops);
create index if not exists authors_rank_idx      on public.authors (book_count desc, total_downloads desc, latest_upload_at desc) where book_count > 0;

create or replace function public.authors_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  new.updated_at := now();
  if current_setting('app.bypass_author_guard', true) <> '1' and auth.uid() is not null then
    new.updated_by := auth.uid();
    if tg_op = 'INSERT' then
      new.book_count := 0;
      new.total_downloads := 0;
      new.total_views := 0;
      new.earliest_year := null;
      new.latest_year := null;
      new.latest_upload_at := null;
    elsif tg_op = 'UPDATE' then
      new.book_count := old.book_count;
      new.total_downloads := old.total_downloads;
      new.total_views := old.total_views;
      new.earliest_year := old.earliest_year;
      new.latest_year := old.latest_year;
      new.latest_upload_at := old.latest_upload_at;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists authors_before_write_trg on public.authors;
create trigger authors_before_write_trg before insert or update on public.authors
  for each row execute function public.authors_before_write();

create or replace function public.sync_author_stats_for_name(p_raw_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_clean text := btrim(regexp_replace(coalesce(p_raw_name, ''), '\s+', ' ', 'g'));
  v_norm  text := lower(v_clean);
  v_stat  record;
begin
  if v_norm = '' then return; end if;

  select
    max(btrim(regexp_replace(b.author, '\s+', ' ', 'g'))) as display_name,
    count(*)::int as cnt,
    coalesce(sum(b.download_count), 0)::bigint as dl,
    coalesce(sum(b.view_count), 0)::bigint as vw,
    min(b.published_year) filter (where b.published_year > 0) as min_yr,
    max(b.published_year) filter (where b.published_year > 0) as max_yr,
    max(b.created_at) as max_created,
    max(b.author_avatar_url) filter (where nullif(btrim(b.author_avatar_url), '') is not null) as any_avatar
  into v_stat
  from public.books b
  where b.status = 'approved'
    and not coalesce(b.is_private, false)
    and lower(btrim(b.author)) = v_norm;

  perform set_config('app.bypass_author_guard', '1', true);

  if coalesce(v_stat.cnt, 0) > 0 then
    insert into public.authors (
      name, avatar_url, book_count, total_downloads, total_views, earliest_year, latest_year, latest_upload_at
    )
    values (
      coalesce(v_stat.display_name, v_clean),
      v_stat.any_avatar,
      v_stat.cnt,
      v_stat.dl,
      v_stat.vw,
      v_stat.min_yr,
      v_stat.max_yr,
      v_stat.max_created
    )
    on conflict (normalized_name) do update set
      avatar_url       = coalesce(public.authors.avatar_url, excluded.avatar_url),
      book_count       = excluded.book_count,
      total_downloads  = excluded.total_downloads,
      total_views      = excluded.total_views,
      earliest_year    = excluded.earliest_year,
      latest_year      = excluded.latest_year,
      latest_upload_at = excluded.latest_upload_at,
      updated_at       = now();
  else
    update public.authors
    set
      book_count       = 0,
      total_downloads  = 0,
      total_views      = 0,
      earliest_year    = null,
      latest_year      = null,
      latest_upload_at = null,
      updated_at       = now()
    where normalized_name = v_norm;
  end if;

  perform set_config('app.bypass_author_guard', '0', true);
end $$;

create or replace function public.books_sync_author_stats() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_norm text;
begin
  if tg_op = 'UPDATE'
     and old.author is not distinct from new.author
     and old.status is not distinct from new.status
     and coalesce(old.is_private, false) = coalesce(new.is_private, false)
     and old.published_year is not distinct from new.published_year
     and old.author_avatar_url is not distinct from new.author_avatar_url then
    if new.status = 'approved' and not coalesce(new.is_private, false)
       and (old.download_count is distinct from new.download_count or old.view_count is distinct from new.view_count) then
      v_norm := lower(btrim(regexp_replace(coalesce(new.author, ''), '\s+', ' ', 'g')));
      if v_norm <> '' then
        perform set_config('app.bypass_author_guard', '1', true);
        update public.authors
        set
          total_downloads = greatest(0, total_downloads + coalesce(new.download_count, 0) - coalesce(old.download_count, 0)),
          total_views     = greatest(0, total_views + coalesce(new.view_count, 0) - coalesce(old.view_count, 0))
        where normalized_name = v_norm;
        perform set_config('app.bypass_author_guard', '0', true);
      end if;
    end if;
    return null;
  end if;

  if tg_op = 'DELETE' or tg_op = 'UPDATE' then
    if old.author is not null and btrim(old.author) <> '' then
      perform public.sync_author_stats_for_name(old.author);
    end if;
  end if;
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    if new.author is not null and btrim(new.author) <> '' then
      perform public.sync_author_stats_for_name(new.author);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists books_sync_author_trg on public.books;
create trigger books_sync_author_trg after insert or update or delete on public.books
  for each row execute function public.books_sync_author_stats();

-- One-time idempotent backfill of pre-aggregated author stats
do $$ begin
  perform set_config('app.bypass_author_guard', '1', true);
  insert into public.authors (
    name, avatar_url, book_count, total_downloads, total_views, earliest_year, latest_year, latest_upload_at
  )
  select
    max(btrim(regexp_replace(b.author, '\s+', ' ', 'g'))),
    max(b.author_avatar_url) filter (where nullif(btrim(b.author_avatar_url), '') is not null),
    count(*)::int,
    coalesce(sum(b.download_count), 0)::bigint,
    coalesce(sum(b.view_count), 0)::bigint,
    min(b.published_year) filter (where b.published_year > 0),
    max(b.published_year) filter (where b.published_year > 0),
    max(b.created_at)
  from public.books b
  where b.status = 'approved'
    and not coalesce(b.is_private, false)
    and nullif(btrim(b.author), '') is not null
  group by lower(btrim(regexp_replace(b.author, '\s+', ' ', 'g')))
  on conflict (normalized_name) do update set
    avatar_url       = coalesce(public.authors.avatar_url, excluded.avatar_url),
    book_count       = excluded.book_count,
    total_downloads  = excluded.total_downloads,
    total_views      = excluded.total_views,
    earliest_year    = excluded.earliest_year,
    latest_year      = excluded.latest_year,
    latest_upload_at = excluded.latest_upload_at,
    updated_at       = now();
  perform set_config('app.bypass_author_guard', '0', true);
end $$;

create table if not exists public.author_follows (
  user_id                uuid not null references public.profiles(id) on delete cascade,
  normalized_author_name text not null check (char_length(btrim(normalized_author_name)) between 1 and 300),
  author_name            text not null check (char_length(btrim(author_name)) between 1 and 300),
  notify_new_books       boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  primary key (user_id, normalized_author_name)
);

create index if not exists author_follows_name_idx on public.author_follows (normalized_author_name, notify_new_books);

drop trigger if exists author_follows_touch on public.author_follows;
create trigger author_follows_touch before update on public.author_follows
  for each row execute function public.touch_updated_at();

create table if not exists public.creator_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  creator_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, creator_id),
  constraint creator_follows_no_self_chk check (follower_id <> creator_id)
);

create index if not exists creator_follows_creator_idx  on public.creator_follows (creator_id, created_at desc);
create index if not exists creator_follows_follower_idx on public.creator_follows (follower_id, created_at desc);

-- ── 6. Book Requests & Request Votes ─────────────────────────────────────────
create table if not exists public.book_requests (
  id                uuid primary key default gen_random_uuid(),
  requester_id      uuid not null references public.profiles(id) on delete cascade,
  title             text not null check (char_length(title) between 2 and 200),
  author            text check (author is null or char_length(author) <= 100),
  category_id       bigint references public.categories(id) on delete set null,
  note              text check (note is null or char_length(note) <= 500),
  cover_url         text,
  status            text not null default 'open' check (status in ('open','fulfilled','rejected')),
  reject_reason     text check (reject_reason is null or char_length(reject_reason) <= 500),
  fulfilled_book_id uuid references public.books(id) on delete set null,
  vote_count        int  not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.book_requests add column if not exists cover_url text;

create index if not exists requests_rank_idx           on public.book_requests (status, vote_count desc, created_at desc);
create index if not exists idx_book_requests_status_votes on public.book_requests (status, vote_count desc, created_at desc);
create index if not exists requests_cat_idx            on public.book_requests (category_id);
create index if not exists requests_user_idx           on public.book_requests (requester_id, created_at desc);

create table if not exists public.request_votes (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null references public.book_requests(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);
create index if not exists request_votes_req_idx on public.request_votes (request_id);

drop trigger if exists requests_touch on public.book_requests;
create trigger requests_touch before update on public.book_requests
  for each row execute function public.touch_updated_at();

create or replace function public.book_requests_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if actor is not null and not public.is_staff() then
      new.requester_id := actor;
      new.status := 'open';
      new.vote_count := 0;
      new.fulfilled_book_id := null;
      new.reject_reason := null;
      if not public.setting_bool('requests_enabled', true) then
        raise exception 'এখন নতুন চাহিদা নেওয়া বন্ধ আছে' using errcode = 'P0001';
      end if;
      if (select count(*) from public.book_requests where requester_id = actor and created_at > now() - interval '24 hours') >= 3 then
        raise exception 'আজকের চাহিদার সীমা (৩টি) শেষ' using errcode = 'P0001';
      end if;
      if (select count(*) from public.book_requests where requester_id = actor and status = 'open') >= 10 then
        raise exception 'একসাথে ১০টির বেশি খোলা চাহিদা রাখা যায় না' using errcode = 'P0001';
      end if;
    end if;
    if exists (select 1 from public.book_requests where status = 'open' and lower(title) = lower(new.title)) then
      raise exception 'এই নামে চাহিদা আগে থেকেই আছে — সেখানে ভোট দিন' using errcode = '23505';
    end if;
    return new;
  end if;

  if pg_trigger_depth() > 1 then return new; end if;
  new.requester_id := old.requester_id;
  new.vote_count := old.vote_count;
  if actor is null or public.is_staff() then return new; end if;
  new.status := old.status;
  new.reject_reason := old.reject_reason;
  new.fulfilled_book_id := old.fulfilled_book_id;
  return new;
end $$;

drop trigger if exists book_requests_guard_trg on public.book_requests;
create trigger book_requests_guard_trg before insert or update on public.book_requests
  for each row execute function public.book_requests_guard();

create or replace function public.book_requests_autovote() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.request_votes (user_id, request_id) values (new.requester_id, new.id) on conflict do nothing;
  return null;
end $$;

drop trigger if exists book_requests_autovote_trg on public.book_requests;
create trigger book_requests_autovote_trg after insert on public.book_requests
  for each row execute function public.book_requests_autovote();

create or replace function public.request_votes_cnt() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid uuid := coalesce(new.request_id, old.request_id);
begin
  update public.book_requests
  set vote_count = (select count(*) from public.request_votes where request_id = rid)
  where id = rid;
  return null;
end $$;

drop trigger if exists request_votes_cnt_trg on public.request_votes;
create trigger request_votes_cnt_trg after insert or delete on public.request_votes
  for each row execute function public.request_votes_cnt();

-- ── 7. Collections, Collection Books & Collection Saves (Somogro) ────────────
create table if not exists public.collections (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references public.profiles(id) on delete cascade,
  slug           text,
  name           text not null check (char_length(name) between 1 and 100),
  description    text check (char_length(description) <= 500),
  kind           text not null default 'somogro',
  author_focus   text,
  cover_url      text,
  accent_tone    text not null default 'evergreen',
  is_public      boolean not null default false,
  is_featured    boolean not null default false,
  featured_order int,
  profile_pinned boolean not null default false,
  profile_order  int not null default 0,
  book_count     int not null default 0,
  save_count     int not null default 0,
  view_count     int not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.collections
  add column if not exists slug           text,
  add column if not exists description    text,
  add column if not exists kind           text not null default 'somogro',
  add column if not exists author_focus   text,
  add column if not exists cover_url      text,
  add column if not exists accent_tone    text not null default 'evergreen',
  add column if not exists is_public      boolean not null default false,
  add column if not exists is_featured    boolean not null default false,
  add column if not exists featured_order int,
  add column if not exists profile_pinned boolean not null default false,
  add column if not exists profile_order  int not null default 0,
  add column if not exists book_count     int not null default 0,
  add column if not exists save_count     int not null default 0,
  add column if not exists view_count     int not null default 0,
  add column if not exists updated_at     timestamptz not null default now();

alter table public.collections drop constraint if exists collections_kind_chk;
alter table public.collections add constraint collections_kind_chk
  check (kind in ('somogro','series','curated','reading_list'));

alter table public.collections drop constraint if exists collections_accent_tone_chk;
alter table public.collections add constraint collections_accent_tone_chk
  check (accent_tone in ('evergreen','rust','indigo','amber','crimson'));

alter table public.collections drop constraint if exists collections_author_focus_chk;
alter table public.collections add constraint collections_author_focus_chk
  check (author_focus is null or char_length(author_focus) <= 120);

create unique index if not exists collections_slug_uq on public.collections (slug) where slug is not null;
create index if not exists collections_owner_idx on public.collections (owner_id, created_at desc);
create index if not exists collections_owner_profile_idx on public.collections (owner_id, is_public, profile_pinned desc, profile_order asc, updated_at desc);
create index if not exists collections_public_idx on public.collections (created_at desc) where is_public;
create index if not exists collections_public_kind_idx on public.collections (kind, is_featured desc, save_count desc, created_at desc) where is_public = true;
create index if not exists collections_featured_idx on public.collections (featured_order asc nulls last, created_at desc) where is_public = true and is_featured = true;
create index if not exists collections_search_tsv_idx on public.collections using gin (
  to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(author_focus,'') || ' ' || coalesce(description,''))
);

create table if not exists public.collection_books (
  collection_id uuid not null references public.collections(id) on delete cascade,
  book_id       uuid not null references public.books(id)       on delete cascade,
  position      int not null default 0,
  volume_label  text,
  curator_note  text,
  added_at      timestamptz not null default now(),
  primary key (collection_id, book_id)
);

alter table public.collection_books
  add column if not exists volume_label text,
  add column if not exists curator_note text;

alter table public.collection_books drop constraint if exists cb_volume_label_chk;
alter table public.collection_books add constraint cb_volume_label_chk
  check (volume_label is null or char_length(volume_label) <= 40);

alter table public.collection_books drop constraint if exists cb_curator_note_chk;
alter table public.collection_books add constraint cb_curator_note_chk
  check (curator_note is null or char_length(curator_note) <= 280);

create index if not exists cb_book_idx on public.collection_books (book_id);
create index if not exists cb_collection_pos_idx on public.collection_books (collection_id, position asc, added_at asc);

create table if not exists public.collection_saves (
  user_id       uuid not null references public.profiles(id)    on delete cascade,
  collection_id uuid not null references public.collections(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (user_id, collection_id)
);
create index if not exists collection_saves_coll_idx on public.collection_saves (collection_id, created_at desc);

drop trigger if exists collections_touch on public.collections;
create trigger collections_touch before update on public.collections
  for each row execute function public.touch_updated_at();

create or replace function public.collections_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base_slug text;
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.collections where owner_id = new.owner_id) >= 100 then
      raise exception 'সর্বোচ্চ ১০০টি কালেকশন বানানো যায়' using errcode = 'P0001';
    end if;

    if new.slug is null or btrim(new.slug) = '' then
      base_slug := regexp_replace(lower(btrim(new.name)), '[^a-z0-9]+', '-', 'g');
      base_slug := btrim(base_slug, '-');
      if base_slug = '' then
        base_slug := 'somogro';
      end if;
      new.slug := left(base_slug, 48) || '-' || substr(replace(new.id::text, '-', ''), 1, 6);
    end if;

    if not coalesce(public.is_staff(), false) then
      new.is_featured := false;
      new.featured_order := null;
    end if;
    new.profile_pinned := coalesce(new.profile_pinned, false);
    new.profile_order := coalesce(new.profile_order, 0);
    new.book_count := 0;
    new.save_count := 0;
    new.view_count := 0;
  elsif tg_op = 'UPDATE' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    if not coalesce(public.is_staff(), false) then
      new.is_featured := old.is_featured;
      new.featured_order := old.featured_order;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists collections_limit_trg on public.collections;
drop function if exists public.collections_limit();
drop trigger if exists collections_before_write_trg on public.collections;
create trigger collections_before_write_trg before insert or update on public.collections
  for each row execute function public.collections_before_write();

create or replace function public.collection_books_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  max_pos int;
begin
  if (select count(*) from public.collection_books where collection_id = new.collection_id) >= 250 then
    raise exception 'একটি সংগ্রহে সর্বোচ্চ ২৫০টি বই রাখা যায়' using errcode = 'P0001';
  end if;

  if new.position is null or new.position = 0 then
    select coalesce(max(position), 0) + 1 into max_pos
    from public.collection_books
    where collection_id = new.collection_id;
    new.position := max_pos;
  end if;

  return new;
end $$;

drop trigger if exists cb_before_insert_trg on public.collection_books;
create trigger cb_before_insert_trg before insert on public.collection_books
  for each row execute function public.collection_books_before_insert();

create or replace function public.sync_collection_book_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.collections
      set book_count = (select count(*)::int from public.collection_books where collection_id = new.collection_id)
      where id = new.collection_id;
  elsif tg_op = 'DELETE' then
    update public.collections
      set book_count = (select count(*)::int from public.collection_books where collection_id = old.collection_id)
      where id = old.collection_id;
  elsif tg_op = 'UPDATE' and new.collection_id is distinct from old.collection_id then
    update public.collections
      set book_count = (select count(*)::int from public.collection_books where collection_id = old.collection_id)
      where id = old.collection_id;
    update public.collections
      set book_count = (select count(*)::int from public.collection_books where collection_id = new.collection_id)
      where id = new.collection_id;
  end if;
  return null;
end $$;

drop trigger if exists cb_sync_count_trg on public.collection_books;
create trigger cb_sync_count_trg after insert or delete or update of collection_id on public.collection_books
  for each row execute function public.sync_collection_book_count();

create or replace function public.sync_collection_save_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.collections
      set save_count = (select count(*)::int from public.collection_saves where collection_id = new.collection_id)
      where id = new.collection_id;
  elsif tg_op = 'DELETE' then
    update public.collections
      set save_count = (select count(*)::int from public.collection_saves where collection_id = old.collection_id)
      where id = old.collection_id;
  end if;
  return null;
end $$;

drop trigger if exists cs_sync_count_trg on public.collection_saves;
create trigger cs_sync_count_trg after insert or delete on public.collection_saves
  for each row execute function public.sync_collection_save_count();

-- Backfill collection slug + counts
update public.collections c
set
  slug = coalesce(
    nullif(btrim(c.slug), ''),
    left(coalesce(nullif(btrim(regexp_replace(lower(btrim(c.name)), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'somogro'), 48)
      || '-' || substr(replace(c.id::text, '-', ''), 1, 6)
  ),
  book_count = (select count(*)::int from public.collection_books cb where cb.collection_id = c.id),
  save_count = (select count(*)::int from public.collection_saves cs where cs.collection_id = c.id);

-- ── 8. Reports, Announcements & Jobs ─────────────────────────────────────────
create table if not exists public.reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid not null references public.profiles(id) on delete cascade,
  target_type     text not null check (target_type in ('book','review','user','collection')),
  target_id       uuid not null,
  reason          text not null check (reason in ('copyright','inappropriate','broken_file','spam','other')),
  details         text check (char_length(details) <= 2000),
  status          text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  handled_by      uuid references public.profiles(id) on delete set null,
  handled_at      timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now()
);

alter table public.reports
  add column if not exists details         text,
  add column if not exists status          text not null default 'open',
  add column if not exists handled_by      uuid,
  add column if not exists handled_at      timestamptz,
  add column if not exists resolution_note text;

create unique index if not exists reports_dedupe_uq on public.reports (reporter_id, target_type, target_id) where status in ('open','reviewing');
create index if not exists reports_status_idx on public.reports (status, created_at desc);
create index if not exists reports_target_idx on public.reports (target_type, target_id);

create or replace function public.reports_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '24 hours') >= 20 then
      raise exception 'আজকের রিপোর্টের সীমা শেষ' using errcode = 'P0001';
    end if;
    return new;
  end if;
  new.reporter_id := old.reporter_id;
  new.target_type := old.target_type;
  new.target_id := old.target_id;
  if new.status is distinct from old.status and new.status in ('resolved','dismissed') then
    new.handled_by := auth.uid();
    new.handled_at := now();
    perform public.audit('report.' || new.status, 'report', new.id::text, jsonb_build_object('target', new.target_type, 'target_id', new.target_id));
  end if;
  return new;
end $$;

drop trigger if exists reports_guard_trg on public.reports;
create trigger reports_guard_trg before insert or update on public.reports
  for each row execute function public.reports_guard();

create table if not exists public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) <= 200),
  body       text check (char_length(body) <= 3000),
  level      text not null default 'info' check (level in ('info','warning','success')),
  is_active  boolean not null default true,
  starts_at  timestamptz,
  ends_at    timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.jobs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles(id) on delete cascade,
  kind       text not null,
  source     text,
  status     text not null default 'queued',
  message    text,
  book_id    uuid references public.books(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.jobs
  add column if not exists source     text,
  add column if not exists message    text,
  add column if not exists book_id    uuid,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create index if not exists jobs_user_idx   on public.jobs (user_id, created_at desc);
create index if not exists jobs_status_idx on public.jobs (status, updated_at);

-- ── 9. Cloudflare Worker PDFGate v5.1.0 Tables & Service-Role RPCs ───────────
create table if not exists public.hf_accounts (
  id             bigint generated always as identity primary key,
  repo           text not null unique,
  label          text,
  token_enc      text not null,
  used_bytes     bigint not null default 0,
  capacity_bytes bigint not null default 107374182400,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

do $$ declare r record; begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array['hf_usage_add','book_hit'])
  loop
    execute format('drop function if exists %s', r.sig);
  end loop;
end $$;

create or replace function public.hf_usage_add(p_repo text, p_delta bigint) returns void
language sql security definer set search_path = public as $$
  update public.hf_accounts
  set used_bytes = greatest(0, used_bytes + coalesce(p_delta, 0))
  where repo = p_repo;
$$;

create table if not exists public.file_tickets (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    uuid not null references public.books(id)    on delete cascade,
  action     text not null check (action in ('view','download')),
  created_at timestamptz not null default now()
);
create index if not exists file_tickets_user_action_idx on public.file_tickets (user_id, action, created_at desc);

create table if not exists public.embed_events (
  id         bigint generated always as identity primary key,
  book_id    uuid not null references public.books(id) on delete cascade,
  ip_hash    text not null,
  host       text,
  created_at timestamptz not null default now()
);
create index if not exists embed_events_ip_created_idx on public.embed_events (ip_hash, created_at desc);
create index if not exists embed_events_book_created_idx on public.embed_events (book_id, created_at desc);

create table if not exists public.book_hot (
  book_id     uuid primary key references public.books(id) on delete cascade,
  hits        int not null default 1,
  last_hit_at timestamptz not null default now()
);

create or replace function public.book_hit(p_bid uuid, p_idle_days int default 30)
returns table (hits int)
language sql security definer set search_path = public as $$
  insert into public.book_hot (book_id, hits, last_hit_at)
  values (p_bid, 1, now())
  on conflict (book_id) do update
    set hits = case
          when public.book_hot.last_hit_at < now() - make_interval(days => greatest(1, coalesce(p_idle_days, 30)))
            then 1
          else public.book_hot.hits + 1
        end,
        last_hit_at = now()
  returning public.book_hot.hits;
$$;

-- ── 10. Seed Site Settings, Categories & Tags ────────────────────────────────
insert into public.site_settings (key, value, description, is_public) values
  ('site_name',          '"OpenShelf"'::jsonb, 'সাইটের নাম', true),
  ('maintenance_mode',   'false'::jsonb,      'true হলে ফ্রন্টএন্ড রক্ষণাবেক্ষণ-পেজ দেখাবে', true),
  ('registration_open',  'true'::jsonb,       'false হলে নতুন সাইন-আপ ডাটাবেজই আটকে দেয়', true),
  ('uploads_enabled',    'true'::jsonb,       'ফ্রন্টএন্ডে আপলোড বোতাম দেখানো/লুকানো', true),
  ('reviews_enabled',    'true'::jsonb,       'রিভিউ চালু/বন্ধ', true),
  ('requests_enabled',   'true'::jsonb,       'নতুন বইয়ের চাহিদা নেওয়া চালু/বন্ধ', true),
  ('votes_enabled',      'true'::jsonb,       'চাহিদায় ভোট দেওয়া চালু/বন্ধ', true),
  ('max_upload_mb',      '600'::jsonb,        'তথ্যের জন্য; আসল সীমা Worker-এর MAX_UPLOAD_MB', true),
  ('daily_jobs_per_user','10'::jsonb,         'তথ্যের জন্য; আসল সীমা Worker-এর DAILY_JOBS_PER_USER', false)
on conflict (key) do nothing;

-- Organic topics and hashtags are created by creators at upload time.

-- ── 11. Views (Private-Book Safe & Security-Hardened) ────────────────────────
drop view if exists public.public_profiles cascade;
create or replace view public.public_profiles as
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    coalesce(p.banner_url, p.preferences->>'banner_url') as banner_url,
    p.bio,
    p.role,
    p.created_at
  from public.profiles p
  where not coalesce(p.banned, false);

drop view if exists public.category_counts cascade;
create or replace view public.category_counts as
  select c.name, c.slug, c.sort_order, count(b.id)::int as book_count
  from public.categories c
  left join public.books b
    on b.category = c.name
   and b.status = 'approved'
   and not coalesce(b.is_private, false)
  where c.is_active
  group by c.id
  order by c.sort_order, c.name;

drop view if exists public.category_tree cascade;
create or replace view public.category_tree as
with recursive d as (
  select id as root, id from public.categories where is_active
  union all
  select d.root, c.id from d join public.categories c on c.parent_id = d.id where c.is_active
)
select
  c.id,
  c.parent_id,
  c.name,
  c.slug,
  c.kind,
  c.sort_order,
  (
    select count(*) from public.books b
    where b.status = 'approved'
      and not coalesce(b.is_private, false)
      and b.category_id in (select id from d where d.root = c.id)
  )::int as book_count
from public.categories c
where c.is_active
order by c.sort_order, c.name;

drop view if exists public.my_continue_reading cascade;
create or replace view public.my_continue_reading with (security_invoker = true) as
  select
    rp.book_id,
    rp.last_page,
    rp.updated_at,
    b.title,
    b.author,
    b.category,
    b.cover_url,
    b.pages,
    b.file_url
  from public.reading_progress rp
  join public.books b on b.id = rp.book_id
  where rp.user_id = auth.uid()
    and b.status = 'approved'
    and (not coalesce(b.is_private, false) or b.uploader_id = auth.uid())
  order by rp.updated_at desc;

drop view if exists public.my_bookmarks cascade;
create or replace view public.my_bookmarks with (security_invoker = true) as
  select
    bm.book_id,
    bm.note,
    bm.created_at,
    b.title,
    b.author,
    b.category,
    b.cover_url
  from public.bookmarks bm
  join public.books b on b.id = bm.book_id
  where bm.user_id = auth.uid()
    and b.status = 'approved'
    and (not coalesce(b.is_private, false) or b.uploader_id = auth.uid())
  order by bm.created_at desc;

drop view if exists public.review_feed cascade;
create or replace view public.review_feed as
  select
    r.id,
    r.book_id,
    r.rating,
    r.body,
    r.created_at,
    r.user_id,
    p.display_name,
    p.avatar_url
  from public.book_reviews r
  join public.books b on b.id = r.book_id
  left join public.profiles p on p.id = r.user_id
  where r.status = 'visible'
    and b.status = 'approved'
    and not coalesce(b.is_private, false)
    and not coalesce(p.banned, false);

-- ── 12. RPC Functions (Catalog, Profiles, Follows, Requests, Collections, Admin)
do $$ declare r record; begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array[
        'category_descendants','search_books','trending_books','related_books','inc_book_counter',
        'autocomplete_authors','match_author_exact','search_authors_directory','get_top_topics','get_top_tags',
        'get_creator_follow_state','get_public_profile','get_author_follower_count',
        'top_requests','fulfill_request','reject_request',
        'get_public_collections','get_public_collections_by_owner','get_collection_detail',
        'toggle_collection_save','reorder_collection_books','inc_collection_view',
        'admin_stats','ban_user','unban_user','set_user_role','maintenance'
      ])
  loop
    execute format('drop function if exists %s', r.sig);
  end loop;
end $$;

create or replace function public.category_descendants(cid bigint) returns setof bigint
language sql stable set search_path = public as $$
  with recursive t as (
    select id from public.categories where id = cid
    union all
    select c.id from public.categories c join t on c.parent_id = t.id
  )
  select id from t;
$$;

create or replace function public.search_books(
  p_q           text default null,
  p_category    text default null,
  p_language    text default null,
  p_tag         text default null,
  p_sort        text default 'newest',
  p_limit       int default 20,
  p_offset      int default 0,
  p_category_id bigint default null
)
returns setof public.books
language plpgsql stable set search_path = public as $$
declare
  q text := nullif(btrim(p_q), '');
  pat text;
  tsq tsquery;
begin
  if q is not null then
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    tsq := websearch_to_tsquery('simple', q);
  end if;
  return query
  select b.* from public.books b
  where b.status = 'approved'
    and not coalesce(b.is_private, false)
    and (p_category is null or b.category = p_category)
    and (p_category_id is null or b.category_id in (select public.category_descendants(p_category_id)))
    and (p_language is null or b.language = p_language)
    and (p_tag is null or exists (
      select 1 from public.book_tags bt
      join public.tags t on t.id = bt.tag_id
      where bt.book_id = b.id and t.slug = p_tag
    ))
    and (q is null or b.search_vector @@ tsq or b.title ilike pat or b.author ilike pat)
  order by
    case when p_sort = 'popular'   then b.view_count end desc nulls last,
    case when p_sort = 'downloads' then b.download_count end desc nulls last,
    case when p_sort = 'rating'    then b.rating_avg end desc nulls last,
    case when p_sort = 'relevance' and q is not null then ts_rank(b.search_vector, tsq) end desc nulls last,
    b.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

create or replace function public.trending_books(p_days int default 7, p_limit int default 20)
returns setof public.books
language sql stable security definer set search_path = public as $$
  select b.* from public.books b
  join (
    select book_id, count(*) c from public.history
    where created_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
    group by book_id
  ) h on h.book_id = b.id
  where b.status = 'approved' and not coalesce(b.is_private, false)
  order by h.c desc, b.download_count desc
  limit least(greatest(p_limit, 1), 100);
$$;

create or replace function public.related_books(p_book uuid, p_limit int default 10)
returns setof public.books
language sql stable security definer set search_path = public as $$
  select b.* from public.books b
  where b.status = 'approved'
    and not coalesce(b.is_private, false)
    and b.id <> p_book
    and (
      b.category = (select category from public.books where id = p_book and status = 'approved' and not coalesce(is_private, false))
      or exists (
        select 1 from public.book_tags x
        join public.book_tags y on y.tag_id = x.tag_id
        where x.book_id = p_book and y.book_id = b.id
      )
    )
  order by b.download_count desc, b.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

create or replace function public.inc_book_counter(bid uuid, col text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if col not in ('view_count', 'download_count') then
    raise exception 'bad column';
  end if;
  execute format('update public.books set %I = %I + 1 where id = $1', col, col) using bid;
end $$;

create or replace function public.get_creator_follow_state(p_creator_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'follower_count', (select count(*)::int from public.creator_follows where creator_id = p_creator_id),
    'i_follow', (
      case when auth.uid() is null then false
      else exists (
        select 1 from public.creator_follows
        where creator_id = p_creator_id and follower_id = auth.uid()
      )
      end
    )
  );
$$;

create or replace function public.get_public_profile(p_id_or_username text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_clean text := regexp_replace(btrim(coalesce(p_id_or_username, '')), '^@+', '');
  v_prof  record;
  v_followers int := 0;
  v_i_follow boolean := false;
begin
  if v_clean = '' then
    return null;
  end if;

  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    coalesce(p.banner_url, p.preferences->>'banner_url') as banner_url,
    p.bio,
    p.role,
    p.created_at
  into v_prof
  from public.profiles p
  where not coalesce(p.banned, false)
    and (
      p.id::text = v_clean
      or (p.username is not null and lower(p.username) = lower(v_clean))
    )
  limit 1;

  if not found then
    return null;
  end if;

  select count(*)::int into v_followers
  from public.creator_follows
  where creator_id = v_prof.id;

  if auth.uid() is not null then
    select exists(
      select 1 from public.creator_follows
      where creator_id = v_prof.id and follower_id = auth.uid()
    ) into v_i_follow;
  end if;

  return to_jsonb(v_prof) || jsonb_build_object(
    'follower_count', v_followers,
    'i_follow', v_i_follow
  );
end $$;

create or replace function public.get_author_follower_count(p_author_name text)
returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int
  from public.author_follows
  where normalized_author_name = lower(btrim(regexp_replace(coalesce(p_author_name, ''), '\s+', ' ', 'g')));
$$;

-- Scalable indexed autocomplete for Upload screen author picker
create or replace function public.autocomplete_authors(
  p_query text default '',
  p_limit int default 8
)
returns table (
  name            text,
  avatar_url      text,
  bio             text,
  book_count      int,
  total_downloads bigint
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q   text := lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
  v_pat text;
  v_lim int := least(greatest(coalesce(p_limit, 8), 1), 24);
begin
  if v_q = '' then
    return query
    select a.name, a.avatar_url, a.bio, a.book_count, a.total_downloads
    from public.authors a
    where a.book_count > 0 or a.avatar_url is not null or a.bio is not null
    order by a.book_count desc, a.total_downloads desc, a.latest_upload_at desc nulls last
    limit v_lim;
  else
    v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    return query
    select a.name, a.avatar_url, a.bio, a.book_count, a.total_downloads
    from public.authors a
    where a.normalized_name like v_pat
    order by
      case when a.normalized_name = v_q then 0
           when a.normalized_name like replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' then 1
           else 2 end asc,
      a.book_count desc,
      a.total_downloads desc
    limit v_lim;
  end if;
end $$;

-- O(1) indexed exact match lookup for Upload screen author check
create or replace function public.match_author_exact(p_name text)
returns table (
  name            text,
  avatar_url      text,
  bio             text,
  book_count      int,
  total_downloads bigint
)
language sql stable security definer set search_path = public as $$
  select a.name, a.avatar_url, a.bio, a.book_count, a.total_downloads
  from public.authors a
  where a.normalized_name = lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')))
  limit 1;
$$;

-- Server-side paginated directory RPC (lateral cover lookup only for current page rows)
create or replace function public.search_authors_directory(
  p_query  text default null,
  p_sort   text default 'books',
  p_limit  int default 24,
  p_offset int default 0
)
returns table (
  name             text,
  avatar_url       text,
  bio              text,
  book_count       int,
  total_downloads  bigint,
  total_views      bigint,
  earliest_year    integer,
  latest_year      integer,
  latest_upload_at timestamptz,
  preview_covers   jsonb,
  categories       text[]
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q   text := lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
  v_pat text;
  v_lim int := least(greatest(coalesce(p_limit, 24), 1), 49);
  v_off int := greatest(coalesce(p_offset, 0), 0);
begin
  if v_q <> '' then
    v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  with page_authors as (
    select a.*
    from public.authors a
    where a.book_count > 0
      and (v_q = '' or a.normalized_name like v_pat)
    order by
      case when p_sort = 'downloads'  then a.total_downloads end desc nulls last,
      case when p_sort = 'latest_pub' then a.latest_year end desc nulls last,
      case when p_sort = 'latest_pub' then a.latest_upload_at end desc nulls last,
      case when p_sort = 'name'       then a.name end asc nulls last,
      a.book_count desc,
      a.total_downloads desc,
      a.latest_upload_at desc nulls last
    limit v_lim offset v_off
  )
  select
    pa.name,
    pa.avatar_url,
    pa.bio,
    pa.book_count,
    pa.total_downloads,
    pa.total_views,
    pa.earliest_year,
    pa.latest_year,
    pa.latest_upload_at,
    coalesce(cov.preview_covers, '[]'::jsonb) as preview_covers,
    coalesce(cov.cats, array[]::text[]) as categories
  from page_authors pa
  left join lateral (
    select
      jsonb_agg(jsonb_build_object(
        'book_id', b.id,
        'title', b.title,
        'cover_url', b.cover_url
      ) order by b.created_at desc) as preview_covers,
      array_remove(array_agg(distinct b.category), null) as cats
    from (
      select id, title, cover_url, category, created_at
      from public.books b
      where b.status = 'approved'
        and not coalesce(b.is_private, false)
        and lower(btrim(b.author)) = pa.normalized_name
      order by b.created_at desc
      limit 4
    ) b
  ) cov on true;
end $$;

-- Server-side aggregated top topics (avoids arbitrary client row-limit sampling)
create or replace function public.get_top_topics(p_limit int default 80)
returns table (
  id         bigint,
  name       text,
  slug       text,
  sort_order int,
  book_count int
)
language sql stable security definer set search_path = public as $$
  with topic_books as (
    select
      btrim(b.category) as cat_name,
      count(*)::int as cnt
    from public.books b
    where b.status = 'approved'
      and not coalesce(b.is_private, false)
      and nullif(btrim(b.category), '') is not null
    group by btrim(b.category)
  )
  select
    c.id,
    coalesce(c.name, tb.cat_name) as name,
    coalesce(c.slug, lower(regexp_replace(tb.cat_name, '\s+', '-', 'g'))) as slug,
    coalesce(c.sort_order, 200) as sort_order,
    coalesce(tb.cnt, 0)::int as book_count
  from public.categories c
  full outer join topic_books tb
    on lower(btrim(c.name)) = lower(tb.cat_name)
  where (c.id is null or c.is_active)
  order by coalesce(tb.cnt, 0) desc, coalesce(c.sort_order, 200) asc, coalesce(c.name, tb.cat_name) asc
  limit least(greatest(coalesce(p_limit, 80), 1), 200);
$$;

-- Server-side aggregated top tags
create or replace function public.get_top_tags(p_limit int default 40)
returns table (
  id         bigint,
  name       text,
  slug       text,
  kind       text,
  book_count int
)
language sql stable security definer set search_path = public as $$
  select
    t.id,
    t.name,
    t.slug,
    t.kind,
    count(bt.book_id)::int as book_count
  from public.tags t
  join public.book_tags bt on bt.tag_id = t.id
  join public.books b on b.id = bt.book_id and b.status = 'approved' and not coalesce(b.is_private, false)
  group by t.id, t.name, t.slug, t.kind
  order by count(bt.book_id) desc, t.name asc
  limit least(greatest(coalesce(p_limit, 40), 1), 120);
$$;

create or replace function public.top_requests(
  p_status      text default 'open',
  p_sort        text default 'votes',
  p_category_id bigint default null,
  p_limit       int default 20,
  p_offset      int default 0
)
returns table (
  id                uuid,
  title             text,
  author            text,
  note              text,
  cover_url         text,
  category_id       bigint,
  category_name     text,
  status            text,
  vote_count        int,
  fulfilled_book_id uuid,
  created_at        timestamptz,
  requester_name    text,
  i_voted           boolean
)
language sql stable set search_path = public as $$
  select
    r.id, r.title, r.author, r.note, r.cover_url, r.category_id, c.name, r.status,
    r.vote_count, r.fulfilled_book_id, r.created_at, pp.display_name,
    exists (
      select 1 from public.request_votes v
      where v.request_id = r.id and v.user_id = auth.uid()
    ) as i_voted
  from public.book_requests r
  left join public.categories c on c.id = r.category_id
  left join public.public_profiles pp on pp.id = r.requester_id
  where r.status = case when p_status in ('open','fulfilled') then p_status else 'open' end
    and (p_category_id is null or r.category_id in (select public.category_descendants(p_category_id)))
  order by case when p_sort = 'new' then null else r.vote_count end desc nulls last, r.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

create or replace function public.fulfill_request(p_request uuid, p_book uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.book_requests;
  b public.books;
begin
  if not public.is_staff() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  select * into r from public.book_requests where id = p_request and status = 'open';
  if not found then raise exception 'খোলা চাহিদা পাওয়া যায়নি' using errcode = 'P0002'; end if;
  select * into b from public.books where id = p_book and status = 'approved';
  if not found then raise exception 'অনুমোদিত বই পাওয়া যায়নি' using errcode = 'P0002'; end if;
  update public.book_requests set status = 'fulfilled', fulfilled_book_id = p_book where id = p_request;
  insert into public.notifications (user_id, kind, title, body, link)
    select v.user_id, 'request_fulfilled', 'আপনার চাওয়া বই যোগ হয়েছে', b.title, '/book/' || p_book::text
    from public.request_votes v where v.request_id = p_request;
  perform public.audit('request.fulfilled', 'request', p_request::text, jsonb_build_object('book_id', p_book));
end $$;

create or replace function public.reject_request(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.book_requests;
begin
  if not public.is_staff() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'কারণ লিখুন' using errcode = 'P0001'; end if;
  select * into r from public.book_requests where id = p_request and status = 'open';
  if not found then raise exception 'খোলা চাহিদা পাওয়া যায়নি' using errcode = 'P0002'; end if;
  update public.book_requests set status = 'rejected', reject_reason = left(btrim(p_reason), 500) where id = p_request;
  insert into public.notifications (user_id, kind, title, body)
    values (r.requester_id, 'request_rejected', 'আপনার চাহিদা গ্রহণ করা হয়নি', left(btrim(p_reason), 500));
  perform public.audit('request.rejected', 'request', p_request::text, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.get_public_collections(
  p_kind     text default null,
  p_q        text default null,
  p_featured boolean default null,
  p_sort     text default 'popular',
  p_limit    int default 20,
  p_offset   int default 0
)
returns table (
  id             uuid,
  owner_id       uuid,
  slug           text,
  name           text,
  description    text,
  kind           text,
  author_focus   text,
  cover_url      text,
  accent_tone    text,
  is_public      boolean,
  is_featured    boolean,
  featured_order int,
  profile_pinned boolean,
  profile_order  int,
  book_count     int,
  save_count     int,
  view_count     int,
  created_at     timestamptz,
  updated_at     timestamptz,
  owner_name     text,
  owner_username text,
  owner_avatar   text,
  i_saved        boolean,
  preview_covers jsonb
)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid)
  select
    c.id, c.owner_id, c.slug, c.name, c.description, c.kind, c.author_focus,
    c.cover_url, c.accent_tone, c.is_public, c.is_featured, c.featured_order,
    c.profile_pinned, c.profile_order, c.book_count, c.save_count, c.view_count,
    c.created_at, c.updated_at,
    p.display_name as owner_name,
    p.username     as owner_username,
    p.avatar_url   as owner_avatar,
    exists (
      select 1 from public.collection_saves cs, me
      where cs.collection_id = c.id and cs.user_id = me.uid
    ) as i_saved,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'book_id', b.id,
        'title', b.title,
        'author', b.author,
        'cover_url', b.cover_url,
        'category', b.category
      ) order by cb.position asc, cb.added_at asc)
      from (
        select cb2.book_id, cb2.position, cb2.added_at
        from public.collection_books cb2
        join public.books b2
          on b2.id = cb2.book_id
         and b2.status = 'approved'
         and not coalesce(b2.is_private, false)
        where cb2.collection_id = c.id
        order by cb2.position asc, cb2.added_at asc
        limit 250
      ) cb
      join public.books b on b.id = cb.book_id
    ), '[]'::jsonb) as preview_covers
  from public.collections c
  left join public.profiles p on p.id = c.owner_id
  where c.is_public = true
    and not coalesce(p.banned, false)
    and (p_kind is null or p_kind = '' or c.kind = p_kind)
    and (p_featured is null or c.is_featured = p_featured)
    and (
      p_q is null or btrim(p_q) = ''
      or c.name ilike '%' || btrim(p_q) || '%'
      or coalesce(c.author_focus, '') ilike '%' || btrim(p_q) || '%'
      or coalesce(c.description, '') ilike '%' || btrim(p_q) || '%'
    )
  order by
    case when p_sort = 'featured' then (case when c.is_featured then 0 else 1 end) else 0 end asc,
    case when p_sort = 'featured' then coalesce(c.featured_order, 999999) else 0 end asc,
    case when p_sort = 'popular' then c.save_count else 0 end desc,
    case when p_sort = 'books'   then c.book_count else 0 end desc,
    c.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 60))
  offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.get_public_collections_by_owner(
  p_owner_id uuid,
  p_limit    int default 24
)
returns table (
  id             uuid,
  owner_id       uuid,
  slug           text,
  name           text,
  description    text,
  kind           text,
  author_focus   text,
  cover_url      text,
  accent_tone    text,
  is_public      boolean,
  is_featured    boolean,
  featured_order int,
  profile_pinned boolean,
  profile_order  int,
  book_count     int,
  save_count     int,
  view_count     int,
  created_at     timestamptz,
  updated_at     timestamptz,
  owner_name     text,
  owner_username text,
  owner_avatar   text,
  i_saved        boolean,
  preview_covers jsonb
)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() as uid)
  select
    c.id, c.owner_id, c.slug, c.name, c.description, c.kind, c.author_focus,
    c.cover_url, c.accent_tone, c.is_public, c.is_featured, c.featured_order,
    c.profile_pinned, c.profile_order, c.book_count, c.save_count, c.view_count,
    c.created_at, c.updated_at,
    p.display_name as owner_name,
    p.username     as owner_username,
    p.avatar_url   as owner_avatar,
    exists (
      select 1 from public.collection_saves cs, me
      where cs.collection_id = c.id and cs.user_id = me.uid
    ) as i_saved,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'book_id', b.id,
        'title', b.title,
        'author', b.author,
        'cover_url', b.cover_url,
        'category', b.category
      ) order by cb.position asc, cb.added_at asc)
      from (
        select cb2.book_id, cb2.position, cb2.added_at
        from public.collection_books cb2
        join public.books b2
          on b2.id = cb2.book_id
         and b2.status = 'approved'
         and not coalesce(b2.is_private, false)
        where cb2.collection_id = c.id
        order by cb2.position asc, cb2.added_at asc
        limit 250
      ) cb
      join public.books b on b.id = cb.book_id
    ), '[]'::jsonb) as preview_covers
  from public.collections c
  left join public.profiles p on p.id = c.owner_id
  where c.owner_id = p_owner_id
    and c.is_public = true
    and not coalesce(p.banned, false)
  order by
    c.profile_pinned desc,
    c.profile_order asc,
    c.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 24), 60));
$$;

create or replace function public.get_collection_detail(p_id_or_slug text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_coll record;
  v_items jsonb;
begin
  select
    c.*,
    p.display_name as owner_name,
    p.username     as owner_username,
    p.avatar_url   as owner_avatar,
    exists (
      select 1 from public.collection_saves cs
      where cs.collection_id = c.id and cs.user_id = v_uid
    ) as i_saved
  into v_coll
  from public.collections c
  left join public.profiles p on p.id = c.owner_id
  where (c.id::text = p_id_or_slug or c.slug = p_id_or_slug)
    and (c.is_public or c.owner_id = v_uid or coalesce(public.is_staff(), false))
  limit 1;

  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'collection_id', cb.collection_id,
    'book_id',       cb.book_id,
    'position',      cb.position,
    'volume_label',  cb.volume_label,
    'curator_note',  cb.curator_note,
    'added_at',      cb.added_at,
    'book', jsonb_build_object(
      'id',             b.id,
      'title',          b.title,
      'author',         b.author,
      'category',       b.category,
      'category_id',    b.category_id,
      'language',       b.language,
      'cover_url',      b.cover_url,
      'size_bytes',     b.size_bytes,
      'pages',          b.pages,
      'status',         b.status,
      'is_private',     b.is_private,
      'uploader_id',    b.uploader_id,
      'download_count', b.download_count,
      'view_count',     b.view_count,
      'like_count',     b.like_count,
      'rating_avg',     b.rating_avg,
      'rating_count',   b.rating_count,
      'is_featured',    b.is_featured,
      'created_at',     b.created_at
    )
  ) order by cb.position asc, cb.added_at asc), '[]'::jsonb)
  into v_items
  from public.collection_books cb
  join public.books b on b.id = cb.book_id
  where cb.collection_id = v_coll.id
    and (
      (b.status = 'approved' and not coalesce(b.is_private, false))
      or b.uploader_id = v_uid
      or coalesce(public.is_staff(), false)
    );

  return to_jsonb(v_coll) || jsonb_build_object('items', v_items);
end $$;

create or replace function public.toggle_collection_save(p_collection_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_saved boolean;
  v_count int;
begin
  if v_uid is null then
    raise exception 'লগইন করুন' using errcode = '28000';
  end if;
  if coalesce(public.is_banned(), false) then
    raise exception 'অ্যাকাউন্ট সীমিত' using errcode = '42501';
  end if;

  if exists (select 1 from public.collection_saves where user_id = v_uid and collection_id = p_collection_id) then
    delete from public.collection_saves where user_id = v_uid and collection_id = p_collection_id;
    v_saved := false;
  else
    insert into public.collection_saves (user_id, collection_id) values (v_uid, p_collection_id);
    v_saved := true;
  end if;

  select save_count into v_count from public.collections where id = p_collection_id;
  return jsonb_build_object('saved', v_saved, 'save_count', coalesce(v_count, 0));
end $$;

create or replace function public.reorder_collection_books(
  p_collection_id uuid,
  p_book_ids      uuid[]
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'লগইন করুন' using errcode = '28000';
  end if;

  select owner_id into v_owner from public.collections where id = p_collection_id;
  if v_owner is null or (v_owner <> v_uid and not coalesce(public.is_staff(), false)) then
    raise exception 'অনুমতি নেই' using errcode = '42501';
  end if;

  update public.collection_books cb
  set position = ord.idx
  from unnest(p_book_ids) with ordinality as ord(book_id, idx)
  where cb.collection_id = p_collection_id
    and cb.book_id = ord.book_id;
end $$;

create or replace function public.inc_collection_view(p_collection_id uuid)
returns void
language sql security definer set search_path = public as $$
  update public.collections
  set view_count = view_count + 1
  where id = p_collection_id and is_public = true;
$$;

-- Admin stats & moderation RPCs (aligned with AdminScreen AdminStats + legacy fields)
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'অনুমতি নেই' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_books',     (select count(*)::int from public.books),
    'approved_books',  (select count(*)::int from public.books where status = 'approved'),
    'pending_books',   (select count(*)::int from public.books where status = 'pending'),
    'total_users',     (select count(*)::int from public.profiles),
    'total_views',     (select coalesce(sum(view_count), 0)::bigint from public.books),
    'total_downloads', (select coalesce(sum(download_count), 0)::bigint from public.books),
    'total_reports',   (select count(*)::int from public.reports where status in ('open','reviewing')),
    'users',           (select count(*)::int from public.profiles),
    'banned_users',    (select count(*)::int from public.profiles where banned),
    'books_by_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (select status, count(*) c from public.books group by status) s),
    'open_reports',    (select count(*)::int from public.reports where status in ('open','reviewing')),
    'jobs_active',     (select count(*)::int from public.jobs where status in ('queued','running')),
    'jobs_failed_24h', (select count(*)::int from public.jobs where status = 'failed' and created_at > now() - interval '24 hours'),
    'uploads_24h',     (select count(*)::int from public.books where created_at > now() - interval '24 hours'),
    'top_downloads',   (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
                          select id, title, download_count from public.books where status = 'approved'
                          order by download_count desc limit 5
                        ) t)
  );
end $$;

create or replace function public.ban_user(target uuid, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  if target = auth.uid() then raise exception 'নিজেকে ব্যান করা যায় না'; end if;
  if (select role from public.profiles where id = target) = 'admin' then raise exception 'অ্যাডমিনকে ব্যান করা যায় না'; end if;
  update public.profiles
  set banned = true, banned_reason = left(reason, 500), banned_at = now(), banned_by = auth.uid()
  where id = target;
  if not found then raise exception 'ইউজার পাওয়া যায়নি'; end if;
end $$;

create or replace function public.unban_user(target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  update public.profiles
  set banned = false, banned_reason = null, banned_at = null, banned_by = null
  where id = target;
  if not found then raise exception 'ইউজার পাওয়া যায়নি'; end if;
end $$;

create or replace function public.set_user_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  if new_role not in ('user','moderator','admin') then raise exception 'ভুল role'; end if;
  if target = auth.uid() then raise exception 'নিজের role বদলানো যায় না'; end if;
  update public.profiles set role = new_role where id = target;
  if not found then raise exception 'ইউজার পাওয়া যায়নি'; end if;
end $$;

create or replace function public.maintenance() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  h int;
  n int;
  j int;
begin
  delete from public.history where created_at < now() - interval '365 days';
  get diagnostics h = row_count;
  delete from public.notifications where is_read and created_at < now() - interval '90 days';
  get diagnostics n = row_count;
  delete from public.jobs where status in ('done','failed') and created_at < now() - interval '30 days';
  get diagnostics j = row_count;
  return jsonb_build_object('history', h, 'notifications', n, 'jobs', j);
end $$;

-- ── 13. Comprehensive Row-Level Security (RLS) Across ALL 28 Tables ──────────
alter table public.profiles         enable row level security;
alter table public.site_settings    enable row level security;
alter table public.audit_log        enable row level security;
alter table public.categories       enable row level security;
alter table public.tags             enable row level security;
alter table public.books            enable row level security;
alter table public.book_tags        enable row level security;
alter table public.notifications    enable row level security;
alter table public.history          enable row level security;
alter table public.reading_progress enable row level security;
alter table public.book_likes       enable row level security;
alter table public.bookmarks        enable row level security;
alter table public.book_reviews     enable row level security;
alter table public.page_marks       enable row level security;
alter table public.authors          enable row level security;
alter table public.author_follows   enable row level security;
alter table public.creator_follows  enable row level security;
alter table public.book_requests    enable row level security;
alter table public.request_votes    enable row level security;
alter table public.collections      enable row level security;
alter table public.collection_books enable row level security;
alter table public.collection_saves enable row level security;
alter table public.reports          enable row level security;
alter table public.announcements    enable row level security;
alter table public.jobs             enable row level security;
alter table public.hf_accounts      enable row level security;
alter table public.file_tickets     enable row level security;
alter table public.embed_events     enable row level security;
alter table public.book_hot         enable row level security;

-- Drop existing policies across all managed public tables before recreating cleanly
do $$ declare r record; begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any (array[
        'profiles','site_settings','audit_log','categories','tags','books','book_tags',
        'notifications','history','reading_progress','book_likes','bookmarks','book_reviews','page_marks',
        'authors','author_follows','creator_follows','book_requests','request_votes',
        'collections','collection_books','collection_saves','reports','announcements','jobs',
        'hf_accounts','file_tickets','embed_events','book_hot'
      ])
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- Profiles
create policy profiles_select on public.profiles
  for select using (id = (select auth.uid()) or (select public.is_staff()));
create policy profiles_update_own on public.profiles
  for update
  using (id = (select auth.uid()) and not (select public.is_banned()))
  with check (id = (select auth.uid()));
create policy profiles_update_admin on public.profiles
  for update using ((select public.is_admin()));

-- Site settings & audit log
create policy settings_select on public.site_settings
  for select using (is_public or (select public.is_staff()));
create policy settings_admin on public.site_settings
  for all using ((select public.is_admin())) with check ((select public.is_admin()));

create policy audit_select on public.audit_log
  for select using ((select public.is_admin()));

-- Categories, tags, book_tags
create policy categories_select on public.categories
  for select using (is_active or (select public.is_staff()));
create policy categories_admin on public.categories
  for all using ((select public.is_admin())) with check ((select public.is_admin()));
create policy categories_insert_topic on public.categories
  for insert to authenticated with check (
    not (select public.is_banned())
    and kind = 'topic'
    and parent_id is null
    and is_active = true
  );

create policy tags_select on public.tags for select using (true);
create policy tags_staff on public.tags
  for all using ((select public.is_staff())) with check ((select public.is_staff()));

create policy book_tags_select on public.book_tags for select using (true);
create policy book_tags_staff on public.book_tags
  for all using ((select public.is_staff())) with check ((select public.is_staff()));

-- Books (private books hidden from non-owners/non-staff)
create policy books_select on public.books
  for select using (
    (status = 'approved' and not coalesce(is_private, false))
    or uploader_id = (select auth.uid())
    or (select public.is_staff())
  );
create policy books_insert_admin on public.books
  for insert with check ((select public.is_admin()));
create policy books_update_owner on public.books
  for update
  using (uploader_id = (select auth.uid()) and not (select public.is_banned()))
  with check (uploader_id = (select auth.uid()));
create policy books_update_staff on public.books
  for update using ((select public.is_staff()));
create policy books_delete_owner on public.books
  for delete using (uploader_id = (select auth.uid()) or (select public.is_admin()));

-- Notifications & history
create policy notif_select on public.notifications for select using (user_id = (select auth.uid()));
create policy notif_update on public.notifications for update
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notif_delete on public.notifications for delete using (user_id = (select auth.uid()));

create policy history_select on public.history
  for select using (user_id = (select auth.uid()) or (select public.is_staff()));
create policy history_delete on public.history
  for delete using (user_id = (select auth.uid()));

-- Reading progress (respects private book access)
create policy progress_select on public.reading_progress
  for select using (user_id = (select auth.uid()));
create policy progress_insert on public.reading_progress
  for insert with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'approved'
        and (not coalesce(b.is_private, false) or b.uploader_id = (select auth.uid()) or (select public.is_staff()))
    )
  );
create policy progress_update on public.reading_progress
  for update
  using (user_id = (select auth.uid()) and not (select public.is_banned()))
  with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'approved'
        and (not coalesce(b.is_private, false) or b.uploader_id = (select auth.uid()) or (select public.is_staff()))
    )
  );
create policy progress_delete on public.reading_progress
  for delete using (user_id = (select auth.uid()));

-- Likes & Bookmarks (respect private book access)
create policy likes_select on public.book_likes for select using (user_id = (select auth.uid()));
create policy likes_insert on public.book_likes
  for insert with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'approved'
        and (not coalesce(b.is_private, false) or b.uploader_id = (select auth.uid()))
    )
  );
create policy likes_delete on public.book_likes for delete using (user_id = (select auth.uid()));

create policy bm_select on public.bookmarks for select using (user_id = (select auth.uid()));
create policy bm_insert on public.bookmarks
  for insert with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'approved'
        and (not coalesce(b.is_private, false) or b.uploader_id = (select auth.uid()))
    )
  );
create policy bm_update on public.bookmarks
  for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy bm_delete on public.bookmarks for delete using (user_id = (select auth.uid()));

-- Page Marks (per-user PDF page bookmarks & normalized area highlights)
create policy pm_select on public.page_marks
  for select using (user_id = (select auth.uid()));
create policy pm_insert on public.page_marks
  for insert with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'approved'
        and (not coalesce(b.is_private, false) or b.uploader_id = (select auth.uid()) or (select public.is_staff()))
    )
  );
create policy pm_update on public.page_marks
  for update
  using (user_id = (select auth.uid()) and not (select public.is_banned()))
  with check (user_id = (select auth.uid()) and not (select public.is_banned()));
create policy pm_delete on public.page_marks
  for delete using (user_id = (select auth.uid()));

-- Book Reviews (hide reviews on private books from unauthorized users)
create policy reviews_select on public.book_reviews
  for select using (
    (
      status = 'visible'
      and exists (
        select 1 from public.books b
        where b.id = book_id
          and (
            (b.status = 'approved' and not coalesce(b.is_private, false))
            or b.uploader_id = (select auth.uid())
            or (select public.is_staff())
          )
      )
    )
    or user_id = (select auth.uid())
    or (select public.is_staff())
  );
create policy reviews_insert on public.book_reviews
  for insert with check (
    user_id = (select auth.uid())
    and status = 'visible'
    and not (select public.is_banned())
    and public.setting_bool('reviews_enabled', true)
    and exists (
      select 1 from public.books b
      where b.id = book_id and b.status = 'approved'
        and (not coalesce(b.is_private, false) or b.uploader_id = (select auth.uid()))
    )
  );
create policy reviews_update_own on public.book_reviews
  for update
  using (user_id = (select auth.uid()) and status = 'visible' and not (select public.is_banned()))
  with check (user_id = (select auth.uid()) and status = 'visible');
create policy reviews_update_staff on public.book_reviews
  for update using ((select public.is_staff()));
create policy reviews_delete on public.book_reviews
  for delete using (user_id = (select auth.uid()) or (select public.is_staff()));

-- Authors, Author Follows & Creator Follows
create policy authors_select on public.authors for select using (true);
create policy authors_insert on public.authors
  for insert to authenticated with check (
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
  for delete to authenticated using ((select public.is_staff()));

create policy author_follows_select on public.author_follows
  for select to authenticated using (user_id = (select auth.uid()));
create policy author_follows_insert on public.author_follows
  for insert to authenticated with check (user_id = (select auth.uid()) and not (select public.is_banned()));
create policy author_follows_update on public.author_follows
  for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_banned()))
  with check (user_id = (select auth.uid()));
create policy author_follows_delete on public.author_follows
  for delete to authenticated using (user_id = (select auth.uid()));

create policy creator_follows_select on public.creator_follows
  for select using (
    follower_id = (select auth.uid())
    or creator_id = (select auth.uid())
    or (select public.is_staff())
  );
create policy creator_follows_insert on public.creator_follows
  for insert to authenticated with check (
    follower_id = (select auth.uid())
    and follower_id <> creator_id
    and not (select public.is_banned())
    and exists (
      select 1 from public.profiles p
      where p.id = creator_id and not coalesce(p.banned, false)
    )
  );
create policy creator_follows_delete on public.creator_follows
  for delete to authenticated using (follower_id = (select auth.uid()));

-- Book Requests & Votes
create policy requests_select on public.book_requests
  for select using (status <> 'rejected' or requester_id = (select auth.uid()) or (select public.is_staff()));
create policy requests_insert on public.book_requests
  for insert to authenticated with check (requester_id = (select auth.uid()) and not (select public.is_banned()));
create policy requests_update on public.book_requests
  for update to authenticated
  using ((requester_id = (select auth.uid()) and status = 'open' and not (select public.is_banned())) or (select public.is_staff()))
  with check ((requester_id = (select auth.uid()) and not (select public.is_banned())) or (select public.is_staff()));
create policy requests_delete on public.book_requests
  for delete to authenticated using ((requester_id = (select auth.uid()) and status = 'open' and vote_count <= 1) or (select public.is_admin()));

create policy votes_select on public.request_votes
  for select to authenticated using (user_id = (select auth.uid()));
create policy votes_insert on public.request_votes
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and public.setting_bool('votes_enabled', true)
    and exists (select 1 from public.book_requests r where r.id = request_id and r.status = 'open')
  );
create policy votes_delete on public.request_votes
  for delete to authenticated using (user_id = (select auth.uid()));

-- Collections, Collection Books & Collection Saves
create policy coll_select on public.collections
  for select using (is_public or owner_id = (select auth.uid()) or (select public.is_staff()));
create policy coll_insert on public.collections
  for insert with check (owner_id = (select auth.uid()) and not (select public.is_banned()));
create policy coll_update on public.collections
  for update
  using ((owner_id = (select auth.uid()) and not (select public.is_banned())) or (select public.is_staff()))
  with check (owner_id = (select auth.uid()) or (select public.is_staff()));
create policy coll_delete on public.collections
  for delete using (owner_id = (select auth.uid()) or (select public.is_staff()));

create policy cb_select on public.collection_books
  for select using (
    exists (
      select 1 from public.collections c
      where c.id = collection_id
        and (c.is_public or c.owner_id = (select auth.uid()) or (select public.is_staff()))
    )
    and exists (
      select 1 from public.books b
      where b.id = book_id
        and (
          (b.status = 'approved' and not coalesce(b.is_private, false))
          or b.uploader_id = (select auth.uid())
          or (select public.is_staff())
        )
    )
  );
create policy cb_write on public.collection_books
  for all
  using (exists (
    select 1 from public.collections c
    where c.id = collection_id and (c.owner_id = (select auth.uid()) or (select public.is_staff()))
  ))
  with check (
    not (select public.is_banned())
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and (c.owner_id = (select auth.uid()) or (select public.is_staff()))
    )
  );

create policy cs_select on public.collection_saves
  for select using (user_id = (select auth.uid()));
create policy cs_insert on public.collection_saves
  for insert with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and (c.is_public or c.owner_id = (select auth.uid()))
    )
  );
create policy cs_delete on public.collection_saves
  for delete using (user_id = (select auth.uid()));

-- Reports, Announcements, Jobs
create policy reports_select on public.reports
  for select using (reporter_id = (select auth.uid()) or (select public.is_staff()));
create policy reports_insert on public.reports
  for insert with check (reporter_id = (select auth.uid()) and status = 'open' and not (select public.is_banned()));
create policy reports_update on public.reports
  for update using ((select public.is_staff()));
create policy reports_delete on public.reports
  for delete using ((select public.is_admin()));

create policy ann_select on public.announcements
  for select using (
    (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now()))
    or (select public.is_staff())
  );
create policy ann_admin on public.announcements
  for all using ((select public.is_admin())) with check ((select public.is_admin()));

create policy jobs_select on public.jobs
  for select using (user_id = (select auth.uid()) or (select public.is_staff()));

-- Worker internal tables: strictly service_role (no anon/authenticated write; token_enc & book_hot fully hidden)
create policy file_tickets_select on public.file_tickets
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_staff()));

create policy embed_events_staff_select on public.embed_events
  for select to authenticated using ((select public.is_staff()));

-- hf_accounts & book_hot intentionally have ZERO client policies (service_role bypasses RLS)

-- ── 14. Storage Buckets & Policies (covers + avatars) ────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('covers',  'covers',  true, 5242880, array['image/webp','image/jpeg','image/png','image/avif']),
  ('avatars', 'avatars', true, 2097152, array['image/webp','image/jpeg','image/png','image/avif'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_read   on storage.objects;
drop policy if exists avatars_insert on storage.objects;
drop policy if exists avatars_update on storage.objects;
drop policy if exists avatars_delete on storage.objects;

create policy avatars_read on storage.objects
  for select using (bucket_id in ('avatars', 'covers'));

create policy avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not (select public.is_banned())
  );

create policy avatars_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy avatars_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ── 15. Least-Privilege GRANT / REVOKE Audit ─────────────────────────────────
do $$ declare r record; begin
  for r in
    select c.oid::regclass as t
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r','v')
      and c.relname = any (array[
        'profiles','site_settings','audit_log','categories','tags','books','book_tags',
        'notifications','history','reading_progress','book_likes','bookmarks','book_reviews','page_marks',
        'authors','author_follows','creator_follows','book_requests','request_votes',
        'collections','collection_books','collection_saves','reports','announcements','jobs',
        'hf_accounts','file_tickets','embed_events','book_hot',
        'public_profiles','category_counts','category_tree','my_continue_reading','my_bookmarks','review_feed'
      ])
  loop
    execute format('revoke all on %s from anon', r.t);
    execute format('revoke truncate, references, trigger on %s from authenticated', r.t);
  end loop;
end $$;

-- Lock down Worker-only tables completely from client roles
revoke all on public.hf_accounts, public.book_hot, public.embed_events, public.file_tickets from anon, authenticated;
grant select on public.file_tickets, public.embed_events to authenticated;
grant all on public.hf_accounts, public.book_hot, public.embed_events, public.file_tickets to service_role;

-- Anon read-only catalog & safe public views
grant select on
  public.books, public.categories, public.tags, public.book_tags,
  public.announcements, public.site_settings, public.book_reviews,
  public.collections, public.collection_books, public.authors, public.book_requests,
  public.public_profiles, public.category_counts, public.category_tree, public.review_feed
  to anon;

-- Authenticated user privileges (further restricted by RLS & guard triggers)
grant select on
  public.public_profiles, public.category_counts, public.category_tree,
  public.my_continue_reading, public.my_bookmarks, public.review_feed,
  public.audit_log, public.jobs
  to authenticated;

grant select, insert, update on public.authors, public.profiles, public.site_settings to authenticated;
grant select, insert, update, delete on
  public.books, public.categories, public.tags, public.book_tags,
  public.notifications, public.history, public.reading_progress,
  public.book_likes, public.bookmarks, public.book_reviews, public.page_marks,
  public.author_follows, public.creator_follows,
  public.book_requests, public.request_votes,
  public.collections, public.collection_books, public.collection_saves,
  public.reports, public.announcements
  to authenticated;

-- Revoke public/client execute on all functions first, then grant explicitly
do $$ declare r record; begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array[
        'is_admin','is_staff','is_banned','setting_bool','audit','touch_updated_at',
        'handle_new_user','profiles_guard','profiles_audit',
        'categories_guard','books_sync_category','books_guard','books_after_status',
        'history_to_progress','trg_counter','reviews_guard',
        'authors_before_write','sync_author_stats_for_name','books_sync_author_stats',
        'book_requests_guard','book_requests_autovote','request_votes_cnt',
        'collections_limit','collections_before_write','collection_books_before_insert',
        'sync_collection_book_count','sync_collection_save_count','reports_guard',
        'category_descendants','search_books','trending_books','related_books','inc_book_counter',
        'autocomplete_authors','match_author_exact','search_authors_directory','get_top_topics','get_top_tags',
        'get_public_profile','get_creator_follow_state','get_author_follower_count',
        'top_requests','fulfill_request','reject_request',
        'get_public_collections','get_public_collections_by_owner','get_collection_detail',
        'toggle_collection_save','reorder_collection_books','inc_collection_view',
        'admin_stats','ban_user','unban_user','set_user_role','maintenance',
        'hf_usage_add','book_hit'
      ])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

grant execute on function
  public.is_admin(),
  public.is_staff(),
  public.is_banned(),
  public.setting_bool(text, boolean),
  public.category_descendants(bigint),
  public.search_books(text, text, text, text, text, int, int, bigint),
  public.trending_books(int, int),
  public.related_books(uuid, int),
  public.autocomplete_authors(text, int),
  public.match_author_exact(text),
  public.search_authors_directory(text, text, int, int),
  public.get_top_topics(int),
  public.get_top_tags(int),
  public.get_public_profile(text),
  public.get_creator_follow_state(uuid),
  public.get_author_follower_count(text),
  public.top_requests(text, text, bigint, int, int),
  public.get_public_collections(text, text, boolean, text, int, int),
  public.get_public_collections_by_owner(uuid, int),
  public.get_collection_detail(text),
  public.inc_collection_view(uuid)
  to anon, authenticated;

grant execute on function
  public.toggle_collection_save(uuid),
  public.reorder_collection_books(uuid, uuid[]),
  public.fulfill_request(uuid, uuid),
  public.reject_request(uuid, text),
  public.admin_stats(),
  public.ban_user(uuid, text),
  public.unban_user(uuid),
  public.set_user_role(uuid, text)
  to authenticated;

grant execute on function
  public.inc_book_counter(uuid, text),
  public.maintenance(),
  public.hf_usage_add(text, bigint),
  public.book_hit(uuid, int)
  to service_role;
