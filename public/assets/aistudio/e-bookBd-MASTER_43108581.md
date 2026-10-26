# e-bookBd — মাস্টার ফাইল (একটাই ফাইল, ধাপে ধাপে অনুসরণ করুন)

এই ফাইলে সবকিছু আছে: সেটআপের ধাপ, পুরো ডাটাবেজ SQL, Worker কোড, ফ্রন্টএন্ড বানানোর নির্দেশ ও AI-এর জন্য ডকুমেন্টেশন। **ধাপ ১ থেকে ৬ পর্যন্ত ক্রমে করুন, কোনো ধাপ বাদ দেবেন না বা এলোমেলো করবেন না।** প্রতিটা ধাপের শেষে "✔ ঠিক হয়েছে কিনা" অংশে মিলিয়ে নিন, না মিললে পরের ধাপে যাবেন না।

> **পরীক্ষার অবস্থা (সততার সাথে):** ডাটাবেজ SQL একটা আসল PostgreSQL-এ চালিয়ে পরীক্ষা করেছি (নতুন, দুইবার চালানো, আর "রিসেটের পর চালানো"), এবং অনুমতি (RLS), ভোটিং, ক্যাটাগরি, অনুমোদন, নোটিফিকেশন যাচাই করেছি। Worker-এর নতুন অংশ (অনুমোদন, ইভেন্ট, আপলোড-পূর্ব যাচাই) নকল সার্ভার দিয়ে পরীক্ষা করেছি। **পরীক্ষা করা যায়নি:** আসল Hugging Face-এ ফাইল আপলোড, আসল Supabase-এর ড্যাশবোর্ড ও Cloudflare ডিপ্লয়, ফ্রন্টএন্ড (এখনো বানানো হয়নি)। ওই জায়গায় এরর এলে এররের পুরো বার্তা আমাকে পাঠান।

## সূচিপত্র
- ধাপ ১ — Supabase প্রস্তুতি ও ডাটাবেজ বসানো
- ধাপ ২ — Hugging Face রিপো ও টোকেন
- ধাপ ৩ — Cloudflare Worker ডিপ্লয়
- ধাপ ৪ — ব্যাকএন্ড যাচাই
- ধাপ ৫ — ফ্রন্টএন্ড বানানো (AI দিয়ে, ৬টি মাইলস্টোনে)
- ধাপ ৬ — ফ্রন্টএন্ড চালু করা ও চূড়ান্ত সংযোগ
- অংশ ক — সমস্যা হলে
- অংশ খ — AI-এর জন্য (ডকুমেন্টেশন, UI নিয়ম, বিল্ড প্রম্পট, ডিজাইন)

---

## ধাপ ১ — Supabase প্রস্তুতি ও ডাটাবেজ বসানো

আপনার Supabase প্রজেক্ট (`msuetondmaoivismldpy`) ব্যবহার হবে। Worker কোডে এর URL ও anon key আগে থেকেই বসানো আছে, তাই আর কিছু বদলাতে হবে না।

### ১.১ ইমেল কনফার্মেশন বন্ধ
Supabase ড্যাশবোর্ড → **Authentication** → **Sign In / Providers** (বা **Providers**) → **Email** → **Confirm email** বন্ধ (off) করে **Save**।

### ১.২ পুরনো ডাটাবেজ মুছে পরিষ্কার করা
**সতর্কতা:** এতে `public` স্কিমার সব টেবিল ও ডেটা স্থায়ীভাবে মুছে যাবে। পুরনো ডেটা দরকার না হলেই চালান। লগইন-করা ইউজার (`auth.users`) মুছবে না।

Supabase → **SQL Editor** → **New query** → নিচেরটা পুরো কপি-পেস্ট করে **Run**:

````sql
drop schema if exists public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
````

### ১.৩ পুরো ডাটাবেজ SQL চালানো (একবারে, একটাই কোয়েরি)
**New query** খুলে নিচের পুরো ব্লক (প্রায় 1280 লাইন) কপি-পেস্ট করে **Run** চাপুন। এই ব্লকে তিনটা অংশ ক্রমানুসারে আছে: মূল স্কিমা → ক্যাটাগরি ট্রি ও ট্যাগ → বইয়ের চাহিদা ও ভোট। **ভাগ করে চালাবেন না।** পুরোটা আবার চালালেও ক্ষতি নেই।

````sql
-- ═══════════════════════════════════════════════════════════════════
-- e-bookBd — সম্পূর্ণ Supabase স্কিমা (সিকিউরিটি + নেভিগেশন + অ্যাডমিন)
-- Supabase → SQL Editor-এ পুরোটা একবারে চালান। আবার চালালেও সমস্যা নেই।
-- এটি extra.sql-এর সবকিছু ধারণ করে, তাই extra.sql আলাদা চালাতে হবে না।
-- ═══════════════════════════════════════════════════════════════════

create extension if not exists pg_trgm with schema extensions;

-- আগের (ভুল) books টেবিল থাকলে মুছে ফেলি; নতুন স্কিমার books-এ uploader_id থাকে
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='books' and column_name='user_id')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='books' and column_name='uploader_id') then
    drop table public.books cascade;
  end if;
end $$;

-- ═══════════ ১. প্রোফাইল ═══════════
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name  text check (char_length(display_name) <= 60),
  avatar_url    text,
  bio           text check (char_length(bio) <= 500),
  role          text not null default 'user' check (role in ('user','moderator','admin')),
  banned        boolean not null default false,
  banned_reason text,
  banned_at     timestamptz,
  banned_by     uuid references public.profiles(id) on delete set null,
  preferences   jsonb not null default '{}'::jsonb,   -- থিম, ফন্ট সাইজ, ভাষা ইত্যাদি
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- আগের স্কিমা থাকলে বাড়তি কলাম
alter table public.profiles
  add column if not exists role text not null default 'user',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists banned boolean not null default false,
  add column if not exists username text,
  add column if not exists display_name text,
  add column if not exists avatar_url text,
  add column if not exists bio text,
  add column if not exists banned_reason text,
  add column if not exists banned_at timestamptz,
  add column if not exists banned_by uuid,
  add column if not exists preferences jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();
do $$ begin
  alter table public.profiles drop constraint if exists profiles_role_check;
  alter table public.profiles add constraint profiles_role_check check (role in ('user','moderator','admin')) not valid;
exception when others then null; end $$;
create unique index if not exists profiles_username_uq on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_role_idx on public.profiles (role) where role <> 'user';

-- ═══════════ ২. সাইট সেটিংস (অ্যাডমিন নিয়ন্ত্রণ) ═══════════
create table if not exists public.site_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  is_public   boolean not null default false,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- ═══════════ ৩. অডিট লগ ═══════════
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

-- ═══════════ ৪. সহায়ক ফাংশন (RLS এগুলো ব্যবহার করে) ═══════════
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

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ═══════════ ৫. নতুন ইউজার → প্রোফাইল (role কখনো মেটাডেটা থেকে নয়) ═══════════
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.setting_bool('registration_open', true) then
    raise exception 'এখন নতুন রেজিস্ট্রেশন বন্ধ আছে' using errcode = 'P0001';
  end if;
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(nullif(new.raw_user_meta_data->>'full_name',''), nullif(new.raw_user_meta_data->>'name',''),
                  nullif(split_part(coalesce(new.email,''),'@',1),''), 'ব্যবহারকারী'), 60),
    new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- আগের ইউজারদের প্রোফাইল তৈরি
insert into public.profiles (id, display_name)
select u.id, left(coalesce(nullif(split_part(coalesce(u.email,''),'@',1),''), 'ব্যবহারকারী'), 60)
from auth.users u on conflict (id) do nothing;

-- role/ban বদলানো শুধু অ্যাডমিন (বা service_role/SQL Editor); বাকিরা শুধু নিজের তথ্য
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is not null and not public.is_admin() then
    if new.id is distinct from old.id or new.role is distinct from old.role
       or new.banned is distinct from old.banned or new.banned_reason is distinct from old.banned_reason
       or new.banned_at is distinct from old.banned_at or new.banned_by is distinct from old.banned_by then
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
    perform public.audit(case when new.banned then 'user.ban' else 'user.unban' end, 'user', new.id::text,
                         jsonb_build_object('reason', new.banned_reason));
  end if;
  return null;
end $$;
drop trigger if exists profiles_audit_trg on public.profiles;
create trigger profiles_audit_trg after update on public.profiles
  for each row execute function public.profiles_audit();

-- ═══════════ ৬. ক্যাটাগরি ও ট্যাগ ═══════════
create table if not exists public.categories (
  id          bigint generated always as identity primary key,
  name        text not null unique check (char_length(name) <= 80),   -- books.category-র সাথে মেলে
  slug        text unique,
  description text,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.categories add column if not exists slug text, add column if not exists description text, add column if not exists sort_order int not null default 0, add column if not exists is_active boolean not null default true, add column if not exists created_at timestamptz not null default now();
create table if not exists public.tags (
  id   bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9\-]{1,50}$'),
  name text not null check (char_length(name) <= 60)
);

-- ═══════════ ৭. বই ═══════════
create table if not exists public.books (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (char_length(title) between 1 and 500),
  author           text check (char_length(author) <= 300),
  category         text check (char_length(category) <= 120),
  description      text check (char_length(description) <= 10000),
  language         text not null default 'bn',
  pages            int check (pages is null or pages > 0),
  size_bytes       bigint check (size_bytes is null or size_bytes > 0),
  sha256           text unique check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  file_url         text,
  cover_url        text,
  source_type      text check (source_type in ('file','url','gdrive','manual')),
  status           text not null default 'pending' check (status in ('pending','approved','rejected','removed')),
  reject_reason    text,
  uploader_id      uuid references public.profiles(id) on delete set null,
  hf_repo          text,
  hf_path          text,
  rights_confirmed boolean not null default false,
  is_featured      boolean not null default false,
  featured_order   int,
  view_count       bigint not null default 0,
  download_count   bigint not null default 0,
  like_count       int not null default 0,
  bookmark_count   int not null default 0,
  rating_count     int not null default 0,
  rating_avg       numeric(3,2) not null default 0,
  moderated_by     uuid references public.profiles(id) on delete set null,
  moderated_at     timestamptz,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  search_vector    tsvector generated always as (
    to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(author,'') || ' ' || coalesce(category,'') || ' ' || coalesce(description,''))
  ) stored,
  constraint approved_needs_rights check (status <> 'approved' or rights_confirmed)
);
-- আগে থেকে books টেবিল থাকলে (পুরনো স্কিমা) যে কলাম নেই সেগুলো যোগ হবে
alter table public.books
  add column if not exists title text, add column if not exists author text, add column if not exists category text,
  add column if not exists description text, add column if not exists language text not null default 'bn',
  add column if not exists pages int, add column if not exists size_bytes bigint, add column if not exists sha256 text,
  add column if not exists file_url text, add column if not exists cover_url text, add column if not exists source_type text,
  add column if not exists status text not null default 'pending', add column if not exists reject_reason text,
  add column if not exists uploader_id uuid, add column if not exists hf_repo text, add column if not exists hf_path text,
  add column if not exists rights_confirmed boolean not null default false,
  add column if not exists is_featured boolean not null default false, add column if not exists featured_order int,
  add column if not exists view_count bigint not null default 0, add column if not exists download_count bigint not null default 0,
  add column if not exists like_count int not null default 0, add column if not exists bookmark_count int not null default 0,
  add column if not exists rating_count int not null default 0, add column if not exists rating_avg numeric(3,2) not null default 0,
  add column if not exists moderated_by uuid, add column if not exists moderated_at timestamptz,
  add column if not exists approved_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='books' and column_name='search_vector') then
    alter table public.books add column search_vector tsvector generated always as (
      to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(author,'') || ' ' || coalesce(category,'') || ' ' || coalesce(description,''))) stored;
  end if;
  -- পুরনো স্ট্যাটাস-চেক বদলে নতুনটি (শুধু নতুন লেখার ওপর প্রযোজ্য)
  alter table public.books drop constraint if exists books_status_check;
  alter table public.books add constraint books_status_check check (status in ('pending','approved','rejected','removed')) not valid;
  if not exists (select 1 from pg_constraint where conname='books_sha256_key' and conrelid='public.books'::regclass)
     and not exists (select 1 from pg_indexes where schemaname='public' and tablename='books' and indexdef ilike '%unique%(sha256)%') then
    create unique index books_sha256_uq on public.books (sha256);
  end if;
end $$;

-- ▼ সুরক্ষা: রেটিং কলাম নিশ্চিত করা + না থাকলে স্পষ্ট বার্তা
alter table public.books
  add column if not exists rating_count int not null default 0,
  add column if not exists rating_avg numeric(3,2) not null default 0;
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='books' and column_name='rating_avg') then
    raise exception 'public.books-এ rating_avg যোগ হয়নি। books-এর ধরন (relkind): %',
      (select c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relname='books');
  end if;
end $$;

create index if not exists books_status_created_idx on public.books (status, created_at desc);
create index if not exists books_category_idx       on public.books (category) where status = 'approved';
create index if not exists books_uploader_idx       on public.books (uploader_id);
create index if not exists books_downloads_idx      on public.books (download_count desc) where status = 'approved';
create index if not exists books_rating_idx         on public.books (rating_avg desc) where status = 'approved';
create index if not exists books_featured_idx       on public.books (featured_order) where is_featured and status = 'approved';
create index if not exists books_search_idx         on public.books using gin (search_vector);
create index if not exists books_title_trgm_idx     on public.books using gin (title extensions.gin_trgm_ops);
create index if not exists books_author_trgm_idx    on public.books using gin (author extensions.gin_trgm_ops);

create table if not exists public.book_tags (
  book_id uuid   not null references public.books(id) on delete cascade,
  tag_id  bigint not null references public.tags(id)  on delete cascade,
  primary key (book_id, tag_id)
);
create index if not exists book_tags_tag_idx on public.book_tags (tag_id);

-- বইয়ের সুরক্ষা: আপলোডার শুধু বর্ণনা বদলাতে পারে, মডারেটর শুধু মডারেশন-ফিল্ড,
-- আর "approved" করা শুধু Space-এর /admin/books/{id}/approve দিয়ে (ফাইল প্রাইভেট→পাবলিক সরে)
create or replace function public.books_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  base  text[] := array['title','author','category','description','language','updated_at','search_vector'];
  modr  text[] := array['status','reject_reason','is_featured','featured_order','moderated_by','moderated_at'];
  diff  jsonb;
begin
  if tg_op = 'INSERT' then return new; end if;
  new.updated_at := now();
  if actor is null or current_setting('app.bypass_guard', true) = '1' then return new; end if;

  if new.status = 'approved' and old.status is distinct from 'approved' then
    raise exception 'অনুমোদন করতে Space-এর /admin/books/{id}/approve ব্যবহার করুন' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.moderated_by := actor; new.moderated_at := now();
  end if;

  if public.is_admin() then return new; end if;
  diff := (to_jsonb(new) - base - modr) ;
  if public.is_staff() then
    if diff is distinct from (to_jsonb(old) - base - modr) then
      raise exception 'এই ফিল্ড বদলানোর অনুমতি নেই' using errcode = '42501';
    end if;
  else
    if (to_jsonb(new) - base) is distinct from (to_jsonb(old) - base) then
      raise exception 'আপনি শুধু শিরোনাম, লেখক, ক্যাটাগরি ও বিবরণ বদলাতে পারবেন' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists books_guard_trg on public.books;
create trigger books_guard_trg before insert or update on public.books
  for each row execute function public.books_guard();

-- স্ট্যাটাস বদলালে অডিট + আপলোডারকে নোটিফিকেশন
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
alter table public.notifications add column if not exists kind text not null default 'info', add column if not exists body text, add column if not exists link text, add column if not exists is_read boolean not null default false, add column if not exists created_at timestamptz not null default now();
create index if not exists notif_user_idx on public.notifications (user_id, is_read, created_at desc);

create or replace function public.books_after_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform public.audit('book.status', 'book', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status, 'reason', new.reject_reason, 'title', new.title));
    if new.uploader_id is not null then
      insert into public.notifications (user_id, kind, title, body, link)
      values (new.uploader_id, 'book_' || new.status,
        case new.status when 'approved' then 'আপনার বই অনুমোদিত হয়েছে'
                        when 'rejected' then 'আপনার বই গ্রহণ করা হয়নি'
                        when 'removed'  then 'আপনার বই সরানো হয়েছে'
                        else 'বইয়ের অবস্থা বদলেছে' end,
        left(new.title, 200) || coalesce(E'\nকারণ: ' || nullif(new.reject_reason, ''), ''),
        '/book/' || new.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists books_status_trg on public.books;
create trigger books_status_trg after update on public.books
  for each row execute function public.books_after_status();

-- ═══════════ ৮. ইউজারের কার্যক্রম (হিস্ট্রি, প্রগ্রেস, লাইক, বুকমার্ক, রিভিউ) ═══════════
create table if not exists public.history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    uuid not null references public.books(id)    on delete cascade,
  action     text not null check (action in ('view','download','read')),
  last_page  int check (last_page is null or last_page > 0),
  created_at timestamptz not null default now()
);
alter table public.history add column if not exists user_id uuid, add column if not exists book_id uuid, add column if not exists action text, add column if not exists last_page int, add column if not exists created_at timestamptz not null default now();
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

-- Space "read" ইভেন্ট লিখলেই পড়ার অগ্রগতি আপডেট
create or replace function public.history_to_progress() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.action = 'read' and new.last_page is not null then
    insert into public.reading_progress (user_id, book_id, last_page, updated_at)
    values (new.user_id, new.book_id, new.last_page, now())
    on conflict (user_id, book_id) do update set last_page = excluded.last_page, updated_at = now();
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

-- কাউন্টার (লাইক, বুকমার্ক, রেটিং) — ক্লায়েন্ট সরাসরি বদলাতে পারে না, তাই guard-এর ফ্ল্যাগ
create or replace function public.trg_counter() returns trigger
language plpgsql security definer set search_path = public as $$
declare bid uuid := coalesce(new.book_id, old.book_id);
begin
  perform set_config('app.bypass_guard', '1', true);
  if tg_table_name = 'book_likes' then
    update public.books set like_count = (select count(*) from public.book_likes where book_id = bid) where id = bid;
  elsif tg_table_name = 'bookmarks' then
    update public.books set bookmark_count = (select count(*) from public.bookmarks where book_id = bid) where id = bid;
  elsif tg_table_name = 'book_reviews' then
    update public.books b set rating_count = s.c, rating_avg = s.a
    from (select count(*)::int c, coalesce(round(avg(rating)::numeric, 2), 0) a
          from public.book_reviews where book_id = bid and status = 'visible') s
    where b.id = bid;
  end if;
  perform set_config('app.bypass_guard', '0', true);
  return null;
end $$;
drop trigger if exists likes_cnt_trg on public.book_likes;
create trigger likes_cnt_trg after insert or delete on public.book_likes for each row execute function public.trg_counter();
drop trigger if exists bm_cnt_trg on public.bookmarks;
create trigger bm_cnt_trg after insert or delete on public.bookmarks for each row execute function public.trg_counter();
drop trigger if exists rev_cnt_trg on public.book_reviews;
create trigger rev_cnt_trg after insert or update or delete on public.book_reviews for each row execute function public.trg_counter();

create or replace function public.reviews_guard() returns trigger language plpgsql as $$
begin
  new.book_id := old.book_id; new.user_id := old.user_id; new.updated_at := now();
  return new;
end $$;
drop trigger if exists reviews_guard_trg on public.book_reviews;
create trigger reviews_guard_trg before update on public.book_reviews for each row execute function public.reviews_guard();

-- ═══════════ ৯. কালেকশন (ইউজারের নিজস্ব তালিকা) ═══════════
create table if not exists public.collections (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 100),
  description text check (char_length(description) <= 500),
  is_public   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.collections add column if not exists description text, add column if not exists is_public boolean not null default false, add column if not exists updated_at timestamptz not null default now();
create index if not exists collections_owner_idx on public.collections (owner_id, created_at desc);
create index if not exists collections_public_idx on public.collections (created_at desc) where is_public;
drop trigger if exists collections_touch on public.collections;
create trigger collections_touch before update on public.collections for each row execute function public.touch_updated_at();

create table if not exists public.collection_books (
  collection_id uuid not null references public.collections(id) on delete cascade,
  book_id       uuid not null references public.books(id)       on delete cascade,
  position      int not null default 0,
  added_at      timestamptz not null default now(),
  primary key (collection_id, book_id)
);
create index if not exists cb_book_idx on public.collection_books (book_id);

create or replace function public.collections_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.collections where owner_id = new.owner_id) >= 100 then
    raise exception 'সর্বোচ্চ ১০০টি কালেকশন বানানো যায়' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists collections_limit_trg on public.collections;
create trigger collections_limit_trg before insert on public.collections for each row execute function public.collections_limit();

-- ═══════════ ১০. রিপোর্ট (কপিরাইট/অনুপযুক্ত কনটেন্ট) ═══════════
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
alter table public.reports add column if not exists details text, add column if not exists status text not null default 'open', add column if not exists handled_by uuid, add column if not exists handled_at timestamptz, add column if not exists resolution_note text;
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
  new.reporter_id := old.reporter_id; new.target_type := old.target_type; new.target_id := old.target_id;
  if new.status is distinct from old.status and new.status in ('resolved','dismissed') then
    new.handled_by := auth.uid(); new.handled_at := now();
    perform public.audit('report.' || new.status, 'report', new.id::text, jsonb_build_object('target', new.target_type, 'target_id', new.target_id));
  end if;
  return new;
end $$;
drop trigger if exists reports_guard_trg on public.reports;
create trigger reports_guard_trg before insert or update on public.reports for each row execute function public.reports_guard();

-- ═══════════ ১১. ঘোষণা ═══════════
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

-- ═══════════ ১২. জব (Space লেখে, ইউজার শুধু নিজেরটা দেখে) ═══════════
create table if not exists public.jobs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles(id) on delete cascade,
  kind       text not null,                                   -- file / url / gdrive / approve
  source     text,
  status     text not null default 'queued',                  -- queued / running / done / failed
  message    text,
  book_id    uuid references public.books(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.jobs add column if not exists source text, add column if not exists message text, add column if not exists book_id uuid, add column if not exists created_at timestamptz default now(), add column if not exists updated_at timestamptz default now();
create index if not exists jobs_user_idx   on public.jobs (user_id, created_at desc);
create index if not exists jobs_status_idx on public.jobs (status, updated_at);

-- ═══════════ ১৩. সেটিংস ও ক্যাটাগরির শুরুর মান ═══════════
insert into public.site_settings (key, value, description, is_public) values
  ('site_name',          '"e-bookBd"'::jsonb, 'সাইটের নাম', true),
  ('maintenance_mode',   'false'::jsonb,      'true হলে ফ্রন্টএন্ড রক্ষণাবেক্ষণ-পেজ দেখাবে', true),
  ('registration_open',  'true'::jsonb,       'false হলে নতুন সাইন-আপ ডাটাবেজই আটকে দেয়', true),
  ('uploads_enabled',    'true'::jsonb,       'ফ্রন্টএন্ডে আপলোড বোতাম দেখানো/লুকানো', true),
  ('reviews_enabled',    'true'::jsonb,       'রিভিউ চালু/বন্ধ', true),
  ('max_upload_mb',      '600'::jsonb,        'তথ্যের জন্য; আসল সীমা Space-এর MAX_UPLOAD_MB', true),
  ('daily_jobs_per_user','10'::jsonb,         'তথ্যের জন্য; আসল সীমা Space-এর DAILY_JOBS_PER_USER', false)
on conflict (key) do nothing;

insert into public.categories (name, slug, sort_order) values
  ('সাহিত্য','literature',1), ('উপন্যাস','novel',2), ('কবিতা','poetry',3), ('ধর্ম','religion',4),
  ('ইতিহাস','history',5), ('বিজ্ঞান','science',6), ('শিক্ষা','education',7), ('জীবনী','biography',8),
  ('সাধারণ জ্ঞান','general-knowledge',9), ('অন্যান্য','others',99)
on conflict do nothing;

-- ═══════════ ১৪. RLS চালু ═══════════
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
alter table public.collections      enable row level security;
alter table public.collection_books enable row level security;
alter table public.reports          enable row level security;
alter table public.announcements    enable row level security;
alter table public.jobs             enable row level security;

-- শুধু এই স্কিমার টেবিলগুলোর পুরনো নীতি মুছে নতুন বসাই (আপনার অন্য টেবিলে হাত পড়ে না)
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename = any (array['profiles','site_settings','audit_log','categories','tags','books',
             'book_tags','notifications','history','reading_progress','book_likes','bookmarks','book_reviews','collections',
             'collection_books','reports','announcements','jobs']) loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- প্রোফাইল
create policy profiles_select on public.profiles for select using (id = (select auth.uid()) or (select public.is_staff()));
create policy profiles_update_own on public.profiles for update
  using (id = (select auth.uid()) and not (select public.is_banned())) with check (id = (select auth.uid()));
create policy profiles_update_admin on public.profiles for update using ((select public.is_admin()));

-- সেটিংস
create policy settings_select on public.site_settings for select using (is_public or (select public.is_staff()));
create policy settings_admin  on public.site_settings for all using ((select public.is_admin())) with check ((select public.is_admin()));

-- অডিট (শুধু অ্যাডমিন পড়বে; লেখা শুধু audit() ফাংশন)
create policy audit_select on public.audit_log for select using ((select public.is_admin()));

-- ক্যাটাগরি / ট্যাগ
create policy categories_select on public.categories for select using (is_active or (select public.is_staff()));
create policy categories_admin  on public.categories for all using ((select public.is_admin())) with check ((select public.is_admin()));
create policy tags_select on public.tags for select using (true);
create policy tags_staff  on public.tags for all using ((select public.is_staff())) with check ((select public.is_staff()));
create policy book_tags_select on public.book_tags for select using (true);
create policy book_tags_staff  on public.book_tags for all using ((select public.is_staff())) with check ((select public.is_staff()));

-- বই
create policy books_select on public.books for select
  using (status = 'approved' or uploader_id = (select auth.uid()) or (select public.is_staff()));
create policy books_insert_admin on public.books for insert with check ((select public.is_admin()));
create policy books_update_owner on public.books for update
  using (uploader_id = (select auth.uid()) and not (select public.is_banned()))
  with check (uploader_id = (select auth.uid()));
create policy books_update_staff on public.books for update using ((select public.is_staff()));
create policy books_delete_admin on public.books for delete using ((select public.is_admin()));

-- নোটিফিকেশন
create policy notif_select on public.notifications for select using (user_id = (select auth.uid()));
create policy notif_update on public.notifications for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notif_delete on public.notifications for delete using (user_id = (select auth.uid()));

-- হিস্ট্রি (লেখে শুধু Space; ইউজার নিজেরটা দেখে ও মুছতে পারে)
create policy history_select on public.history for select using (user_id = (select auth.uid()) or (select public.is_staff()));
create policy history_delete on public.history for delete using (user_id = (select auth.uid()));

-- পড়ার অগ্রগতি
create policy progress_all on public.reading_progress for all
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and not (select public.is_banned()));

-- লাইক / বুকমার্ক
create policy likes_select on public.book_likes for select using (user_id = (select auth.uid()));
create policy likes_insert on public.book_likes for insert with check (
  user_id = (select auth.uid()) and not (select public.is_banned())
  and exists (select 1 from public.books b where b.id = book_id and b.status = 'approved'));
create policy likes_delete on public.book_likes for delete using (user_id = (select auth.uid()));

create policy bm_select on public.bookmarks for select using (user_id = (select auth.uid()));
create policy bm_insert on public.bookmarks for insert with check (
  user_id = (select auth.uid()) and not (select public.is_banned())
  and exists (select 1 from public.books b where b.id = book_id and b.status = 'approved'));
create policy bm_update on public.bookmarks for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy bm_delete on public.bookmarks for delete using (user_id = (select auth.uid()));

-- রিভিউ
create policy reviews_select on public.book_reviews for select
  using (status = 'visible' or user_id = (select auth.uid()) or (select public.is_staff()));
create policy reviews_insert on public.book_reviews for insert with check (
  user_id = (select auth.uid()) and status = 'visible' and not (select public.is_banned())
  and public.setting_bool('reviews_enabled', true)
  and exists (select 1 from public.books b where b.id = book_id and b.status = 'approved'));
create policy reviews_update_own on public.book_reviews for update
  using (user_id = (select auth.uid()) and status = 'visible' and not (select public.is_banned()))
  with check (user_id = (select auth.uid()) and status = 'visible');
create policy reviews_update_staff on public.book_reviews for update using ((select public.is_staff()));
create policy reviews_delete on public.book_reviews for delete using (user_id = (select auth.uid()) or (select public.is_staff()));

-- কালেকশন
create policy coll_select on public.collections for select using (is_public or owner_id = (select auth.uid()) or (select public.is_staff()));
create policy coll_insert on public.collections for insert with check (owner_id = (select auth.uid()) and not (select public.is_banned()));
create policy coll_update on public.collections for update
  using (owner_id = (select auth.uid()) and not (select public.is_banned())) with check (owner_id = (select auth.uid()));
create policy coll_delete on public.collections for delete using (owner_id = (select auth.uid()) or (select public.is_staff()));

create policy cb_select on public.collection_books for select using (exists (
  select 1 from public.collections c where c.id = collection_id
    and (c.is_public or c.owner_id = (select auth.uid()) or (select public.is_staff()))));
create policy cb_write on public.collection_books for all
  using (exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid())))
  with check (not (select public.is_banned())
    and exists (select 1 from public.collections c where c.id = collection_id and c.owner_id = (select auth.uid())));

-- রিপোর্ট
create policy reports_select on public.reports for select using (reporter_id = (select auth.uid()) or (select public.is_staff()));
create policy reports_insert on public.reports for insert with check (
  reporter_id = (select auth.uid()) and status = 'open' and not (select public.is_banned()));
create policy reports_update on public.reports for update using ((select public.is_staff()));
create policy reports_delete on public.reports for delete using ((select public.is_admin()));

-- ঘোষণা
create policy ann_select on public.announcements for select using (
  (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now()))
  or (select public.is_staff()));
create policy ann_admin on public.announcements for all using ((select public.is_admin())) with check ((select public.is_admin()));

-- জব
create policy jobs_select on public.jobs for select using (user_id = (select auth.uid()) or (select public.is_staff()));

-- ═══════════ ১৫. ভিউ ═══════════
create or replace view public.public_profiles as
  select id, display_name, avatar_url, created_at from public.profiles;

create or replace view public.category_counts as
  select c.name, c.slug, c.sort_order, count(b.id)::int as book_count
  from public.categories c
  left join public.books b on b.category = c.name and b.status = 'approved'
  where c.is_active
  group by c.id order by c.sort_order, c.name;

create or replace view public.my_continue_reading with (security_invoker = true) as
  select rp.book_id, rp.last_page, rp.updated_at, b.title, b.author, b.cover_url, b.pages, b.file_url
  from public.reading_progress rp join public.books b on b.id = rp.book_id
  where rp.user_id = auth.uid() and b.status = 'approved'
  order by rp.updated_at desc;

create or replace view public.my_bookmarks with (security_invoker = true) as
  select bm.book_id, bm.note, bm.created_at, b.title, b.author, b.cover_url
  from public.bookmarks bm join public.books b on b.id = bm.book_id
  where bm.user_id = auth.uid() and b.status = 'approved'
  order by bm.created_at desc;

create or replace view public.review_feed as
  select r.id, r.book_id, r.rating, r.body, r.created_at, r.user_id, p.display_name, p.avatar_url
  from public.book_reviews r left join public.profiles p on p.id = r.user_id
  where r.status = 'visible';

-- ═══════════ ১৬. নেভিগেশন ফাংশন (সার্চ, ট্রেন্ডিং, সম্পর্কিত বই) ═══════════
create or replace function public.search_books(
  p_q text default null, p_category text default null, p_language text default null, p_tag text default null,
  p_sort text default 'newest', p_limit int default 20, p_offset int default 0)
returns setof public.books language plpgsql stable set search_path = public as $$
declare q text := nullif(btrim(p_q), ''); pat text; tsq tsquery;
begin
  if q is not null then
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    tsq := websearch_to_tsquery('simple', q);
  end if;
  return query
  select b.* from public.books b
  where b.status = 'approved'
    and (p_category is null or b.category = p_category)
    and (p_language is null or b.language = p_language)
    and (p_tag is null or exists (select 1 from public.book_tags bt join public.tags t on t.id = bt.tag_id
                                   where bt.book_id = b.id and t.slug = p_tag))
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
returns setof public.books language sql stable security definer set search_path = public as $$
  select b.* from public.books b
  join (select book_id, count(*) c from public.history
        where created_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
        group by book_id) h on h.book_id = b.id
  where b.status = 'approved'
  order by h.c desc, b.download_count desc
  limit least(greatest(p_limit, 1), 100);
$$;

create or replace function public.related_books(p_book uuid, p_limit int default 10)
returns setof public.books language sql stable security definer set search_path = public as $$
  select b.* from public.books b
  where b.status = 'approved' and b.id <> p_book
    and (b.category = (select category from public.books where id = p_book and status = 'approved')
         or exists (select 1 from public.book_tags x join public.book_tags y on y.tag_id = x.tag_id
                    where x.book_id = p_book and y.book_id = b.id))
  order by b.download_count desc, b.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

-- কাউন্টার (শুধু Space ডাকতে পারে)
create or replace function public.inc_book_counter(bid uuid, col text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if col not in ('view_count', 'download_count') then raise exception 'bad column'; end if;
  execute format('update public.books set %I = %I + 1 where id = $1', col, col) using bid;
end $$;

-- ═══════════ ১৭. অ্যাডমিন ফাংশন ═══════════
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users',           (select count(*) from public.profiles),
    'banned_users',    (select count(*) from public.profiles where banned),
    'books_by_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (select status, count(*) c from public.books group by status) s),
    'open_reports',    (select count(*) from public.reports where status in ('open','reviewing')),
    'jobs_active',     (select count(*) from public.jobs where status in ('queued','running')),
    'jobs_failed_24h', (select count(*) from public.jobs where status = 'failed' and created_at > now() - interval '24 hours'),
    'uploads_24h',     (select count(*) from public.books where created_at > now() - interval '24 hours'),
    'total_views',     (select coalesce(sum(view_count), 0) from public.books),
    'total_downloads', (select coalesce(sum(download_count), 0) from public.books),
    'top_downloads',   (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
                          select id, title, download_count from public.books where status = 'approved'
                          order by download_count desc limit 5) t));
end $$;

create or replace function public.ban_user(target uuid, reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  if target = auth.uid() then raise exception 'নিজেকে ব্যান করা যায় না'; end if;
  if (select role from public.profiles where id = target) = 'admin' then raise exception 'অ্যাডমিনকে ব্যান করা যায় না'; end if;
  update public.profiles set banned = true, banned_reason = left(reason, 500), banned_at = now(), banned_by = auth.uid() where id = target;
  if not found then raise exception 'ইউজার পাওয়া যায়নি'; end if;
end $$;

create or replace function public.unban_user(target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'অনুমতি নেই' using errcode = '42501'; end if;
  update public.profiles set banned = false, banned_reason = null, banned_at = null, banned_by = null where id = target;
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

-- ঐচ্ছিক রক্ষণাবেক্ষণ (Space বা pg_cron থেকে): পুরনো হিস্ট্রি/নোটিফিকেশন/জব পরিষ্কার
create or replace function public.maintenance() returns jsonb
language plpgsql security definer set search_path = public as $$
declare h int; n int; j int;
begin
  delete from public.history where created_at < now() - interval '365 days';       get diagnostics h = row_count;
  delete from public.notifications where is_read and created_at < now() - interval '90 days'; get diagnostics n = row_count;
  delete from public.jobs where status in ('done','failed') and created_at < now() - interval '30 days'; get diagnostics j = row_count;
  return jsonb_build_object('history', h, 'notifications', n, 'jobs', j);
end $$;

-- ═══════════ ১৮. স্টোরেজ (কভার ও অ্যাভাটার) ═══════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('covers',  'covers',  true, 5242880, array['image/webp','image/jpeg','image/png']),
  ('avatars', 'avatars', true, 2097152, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_read   on storage.objects;
drop policy if exists avatars_insert on storage.objects;
drop policy if exists avatars_update on storage.objects;
drop policy if exists avatars_delete on storage.objects;
create policy avatars_read   on storage.objects for select using (bucket_id = 'avatars');
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and not (select public.is_banned()));
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- covers: লেখা শুধু service_role (Space); কোনো ক্লায়েন্ট-নীতি নেই

-- ═══════════ ১৯. অনুমতি (grants) — সবচেয়ে কঠোর ভিত্তি ═══════════
do $$ declare r record; begin
  for r in select c.oid::regclass as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r','v') and c.relname = any (array['profiles','site_settings','audit_log',
             'categories','tags','books','book_tags','notifications','history','reading_progress','book_likes','bookmarks','book_reviews',
             'collections','collection_books','reports','announcements','jobs','public_profiles','category_counts','my_continue_reading',
             'my_bookmarks','review_feed']) loop
    execute format('revoke all on %s from anon', r.t);
    execute format('revoke truncate, references, trigger on %s from authenticated', r.t);
  end loop;
end $$;
grant select on public.books, public.categories, public.tags, public.book_tags, public.announcements,
                public.site_settings, public.book_reviews, public.collections, public.collection_books,
                public.public_profiles, public.category_counts, public.review_feed to anon;
grant select on public.public_profiles, public.category_counts, public.review_feed to authenticated;

do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any (array['is_admin','is_staff','is_banned','setting_bool','audit','touch_updated_at',
             'handle_new_user','profiles_guard','profiles_audit','books_guard','books_after_status','history_to_progress','trg_counter',
             'reviews_guard','collections_limit','reports_guard','search_books','trending_books','related_books','inc_book_counter',
             'admin_stats','ban_user','unban_user','set_user_role','maintenance']) loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;
grant execute on function public.is_admin(), public.is_staff(), public.is_banned(), public.setting_bool(text, boolean)
  to anon, authenticated;                                  -- RLS নীতি এগুলো চালায়
grant execute on function public.search_books(text, text, text, text, text, int, int),
                          public.trending_books(int, int), public.related_books(uuid, int) to anon, authenticated;
grant execute on function public.admin_stats(), public.ban_user(uuid, text), public.unban_user(uuid),
                          public.set_user_role(uuid, text) to authenticated;
grant execute on function public.inc_book_counter(uuid, text), public.maintenance() to service_role;

-- ═══ শেষ ═══ কেবল নিজেকে অ্যাডমিন বানানো বাকি (নিচের লাইনে আপনার user id বসিয়ে চালান):
-- update public.profiles set role = 'admin' where id = 'আপনার-user-id';
-- ═══════════════════════════════════════════════════════════════════
-- e-bookBd — ক্যাটাগরি আপগ্রেড: শ্রেণি → স্তর (ট্রি) + বিষয়/টপিক ট্যাগ
-- (এই অংশ মূল স্কিমার পরেই চলে; পুরো ফাইল আবার চালালেও শেষ অবস্থা একই থাকে।)
-- ═══════════════════════════════════════════════════════════════════

-- ১. ক্যাটাগরি এখন ট্রি (সর্বোচ্চ ৪ স্তর); একই নাম ভিন্ন প্যারেন্টের নিচে থাকতে পারবে
alter table public.categories
  add column if not exists parent_id bigint references public.categories(id) on delete restrict,
  add column if not exists kind text not null default 'general';
alter table public.categories drop constraint if exists categories_name_key;
alter table public.categories drop constraint if exists categories_kind_check;
alter table public.categories add constraint categories_kind_check
  check (kind in ('general','level','admission','exam','topic'));
create unique index if not exists categories_parent_name_uq on public.categories (coalesce(parent_id, 0), name);
create index if not exists categories_parent_idx on public.categories (parent_id);

create or replace function public.categories_guard() returns trigger language plpgsql as $$
declare d int := 1; p bigint := new.parent_id;
begin
  while p is not null loop
    if new.id is not null and p = new.id then raise exception 'ক্যাটাগরি নিজের নিচে বসানো যায় না'; end if;
    select parent_id into p from public.categories where id = p;
    d := d + 1;
    if d > 4 then raise exception 'ক্যাটাগরি সর্বোচ্চ ৪ স্তর হতে পারে'; end if;
  end loop;
  return new;
end $$;
drop trigger if exists categories_guard_trg on public.categories;
create trigger categories_guard_trg before insert or update on public.categories
  for each row execute function public.categories_guard();

-- ২. ট্যাগে ধরন (বিষয়, টপিক, পরীক্ষা) — একটি বইয়ে একাধিক ট্যাগ বসে
alter table public.tags add column if not exists kind text not null default 'general';
alter table public.tags drop constraint if exists tags_kind_check;
alter table public.tags add constraint tags_kind_check check (kind in ('general','subject','topic','exam'));

-- ৩. বইয়ে category_id (টেক্সট category নাম স্বয়ংক্রিয়ভাবে মিলে থাকে)
alter table public.books add column if not exists category_id bigint references public.categories(id) on delete set null;
create index if not exists books_category_id_idx on public.books (category_id) where status = 'approved';
update public.books b set category_id = c.id
  from public.categories c where b.category_id is null and c.parent_id is null and c.name = b.category;

create or replace function public.books_sync_category() returns trigger language plpgsql as $$
begin
  if new.category_id is not null then
    select name into new.category from public.categories where id = new.category_id;
  end if;
  return new;
end $$;
drop trigger if exists books_sync_category_trg on public.books;
create trigger books_sync_category_trg before insert or update on public.books
  for each row execute function public.books_sync_category();

-- আপলোডার ও স্টাফ category_id বদলাতে পারে (গার্ডের অনুমোদিত তালিকায় যোগ)
create or replace function public.books_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  base  text[] := array['title','author','category','category_id','description','language','updated_at','search_vector'];
  modr  text[] := array['status','reject_reason','is_featured','featured_order','moderated_by','moderated_at'];
  diff  jsonb;
begin
  if tg_op = 'INSERT' then return new; end if;
  new.updated_at := now();
  if actor is null or current_setting('app.bypass_guard', true) = '1' then return new; end if;

  if new.status = 'approved' and old.status is distinct from 'approved' then
    raise exception 'অনুমোদন করতে Space-এর /admin/books/{id}/approve ব্যবহার করুন' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.moderated_by := actor; new.moderated_at := now();
  end if;

  if public.is_admin() then return new; end if;
  diff := (to_jsonb(new) - base - modr) ;
  if public.is_staff() then
    if diff is distinct from (to_jsonb(old) - base - modr) then
      raise exception 'এই ফিল্ড বদলানোর অনুমতি নেই' using errcode = '42501';
    end if;
  else
    if (to_jsonb(new) - base) is distinct from (to_jsonb(old) - base) then
      raise exception 'আপনি শুধু শিরোনাম, লেখক, ক্যাটাগরি ও বিবরণ বদলাতে পারবেন' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- ৪. সাব-ক্যাটাগরিসহ খোঁজা
create or replace function public.category_descendants(cid bigint) returns setof bigint
language sql stable set search_path = public as $$
  with recursive t as (
    select id from public.categories where id = cid
    union all
    select c.id from public.categories c join t on c.parent_id = t.id)
  select id from t;
$$;

drop function if exists public.search_books(text, text, text, text, text, int, int);
create or replace function public.search_books(
  p_q text default null, p_category text default null, p_language text default null, p_tag text default null,
  p_sort text default 'newest', p_limit int default 20, p_offset int default 0,
  p_category_id bigint default null)
returns setof public.books language plpgsql stable set search_path = public as $$
declare q text := nullif(btrim(p_q), ''); pat text; tsq tsquery;
begin
  if q is not null then
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    tsq := websearch_to_tsquery('simple', q);
  end if;
  return query
  select b.* from public.books b
  where b.status = 'approved'
    and (p_category is null or b.category = p_category)
    and (p_category_id is null or b.category_id in (select public.category_descendants(p_category_id)))
    and (p_language is null or b.language = p_language)
    and (p_tag is null or exists (select 1 from public.book_tags bt join public.tags t on t.id = bt.tag_id
                                   where bt.book_id = b.id and t.slug = p_tag))
    and (q is null or b.search_vector @@ tsq or b.title ilike pat or b.author ilike pat)
  order by
    case when p_sort = 'popular'   then b.view_count end desc nulls last,
    case when p_sort = 'downloads' then b.download_count end desc nulls last,
    case when p_sort = 'rating'    then b.rating_avg end desc nulls last,
    case when p_sort = 'relevance' and q is not null then ts_rank(b.search_vector, tsq) end desc nulls last,
    b.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

create or replace view public.category_tree as
with recursive d as (
  select id as root, id from public.categories where is_active
  union all
  select d.root, c.id from d join public.categories c on c.parent_id = d.id where c.is_active)
select c.id, c.parent_id, c.name, c.slug, c.kind, c.sort_order,
       (select count(*) from public.books b
         where b.status = 'approved' and b.category_id in (select id from d where d.root = c.id))::int as book_count
from public.categories c where c.is_active
order by c.sort_order, c.name;

revoke all on function public.search_books(text, text, text, text, text, int, int, bigint) from public, anon, authenticated;
revoke all on function public.books_guard(), public.books_sync_category(), public.categories_guard() from public, anon, authenticated;
grant execute on function public.search_books(text, text, text, text, text, int, int, bigint),
                          public.category_descendants(bigint) to anon, authenticated;
revoke all on public.category_tree from anon;
grant select on public.category_tree to anon, authenticated;

-- ৫. শুরুর ক্যাটাগরি (শেলফ) — পরে অ্যাডমিন প্যানেল/Table Editor থেকে বদলানো যাবে
insert into public.categories (name, slug, kind, sort_order) values
  ('শ্রেণিভিত্তিক বই', 'class-books', 'level', 10),
  ('ভর্তি প্রস্তুতি', 'admission', 'admission', 20),
  ('চাকরি ও প্রতিযোগিতা', 'job-prep', 'exam', 30)
on conflict do nothing;

insert into public.categories (name, slug, kind, parent_id, sort_order)
select v.name, v.slug, v.kind, p.id, v.ord
from (values
  ('প্রাথমিক (১ম–৫ম)',                     'class-primary',          'level',     'class-books', 1),
  ('৬ষ্ঠ–৮ম শ্রেণি',                        'class-6-8',              'level',     'class-books', 2),
  ('নবম–দশম (এসএসসি)',                     'class-9-10',             'level',     'class-books', 3),
  ('একাদশ–দ্বাদশ (এইচএসসি)',               'class-11-12',            'level',     'class-books', 4),
  ('অনার্স / বিশ্ববিদ্যালয়',               'university',             'level',     'class-books', 5),
  ('মেডিকেল ভর্তি',                         'admission-medical',      'admission', 'admission',   1),
  ('ইঞ্জিনিয়ারিং ভর্তি',                    'admission-engineering',  'admission', 'admission',   2),
  ('বিশ্ববিদ্যালয় ভর্তি',                   'admission-university',   'admission', 'admission',   3),
  ('গুচ্ছ ভর্তি',                           'admission-guccho',       'admission', 'admission',   4),
  ('বিসিএস',                                'bcs',                    'exam',      'job-prep',    1),
  ('ব্যাংক চাকরি',                          'bank-job',               'exam',      'job-prep',    2),
  ('প্রাথমিক শিক্ষক নিয়োগ',                 'primary-teacher',        'exam',      'job-prep',    3)
) as v(name, slug, kind, parent_slug, ord)
join public.categories p on p.slug = v.parent_slug
on conflict do nothing;

-- বিষয় ও টপিক ট্যাগ (slug ইংরেজিতে, নাম বাংলায়)
insert into public.tags (slug, name, kind) values
  ('bangla','বাংলা','subject'), ('english','ইংরেজি','subject'), ('math','গণিত','subject'),
  ('physics','পদার্থবিজ্ঞান','subject'), ('chemistry','রসায়ন','subject'), ('biology','জীববিজ্ঞান','subject'),
  ('ict','তথ্য ও যোগাযোগ প্রযুক্তি','subject'), ('history','ইতিহাস','subject'), ('geography','ভূগোল','subject'),
  ('general-knowledge','সাধারণ জ্ঞান','subject'), ('higher-math','উচ্চতর গণিত','subject'),
  ('question-bank','প্রশ্নব্যাংক','topic'), ('textbook','পাঠ্যবই','topic'), ('guide','গাইড বই','topic'),
  ('suggestion','সাজেশন','topic'), ('model-test','মডেল টেস্ট','topic'), ('previous-questions','আগের বছরের প্রশ্ন','topic')
on conflict (slug) do nothing;
-- ═══════════════════════════════════════════════════════════════════
-- e-bookBd — বইয়ের চাহিদা ও ভোট সিস্টেম
-- (উপরের দুই অংশের পরে চলে)
-- ═══════════════════════════════════════════════════════════════════

-- ১. টেবিল
create table if not exists public.book_requests (
  id                uuid primary key default gen_random_uuid(),
  requester_id      uuid not null references public.profiles(id) on delete cascade,
  title             text not null check (char_length(title) between 2 and 200),
  author            text check (author is null or char_length(author) <= 100),
  category_id       bigint references public.categories(id) on delete set null,
  note              text check (note is null or char_length(note) <= 500),
  status            text not null default 'open' check (status in ('open','fulfilled','rejected')),
  reject_reason     text check (reject_reason is null or char_length(reject_reason) <= 500),
  fulfilled_book_id uuid references public.books(id) on delete set null,
  vote_count        int  not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists requests_rank_idx on public.book_requests (status, vote_count desc, created_at desc);
create index if not exists requests_cat_idx  on public.book_requests (category_id);
create index if not exists requests_user_idx on public.book_requests (requester_id, created_at desc);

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

-- ২. সেটিংস (অ্যাডমিন চালু/বন্ধ করতে পারবে)
insert into public.site_settings (key, value, description, is_public) values
  ('requests_enabled', 'true'::jsonb, 'নতুন বইয়ের চাহিদা নেওয়া চালু/বন্ধ', true),
  ('votes_enabled',    'true'::jsonb, 'চাহিদায় ভোট দেওয়া চালু/বন্ধ', true)
on conflict (key) do nothing;

-- ৩. গার্ড: সীমা, ডুপ্লিকেট রোধ, কে কী বদলাতে পারে
create or replace function public.book_requests_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if actor is not null and not public.is_staff() then
      new.requester_id := actor;
      new.status := 'open'; new.vote_count := 0; new.fulfilled_book_id := null; new.reject_reason := null;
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

  -- UPDATE
  if pg_trigger_depth() > 1 then return new; end if;            -- ভোট-কাউন্টার ট্রিগার থেকে
  new.requester_id := old.requester_id;
  new.vote_count   := old.vote_count;
  if actor is null or public.is_staff() then return new; end if; -- অ্যাডমিন/মডারেটর/সার্ভিস
  new.status := old.status; new.reject_reason := old.reject_reason; new.fulfilled_book_id := old.fulfilled_book_id;
  return new;
end $$;
drop trigger if exists book_requests_guard_trg on public.book_requests;
create trigger book_requests_guard_trg before insert or update on public.book_requests
  for each row execute function public.book_requests_guard();

-- নতুন চাহিদায় অনুরোধকারীর নিজের ভোট স্বয়ংক্রিয়ভাবে বসে
create or replace function public.book_requests_autovote() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.request_votes (user_id, request_id) values (new.requester_id, new.id) on conflict do nothing;
  return null;
end $$;
drop trigger if exists book_requests_autovote_trg on public.book_requests;
create trigger book_requests_autovote_trg after insert on public.book_requests
  for each row execute function public.book_requests_autovote();

-- ভোট গণনা
create or replace function public.request_votes_cnt() returns trigger
language plpgsql security definer set search_path = public as $$
declare rid uuid := coalesce(new.request_id, old.request_id);
begin
  update public.book_requests
     set vote_count = (select count(*) from public.request_votes where request_id = rid)
   where id = rid;
  return null;
end $$;
drop trigger if exists request_votes_cnt_trg on public.request_votes;
create trigger request_votes_cnt_trg after insert or delete on public.request_votes
  for each row execute function public.request_votes_cnt();

-- ৪. RLS
alter table public.book_requests enable row level security;
alter table public.request_votes enable row level security;

drop policy if exists requests_select on public.book_requests;
create policy requests_select on public.book_requests for select using (
  status <> 'rejected' or requester_id = (select auth.uid()) or public.is_staff());
drop policy if exists requests_insert on public.book_requests;
create policy requests_insert on public.book_requests for insert to authenticated with check (
  requester_id = (select auth.uid()) and not public.is_banned());
drop policy if exists requests_update on public.book_requests;
create policy requests_update on public.book_requests for update to authenticated
  using ((requester_id = (select auth.uid()) and status = 'open' and not public.is_banned()) or public.is_staff())
  with check ((requester_id = (select auth.uid()) and not public.is_banned()) or public.is_staff());
drop policy if exists requests_delete on public.book_requests;
create policy requests_delete on public.book_requests for delete to authenticated using (
  (requester_id = (select auth.uid()) and status = 'open' and vote_count <= 1) or public.is_admin());

drop policy if exists votes_select on public.request_votes;
create policy votes_select on public.request_votes for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists votes_insert on public.request_votes;
create policy votes_insert on public.request_votes for insert to authenticated with check (
  user_id = (select auth.uid()) and not public.is_banned() and public.setting_bool('votes_enabled', true)
  and exists (select 1 from public.book_requests r where r.id = request_id and r.status = 'open'));
drop policy if exists votes_delete on public.request_votes;
create policy votes_delete on public.request_votes for delete to authenticated using (user_id = (select auth.uid()));

-- ৫. ফাংশন: সবচেয়ে বেশি ভোট পাওয়া চাহিদা (শীর্ষে) — i_voted দিয়ে "আমি ভোট দিয়েছি" দেখানো যায়
create or replace function public.top_requests(
  p_status text default 'open', p_sort text default 'votes', p_category_id bigint default null,
  p_limit int default 20, p_offset int default 0)
returns table (id uuid, title text, author text, note text, category_id bigint, category_name text, status text,
               vote_count int, fulfilled_book_id uuid, created_at timestamptz, requester_name text, i_voted boolean)
language sql stable set search_path = public as $$
  select r.id, r.title, r.author, r.note, r.category_id, c.name, r.status, r.vote_count, r.fulfilled_book_id,
         r.created_at, pp.display_name,
         exists (select 1 from public.request_votes v where v.request_id = r.id and v.user_id = auth.uid())
  from public.book_requests r
  left join public.categories c on c.id = r.category_id
  left join public.public_profiles pp on pp.id = r.requester_id
  where r.status = case when p_status in ('open','fulfilled') then p_status else 'open' end
    and (p_category_id is null or r.category_id in (select public.category_descendants(p_category_id)))
  order by case when p_sort = 'new' then null else r.vote_count end desc nulls last, r.created_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

-- ৬. স্টাফ: চাহিদা পূরণ (বই যোগ হলে) ও প্রত্যাখ্যান — ভোটাররা নোটিফিকেশন পায়
create or replace function public.fulfill_request(p_request uuid, p_book uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.book_requests; b public.books;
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
declare r public.book_requests;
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

-- ৭. অনুমতি
revoke all on public.book_requests, public.request_votes from anon;
revoke truncate, references, trigger on public.book_requests, public.request_votes from authenticated;
grant select on public.book_requests to anon, authenticated;

revoke all on function public.book_requests_guard(), public.book_requests_autovote(), public.request_votes_cnt(),
  public.top_requests(text, text, bigint, int, int), public.fulfill_request(uuid, uuid), public.reject_request(uuid, text)
  from public, anon, authenticated;
grant execute on function public.top_requests(text, text, bigint, int, int) to anon, authenticated;
grant execute on function public.fulfill_request(uuid, uuid), public.reject_request(uuid, text) to authenticated;
````

### ১.৪ সাইন আপ করে নিজেকে অ্যাডমিন বানানো
১. নিজের সাইটের সাইন-আপ এখনো নেই, তাই Supabase → **Authentication** → **Users** → **Add user** → **Create new user** দিয়ে ইমেল `sb2127061@gmail.com` ও একটা পাসওয়ার্ড দিন। (**Auto Confirm User** টিক দিন।)
২. SQL Editor-এ চালান:

````sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'sb2127061@gmail.com');

select u.email, p.role
from public.profiles p join auth.users u on u.id = p.id
where u.email = 'sb2127061@gmail.com';
````

### ১.৫ API কী সংগ্রহ (পরের ধাপে লাগবে)
**Project Settings** → **API**: `service_role` কী কপি করে নিরাপদ জায়গায় রাখুন। **এটা কাউকে দেবেন না, চ্যাটে পেস্ট করবেন না, ফ্রন্টএন্ডে দেবেন না।**

### ✔ ঠিক হয়েছে কিনা
SQL Editor-এ চালান:

````sql
select
  (select count(*) from pg_tables where schemaname = 'public')                      as tables,
  (select count(*) from public.categories)                                          as categories,
  (select count(*) from public.tags)                                                as tags,
  (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity) as tables_without_rls,
  (select count(*) from storage.buckets where id in ('avatars','covers'))           as buckets;
````

প্রত্যাশিত ফল: `tables = 20`, `categories = 25`, `tags = 17`, `tables_without_rls = 0`, `buckets = 2`। আর ১.৪-এর শেষ কোয়েরিতে `role = admin` দেখাতে হবে।

---

## ধাপ ২ — Hugging Face রিপো ও টোকেন

১. huggingface.co-তে লগইন করে **New → Dataset** বানান। নাম `e-bookBd`, মালিক `mdmahbub2024` (Worker কোডে `HF_REPO` এটাই লেখা)। **Public** রাখুন। অন্য নাম নিলে ধাপ ৩-এ `HF_REPO` বদলাতে হবে।
২. **Settings** → **Access Tokens** → **New token** → ধরন **Write** (বা ফাইন-গ্রেইনে ওই রিপোতে write অনুমতি)। টোকেন কপি করে রাখুন, এটাই `HF_TOKEN`। **এটাও গোপন।**

✔ ঠিক হয়েছে কিনা: `https://huggingface.co/datasets/mdmahbub2024/e-bookBd` ব্রাউজারে খুললে রিপো দেখা যাবে (লগআউট অবস্থায়ও)।

---

## ধাপ ৩ — Cloudflare Worker ডিপ্লয়

১. dash.cloudflare.com → **Workers & Pages** → **Create** → **Create Worker** → নাম `pdfgate` (বা যা খুশি) → **Deploy**।
২. **Edit code** চাপুন, ডিফল্ট কোড মুছে নিচের পুরো কোড পেস্ট করুন, **Deploy** চাপুন।

````javascript
// pdfgate (Cloudflare Worker) — ব্রাউজার PDF সরাসরি Hugging Face-এ আপলোড করে;
// Worker শুধু লগইন যাচাই + অনুমতি (প্রি-সাইনড URL) দেয় + আপলোডের পর PDF/সাইজ যাচাই করে।
// কোনো সার্ভার-স্টেট নেই: সেশন একটি সই-করা টোকেন।
// আপলোড সফল হলে Supabase-এর books টেবিলে "pending" এন্ট্রি তৈরি হয়; অ্যাডমিন/মডারেটর /admin/approve দিয়ে অনুমোদন দেয়।
// Secrets: HF_TOKEN, SIGN_KEY, SUPABASE_SERVICE_KEY (service_role কী — কখনো ফ্রন্টএন্ডে বা এই ফাইলে নয়)

// ───────── এখানে নিজের মান বসাও (গোপন নয় এমন জিনিস) ─────────
// HF_TOKEN ও SIGN_KEY কখনো এই ফাইলে লিখবে না; Cloudflare-এ Secret হিসেবে দেবে।
const DEFAULTS = {
  HF_REPO: "mdmahbub2024/e-bookBd",                       // পাবলিক dataset repo
  ALLOW_ANON: "false",                           // "true" করলে লগইন ছাড়া আপলোড চলে (শুধু টেস্টে)
  ALLOWED_ORIGINS: "*",                          // টেস্টে সব চলবে; চালু করার সময় নিজের সাইটের ঠিকানা দাও
  SUPABASE_URL: "https://msuetondmaoivismldpy.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1zdWV0b25kbWFvaXZpc21sZHB5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5MTgwODMsImV4cCI6MjEwODQ5NDA4M30.WfZtHf2N6mV7uGnXQIVWRbSjK4jEcgPN_z_TrNgMpWo",                        // anon (public) কী — গোপন নয়
};

const LFS = "application/vnd.git-lfs+json";
const HEX64 = /^[0-9a-f]{64}$/;
const enc = new TextEncoder();

class HttpError extends Error {
  constructor(code, detail) { super(detail); this.code = code; this.detail = detail; }
}
const J = (code, body, h = {}) =>
  new Response(JSON.stringify(body), { status: code, headers: { "Content-Type": "application/json", ...h } });

// ───────── কনফিগ ─────────
function conf(env) {
  return {
    ep: (env.HF_ENDPOINT || "https://huggingface.co").replace(/\/+$/, ""),
    repo: env.HF_REPO,
    token: env.HF_TOKEN,
    maxBytes: (parseInt(env.MAX_UPLOAD_MB) || 1024) * 1024 * 1024,
    strictEOF: (env.STRICT_EOF || "true").toLowerCase() === "true",
    origins: (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
    allowAnon: (env.ALLOW_ANON || "false").toLowerCase() === "true",
    sessionSec: 3 * 3600,
  };
}

// ───────── টোকেন (HMAC-SHA256) ─────────
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const hmacKey = (secret, usage) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage);

async function sign(env, payload) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env.SIGN_KEY, ["sign"]), enc.encode(body));
  return body + "." + b64u(sig);
}
async function unsign(env, tok) {
  const [body, sig] = String(tok || "").split(".");
  if (!body || !sig) throw new HttpError(400, "সেশন টোকেন ভুল");
  let ok = false;
  try { ok = await crypto.subtle.verify("HMAC", await hmacKey(env.SIGN_KEY, ["verify"]), unb64u(sig), enc.encode(body)); } catch {}
  if (!ok) throw new HttpError(400, "সেশন টোকেন ভুল");
  const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
  if (Date.now() / 1000 > p.exp) throw new HttpError(410, "সেশনের মেয়াদ শেষ, আবার শুরু করুন");
  return p;
}

// ───────── লগইন (Supabase) ─────────
async function authUser(req, env, c) {
  // টেস্ট মোড: ALLOW_ANON=true হলে Bearer টোকেন ছাড়া অনুরোধ "anon" হিসেবে চলবে (চালুর আগে বন্ধ করুন)
  if (c.allowAnon && !(req.headers.get("Authorization") || "").startsWith("Bearer ")) return "anon";
  if (!env.SUPABASE_URL) {
    if (c.allowAnon) return "anon";
    throw new HttpError(500, "সার্ভার কনফিগ অসম্পূর্ণ (SUPABASE_URL)");
  }
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new HttpError(401, "লগইন করুন");
  const r = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/auth/v1/user", {
    headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY || "" },
  });
  if (!r.ok) throw new HttpError(401, "লগইন মেয়াদোত্তীর্ণ বা ভুল");
  const u = await r.json();
  if (!u.id) throw new HttpError(401, "লগইন ভুল");
  return u.id;
}


// ───────── Supabase REST (service_role — RLS পেরিয়ে লেখে, তাই শুধু Worker-এ) ─────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function sb(env, path, init = {}) {
  const key = env.SUPABASE_SERVICE_KEY;
  return fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/" + path, {
    ...init,
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(init.headers || {}) },
  });
}
async function sbGet(env, path) {
  const r = await sb(env, path);
  if (!r.ok) throw new Error(`Supabase ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
async function findBySha(env, oid) {
  const rows = await sbGet(env, `books?sha256=eq.${oid}&select=id,status&limit=1`);
  return rows[0] || null;
}
async function insertBook(env, c, s, total) {
  const row = {
    title: s.meta.title || s.name.replace(/\.pdf$/i, ""),
    author: s.meta.author || null,
    category: s.cname || s.meta.category || null,
    category_id: s.cid || null,
    description: s.meta.description || null,
    size_bytes: total,
    sha256: s.oid,
    file_url: `${c.ep}/datasets/${c.repo}/resolve/main/${s.path}`,
    source_type: "file",
    status: "pending",
    uploader_id: s.uid === "anon" ? null : s.uid,
    hf_repo: c.repo,
    hf_path: s.path,
    rights_confirmed: true,
  };
  const r = await sb(env, "books", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) });
  if (r.status === 409) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");
  if (!r.ok) throw new Error(`Supabase insert ${r.status} ${(await r.text()).slice(0, 300)}`);
  const book = (await r.json())[0];
  if (s.tids && s.tids.length) {
    const tr = await sb(env, "book_tags", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(s.tids.map((t) => ({ book_id: book.id, tag_id: t }))) });
    if (!tr.ok) console.log("ট্যাগ বসেনি", await tr.text());
  }
  return book;
}

// ───────── HF ─────────
async function hfFetch(c, url, init = {}, auth = true) {
  const headers = { ...(init.headers || {}) };
  if (auth) headers.Authorization = "Bearer " + c.token;
  return fetch(url, { ...init, headers });
}
async function hfJSON(c, url, body, headers, auth = true) {
  const r = await hfFetch(c, url, { method: "POST", headers: { "Content-Type": LFS, Accept: LFS, ...headers }, body: JSON.stringify(body) }, auth);
  if (!r.ok) throw new Error(`HF ${r.status} ${(await r.text()).slice(0, 300)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function lfsBatch(c, oid, size) {
  const out = await hfJSON(c, `${c.ep}/datasets/${c.repo}.git/info/lfs/objects/batch`, {
    operation: "upload", transfers: ["basic", "multipart"], objects: [{ oid, size }], hash_algo: "sha256", ref: { name: "main" },
  });
  const o = out && out.objects && out.objects[0];
  if (!o) throw new Error("HF LFS: খালি রেসপন্স");
  if (o.error) throw new Error(`HF LFS: ${o.error.code} ${o.error.message}`);
  return o;
}

function planFrom(o, size) {
  const up = o.actions && o.actions.upload;
  if (!up) return { plan: { mode: "exists" }, multi: false, completeHref: null };
  const h = up.header || {};
  if (h.chunk_size !== undefined) {
    const chunk = parseInt(h.chunk_size);
    if (!(chunk > 0)) throw new Error("HF LFS: chunk_size ভুল");
    const urls = Object.keys(h).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => String(h[k]));
    const need = Math.ceil(size / chunk);
    if (urls.length < need) throw new Error("HF LFS: পার্টের সংখ্যা অপর্যাপ্ত");
    return { plan: { mode: "multi", chunk, urls: urls.slice(0, need) }, multi: true, completeHref: up.href };
  }
  const headers = {};
  for (const [k, v] of Object.entries(h)) headers[k] = String(v);
  return { plan: { mode: "single", url: up.href, headers }, multi: false, completeHref: null };
}

async function lfsFinish(c, s, etags) {
  if (s.multi) {
    const parts = etags.map((etag, i) => ({ partNumber: i + 1, etag }));
    await hfJSON(c, s.completeHref, { oid: s.oid, parts }, {}, false);
  }
  if (s.verify) await hfJSON(c, s.verify.href, { oid: s.oid, size: s.size }, s.verify.header || {}, false);
}

// HF-এর একই branch-এ একসাথে কমিট করলে সংঘর্ষ হতে পারে, তাই কয়েকবার চেষ্টা
async function commitOps(c, msg, ...ops) {
  const body = [{ key: "header", value: { summary: msg, description: "" } }, ...ops].map((o) => JSON.stringify(o)).join("\n") + "\n";
  let last;
  for (let i = 0; i < 6; i++) {
    const r = await hfFetch(c, `${c.ep}/api/datasets/${c.repo}/commit/main`, { method: "POST", headers: { "Content-Type": "application/x-ndjson" }, body });
    if (r.ok) { await r.arrayBuffer(); return; }
    last = `HF commit ${r.status} ${(await r.text()).slice(0, 200)}`;
    if (![409, 412, 429, 500, 502, 503].includes(r.status)) break;
    await new Promise((res) => setTimeout(res, 400 * 2 ** i + Math.random() * 300));
  }
  throw new Error(last);
}
const commitLFS = (c, path, oid, size) => commitOps(c, "add " + path, { key: "lfsFile", value: { path, algo: "sha256", oid, size } });
const deleteFile = (c, path) => commitOps(c, "remove " + path, { key: "deletedFile", value: { path } });

async function readUpTo(resp, n) { // সার্ভার Range না মানলে যেন পুরো ফাইল না নামে
  const reader = resp.body.getReader();
  const chunks = []; let got = 0;
  while (got < n) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
  }
  reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(got, n)); let o = 0;
  for (const ch of chunks) { const part = ch.subarray(0, out.length - o); out.set(part, o); o += part.length; if (o >= out.length) break; }
  return out;
}

async function peek(c, path) {
  const url = `${c.ep}/datasets/${c.repo}/resolve/main/${path}`;
  const get = async (rng) => {
    const r = await hfFetch(c, url, { headers: { Range: rng } });
    if (r.status !== 200 && r.status !== 206) throw new Error(`HF peek ${r.status}`);
    return { r, b: await readUpTo(r, 1024) };
  };
  const { r, b: head } = await get("bytes=0-1023");
  let total = 0;
  const cr = r.headers.get("Content-Range");
  if (r.status === 206 && cr && cr.includes("/")) total = parseInt(cr.split("/").pop());
  else total = parseInt(r.headers.get("Content-Length") || "0");
  if (!(total > 0)) throw new Error("সাইজ জানা যায়নি");
  if (total <= 1024) return { head, tail: head, total };
  const t = await get("bytes=-1024");
  return { head, tail: t.r.status === 206 ? t.b : null, total };
}

// ───────── যাচাই ─────────
const has = (buf, str) => { const n = enc.encode(str); outer: for (let i = 0; i + n.length <= buf.length; i++) { for (let j = 0; j < n.length; j++) if (buf[i + j] !== n[j]) continue outer; return true; } return false; };
function validatePDF(head, tail, strictEOF) {
  if (!has(head.subarray(0, 1024), "%PDF-")) return "এটি PDF ফাইল নয়";
  if (strictEOF && tail && !has(tail, "%%EOF")) return "PDF অসম্পূর্ণ বা নষ্ট (শেষ অংশ পাওয়া যায়নি)";
  return null;
}
const validName = (n) => typeof n === "string" && n.length > 4 && n.length <= 255 && n.toLowerCase().endsWith(".pdf");
const clip = (s, n) => Array.from(String(s ?? "").trim()).slice(0, n).join("");
const randId = () => b64u(crypto.getRandomValues(new Uint8Array(12))).replace(/[-_]/g, "x");

// ───────── হ্যান্ডলার ─────────
async function readJSON(req) {
  const t = await req.text();
  if (t.length > 65536) throw new HttpError(413, "অনুরোধ বড়");
  let v; try { v = JSON.parse(t); } catch { throw new HttpError(400, "অনুরোধ ভুল"); }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "অনুরোধ ভুল");
  return v;
}

async function uploadInit(req, env, c) {
  const uid = await authUser(req, env, c);
  const b = await readJSON(req);
  const size = b.size;
  if (!validName(b.name)) throw new HttpError(400, "শুধু .pdf ফাইল গ্রহণযোগ্য");
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "ফাইল খালি বা সাইজ ভুল");
  if (size > c.maxBytes) throw new HttpError(413, `ফাইল সর্বোচ্চ ${Math.floor(c.maxBytes / 1048576)} MB পর্যন্ত`);
  const oid = String(b.sha256 || "").toLowerCase();
  if (!HEX64.test(oid)) throw new HttpError(400, "sha256 ভুল");
  if (b.head) { // ক্লায়েন্টের প্রথম বাইট দিয়ে দ্রুত বাতিল; চূড়ান্ত যাচাই আপলোডের পর
    let hb; try { hb = Uint8Array.from(atob(b.head), (ch) => ch.charCodeAt(0)); } catch { hb = new Uint8Array(); }
    if (validatePDF(hb, null, false)) throw new HttpError(415, "এটি PDF ফাইল নয়");
  }
  if (b.rights_confirmed !== true) throw new HttpError(400, "আপলোডের অধিকার/কপিরাইট নিশ্চিত করতে হবে");
  if (await findBySha(env, oid)) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");
  // ক্যাটাগরি (ঐচ্ছিক): category_id দিলে ডাটাবেজে আছে ও সক্রিয় কিনা দেখা হয়
  let cid = null, cname = null;
  if (b.category_id !== undefined && b.category_id !== null) {
    if (!Number.isInteger(b.category_id) || b.category_id <= 0) throw new HttpError(400, "category_id ভুল");
    const [cat] = await sbGet(env, `categories?id=eq.${b.category_id}&is_active=eq.true&select=id,name&limit=1`);
    if (!cat) throw new HttpError(400, "ক্যাটাগরি পাওয়া যায়নি");
    cid = cat.id; cname = cat.name;
  }
  // ট্যাগ (ঐচ্ছিক, সর্বোচ্চ ৫টি)
  let tids = [];
  if (b.tag_ids !== undefined && b.tag_ids !== null) {
    if (!Array.isArray(b.tag_ids) || b.tag_ids.length > 5 || !b.tag_ids.every((n) => Number.isInteger(n) && n > 0)) throw new HttpError(400, "tag_ids ভুল (সর্বোচ্চ ৫টি)");
    tids = [...new Set(b.tag_ids)];
    if (tids.length) {
      const found = await sbGet(env, `tags?id=in.(${tids.join(",")})&select=id`);
      if (found.length !== tids.length) throw new HttpError(400, "কোনো ট্যাগ পাওয়া যায়নি");
    }
  }
  // স্প্যাম রোধ: ইমেল ভেরিফিকেশন বন্ধ থাকলেও একজনের পেন্ডিং বই সীমিত (স্টাফ বাদে)
  if (uid !== "anon") {
    const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`);
    if (me && me.banned) throw new HttpError(403, "আপনার অ্যাকাউন্ট নিষিদ্ধ");
    if (!me || !["admin", "moderator"].includes(me.role)) {
      const maxPending = parseInt(env.MAX_PENDING) || 10;
      const pend = await sbGet(env, `books?uploader_id=eq.${uid}&status=eq.pending&select=id&limit=${maxPending}`);
      if (pend.length >= maxPending) throw new HttpError(429, `অনুমোদনের অপেক্ষায় ${maxPending}টি বই আছে; অনুমোদন হলে আবার আপলোড করুন`);
    }
  }
  const o = await lfsBatch(c, oid, size);
  const { plan, multi, completeHref } = planFrom(o, size);
  const id = randId();
  const session = {
    uid, oid, size, multi, completeHref, parts: plan.urls ? plan.urls.length : 0,
    verify: o.actions && o.actions.verify ? { href: o.actions.verify.href, header: o.actions.verify.header || {} } : null,
    cid, cname, tids, path: `pdf/${id}.pdf`, name: clip(b.name, 255),
    meta: { title: clip(b.title, 200), author: clip(b.author, 100), category: clip(b.category, 50), description: clip(b.description, 1000) },
    exp: Math.floor(Date.now() / 1000) + c.sessionSec,
  };
  return J(200, { token: await sign(env, session), plan });
}

async function uploadComplete(req, env, c) {
  const uid = await authUser(req, env, c);
  const b = await readJSON(req);
  const s = await unsign(env, b.token);
  if (s.uid !== uid) throw new HttpError(403, "এই সেশন আপনার নয়");
  const etags = Array.isArray(b.etags) ? b.etags.map(String) : [];
  if (s.multi && etags.length !== s.parts) throw new HttpError(400, "পার্টের ETag সংখ্যা মেলেনি");

  await lfsFinish(c, s, etags);
  await commitLFS(c, s.path, s.oid, s.size);
  const { head, tail, total } = await peek(c, s.path);
  let bad = null;
  if (total !== s.size) bad = "সাইজ মেলেনি, আপলোড অসম্পূর্ণ";
  else bad = validatePDF(head, tail, c.strictEOF);
  if (bad) {
    try { await deleteFile(c, s.path); } catch (e) { console.log("খারাপ ফাইল মোছা যায়নি", s.path, String(e)); }
    throw new HttpError(422, bad);
  }
  let book;
  try { book = await insertBook(env, c, s, total); }
  catch (e) {
    try { await deleteFile(c, s.path); } catch (e2) { console.log("রোলব্যাকে ফাইল মোছা যায়নি", s.path, String(e2)); }
    throw e;
  }
  return J(200, { ok: true, book_id: book.id, status: book.status, repo: c.repo, path: s.path, size: total, sha256: s.oid, name: s.name, meta: s.meta,
    url: book.file_url });
}

// পাঠক-ইভেন্ট: view / download / read → history (ট্রেন্ডিং, পড়ার অগ্রগতি) + কাউন্টার
async function bookEvent(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const b = await readJSON(req);
  if (!UUID.test(String(b.book_id || ""))) throw new HttpError(400, "book_id ভুল");
  if (!["view", "download", "read"].includes(b.action)) throw new HttpError(400, "action ভুল");
  const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=banned&limit=1`);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  const [bk] = await sbGet(env, `books?id=eq.${b.book_id}&status=eq.approved&select=id&limit=1`);
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  let page = null;
  if (b.action === "read") {
    page = b.last_page;
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(400, "last_page ভুল");
  }
  // একই ইউজারের একই বই ১ ঘণ্টায় একবারের বেশি view/download গোনা হবে না
  let count = false;
  if (b.action !== "read") {
    const since = encodeURIComponent(new Date(Date.now() - 3600 * 1000).toISOString());
    const dup = await sbGet(env, `history?user_id=eq.${uid}&book_id=eq.${b.book_id}&action=eq.${b.action}&created_at=gt.${since}&select=id&limit=1`);
    count = dup.length === 0;
  }
  const r = await sb(env, "history", { method: "POST", body: JSON.stringify({ user_id: uid, book_id: b.book_id, action: b.action, last_page: page }) });
  if (!r.ok) throw new Error(`Supabase history ${r.status} ${(await r.text()).slice(0, 200)}`);
  if (count) {
    const col = b.action === "view" ? "view_count" : "download_count";
    const rr = await sb(env, "rpc/inc_book_counter", { method: "POST", body: JSON.stringify({ bid: b.book_id, col }) });
    if (!rr.ok) console.log("কাউন্টার বাড়েনি", await rr.text());
  }
  return J(200, { ok: true });
}

// অ্যাডমিন/মডারেটর: অনুমোদন বা প্রত্যাখ্যান
async function moderate(req, env, c, action) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`);
  if (!me || me.banned || !["admin", "moderator"].includes(me.role)) throw new HttpError(403, "অনুমতি নেই");
  const b = await readJSON(req);
  if (!UUID.test(String(b.book_id || ""))) throw new HttpError(400, "book_id ভুল");
  const [bk] = await sbGet(env, `books?id=eq.${b.book_id}&select=id,status&limit=1`);
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  const now = new Date().toISOString();
  let patch;
  if (action === "approve") {
    patch = { status: "approved", reject_reason: null, approved_at: now, moderated_by: uid, moderated_at: now };
  } else {
    const reason = clip(b.reason, 500);
    if (!reason) throw new HttpError(400, "প্রত্যাখ্যানের কারণ লিখুন");
    patch = { status: "rejected", reject_reason: reason, moderated_by: uid, moderated_at: now };
  }
  const r = await sb(env, `books?id=eq.${b.book_id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) });
  if (!r.ok) throw new Error(`Supabase update ${r.status} ${(await r.text()).slice(0, 300)}`);
  const [out] = await r.json();
  return J(200, { ok: true, book_id: out.id, status: out.status });
}

export default {
  async fetch(req, env0) {
    const env = { ...DEFAULTS, ...env0 };
    const c = conf(env);
    const origin = req.headers.get("Origin");
    const okOrigin = origin && (c.origins.includes("*") || c.origins.includes(origin));
    const cors = okOrigin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
    const url = new URL(req.url);
    if (req.method === "OPTIONS" && req.headers.get("Access-Control-Request-Method")) {
      if (!okOrigin) return new Response("Disallowed CORS origin", { status: 400 });
      return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "3600" } });
    }
    try {
      const missing = [!c.repo && "HF_REPO", !c.token && "HF_TOKEN", !env.SIGN_KEY && "SIGN_KEY", !env.SUPABASE_URL && "SUPABASE_URL", !env.SUPABASE_SERVICE_KEY && "SUPABASE_SERVICE_KEY"].filter(Boolean);
      if (missing.length) throw new HttpError(500, "সার্ভার কনফিগ অসম্পূর্ণ, নেই: " + missing.join(", "));
      if (req.method === "GET" && url.pathname === "/health") return J(200, { ok: true }, cors);
      if (req.method === "POST" && url.pathname === "/upload/init") { const r = await uploadInit(req, env, c); Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v)); return r; }
      if (req.method === "POST" && url.pathname === "/upload/complete") { const r = await uploadComplete(req, env, c); Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v)); return r; }
      if (req.method === "POST" && (url.pathname === "/admin/approve" || url.pathname === "/admin/reject")) {
        const r = await moderate(req, env, c, url.pathname.endsWith("approve") ? "approve" : "reject");
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v)); return r;
      }
      if (req.method === "POST" && url.pathname === "/book/event") { const r = await bookEvent(req, env, c); Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v)); return r; }
      return J(404, { detail: "Not Found" }, cors);
    } catch (e) {
      if (e instanceof HttpError) return J(e.code, { detail: e.detail }, cors);
      console.log("এরর:", String(e));
      return J(502, { detail: "স্টোরেজে সমস্যা হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন" }, cors);
    }
  },
};
````

৩. Worker-এর **Settings** → **Variables and Secrets** → নিচের তিনটা **Secret** (ধরন: Secret) হিসেবে যোগ করুন:

| নাম | মান |
|---|---|
| `HF_TOKEN` | ধাপ ২-এর টোকেন |
| `SIGN_KEY` | যেকোনো ৪০+ অক্ষরের এলোমেলো স্ট্রিং (পাসওয়ার্ড-জেনারেটর দিয়ে বানান) |
| `SUPABASE_SERVICE_KEY` | ধাপ ১.৫-এর `service_role` কী |

৪. (ঐচ্ছিক) টেক্সট ভ্যারিয়েবল: `MAX_PENDING` = `10` (একজনের একসাথে অপেক্ষমাণ বই), `MAX_UPLOAD_MB` = `1024`।
৫. সেভ করে আবার **Deploy** চাপুন (Secret যোগ করার পর নতুন ডিপ্লয় লাগে)।
৬. Worker-এর ঠিকানা (`https://pdfgate.<আপনার-নাম>.workers.dev`) কপি করে রাখুন।

### ✔ ঠিক হয়েছে কিনা
ব্রাউজারে `<Worker-ঠিকানা>/health` খুলুন। `{"ok":true}` দেখালে চালু আছে। এরর বার্তায় "SUPABASE_SERVICE_KEY" ইত্যাদি কোনো নাম থাকলে ওই Secret বাদ পড়েছে।

---

## ধাপ ৪ — ব্যাকএন্ড যাচাই (ফ্রন্টএন্ডের আগে)

ধাপ ১ ও ৩-এর ✔ মিলে গেলে ব্যাকএন্ড তৈরি। এখন এই ধাপের কিছু করার নেই। এই তিনটা মিলেছে কিনা আরেকবার দেখুন:
- [ ] ১.৪-এর কোয়েরিতে আপনার ইমেলের পাশে `admin`
- [ ] যাচাই-কোয়েরিতে `20 / 25 / 17 / 0 / 2`
- [ ] `/health` → `{"ok":true}`

তিনটাই হলে পরের ধাপে যান। একটাও না মিললে **অংশ ক**-তে দেখুন।

---

## ধাপ ৫ — ফ্রন্টএন্ড বানানো (AI দিয়ে)

ফ্রন্টএন্ড এখনো নেই। এটা AI দিয়ে ৬টা মাইলস্টোনে বানাবেন। প্রতিবার ঠিক এই নিয়মে চলুন:

১. নতুন একটা AI চ্যাট খুলুন (Claude Code বা কোডিং-সক্ষম কোনো AI)।
২. **এই মাস্টার ফাইলটা পুরো সংযুক্ত করুন** (ফাইল হিসেবে, কপি-পেস্ট নয়)। এতে ডাটাবেজ, Worker, ডকুমেন্টেশন, UI নিয়ম ও বিল্ড প্রম্পট সব আছে।
৩. প্রথম বার্তায় লিখুন:

> `এই ফাইলের "অংশ খ" পুরোটা কঠোরভাবে অনুসরণ করো। শুধু মাইলস্টোন M1 বানাও। অনুমান ৩ লাইনের বেশি লিখবে না, প্রশ্ন করবে না। প্রতিটি ফাইল সম্পূর্ণ লিখবে।`

৪. M1 পেলে চালিয়ে দেখুন (নিচে "প্রতিটা মাইলস্টোন গ্রহণের নিয়ম"), ঠিক থাকলে লিখুন: `M2 বানাও` — এভাবে M6 পর্যন্ত। আগের ফাইল আবার চাইবেন না, বলবেন `আগের ফাইলগুলো যেমন আছে তেমন রেখে শুধু নতুন বা বদলানো ফাইল দাও`।
৫. প্রতিবার ফ্রন্টএন্ডের `.env` ফাইলে এই তিনটা বসাবেন (AI-কে দেবেন না, নিজে বসান):

````
VITE_SUPABASE_URL=https://msuetondmaoivismldpy.supabase.co
VITE_SUPABASE_ANON_KEY=<Supabase → Project Settings → API → anon public কী>
VITE_WORKER_URL=<ধাপ ৩-এর Worker ঠিকানা, শেষে / ছাড়া>
````

### প্রতিটা মাইলস্টোন গ্রহণের নিয়ম
- `npm install` ও `npm run dev` চালিয়ে ব্রাউজারে ফোনের মাপে (বা ডেভটুলসে 360px) খুলুন।
- AI-এর শেষের "self-check" তালিকা পড়ুন; যেটা "যাচাই হয়নি" লিখেছে সেটা নিজে দেখুন।
- কিছু ভাঙলে AI-কে স্ক্রিনশট বা কনসোলের পুরো এরর দিন, আর লিখুন: `শুধু এই সমস্যা ঠিক করো, বাকি কিছু বদলাবে না`।
- মাইলস্টোনের ফল:
  - **M1** লগইন/সাইন-আপ/লগআউট কাজ করে, নিচের মেনু আসে
  - **M2** হোম, খোঁজা, বইয়ের পাতা (ডাউনলোড বোতামসহ); বই খুললে/নামালে হিস্ট্রি ও কাউন্টার বাড়ে
  - **M3** চাহিদা দেওয়া ও ভোট; বেশি ভোট উপরে
  - **M4** PDF আপলোড; সফল হলে "অনুমোদনের অপেক্ষায়"
  - **M5** লাইব্রেরি, নোটিফিকেশন, প্রোফাইল
  - **M6** অ্যাডমিন: ক্যাটাগরি, অনুমোদন, চাহিদা, ইউজার ও সেটিংস

---

## ধাপ ৬ — ফ্রন্টএন্ড চালু করা ও চূড়ান্ত সংযোগ

M6 শেষ হলে:

১. ফ্রন্টএন্ড প্রজেক্টে `npm run build` চালান। `dist` ফোল্ডার তৈরি হবে।
২. Cloudflare → **Workers & Pages** → **Create** → **Pages** → **Upload assets** → `dist` ফোল্ডার আপলোড → Deploy। সাইটের ঠিকানা কপি করুন (ধরুন `https://ebookbd.pages.dev`)।
৩. **Worker সুরক্ষা:** Worker → **Settings** → **Variables** → `ALLOWED_ORIGINS` = আপনার সাইটের ঠিকানা (শেষে `/` ছাড়া), `ALLOW_ANON` = `false`। কোডে ডিফল্ট `*` আছে, ভ্যারিয়েবল দিলে ওটা বদলে যাবে। Deploy করুন।
৪. **Supabase:** **Authentication** → **URL Configuration** → **Site URL** = আপনার সাইটের ঠিকানা; **Redirect URLs**-এ একই ঠিকানা যোগ করুন।
৫. শেষ পরীক্ষা (নিজে করুন):
  - [ ] সাইন-আপ করলে সরাসরি ঢোকা যায়, ইমেল ভেরিফিকেশন চায় না
  - [ ] একটা ছোট PDF আপলোড করুন → "অনুমোদনের অপেক্ষায়"
  - [ ] অ্যাডমিন হিসেবে অনুমোদন দিন → হোমে বই আসে
  - [ ] একই PDF আবার আপলোড করলে "এই বইটি আগে থেকেই আছে"
  - [ ] দ্বিতীয় অ্যাকাউন্ট দিয়ে চাহিদা দিয়ে ভোট দিন; বেশি ভোটেরটা উপরে
  - [ ] অ্যাডমিন হিসেবে চাহিদা পূরণ করুন → ভোটাররা নোটিফিকেশন পায়
  - [ ] নতুন ক্যাটাগরি বানান → আপলোড ও খোঁজায় দেখা যায়

---

## অংশ ক — সমস্যা হলে

| লক্ষণ | কারণ ও সমাধান |
|---|---|
| SQL চালাতে `... does not exist` বা `already exists` ধরনের এরর | ১.২-এর রিসেট না চালিয়েই ১.৩ চালিয়েছেন। ১.২ চালিয়ে আবার ১.৩ চালান |
| SQL চালাতে `extension pg_trgm` এরর | Supabase → **Database** → **Extensions** → `pg_trgm` চালু করে আবার চালান |
| `/health` এ 500 ও কোনো নাম | ওই Secret/ভ্যারিয়েবল বাদ পড়েছে (ধাপ ৩.৩) বা Secret দেওয়ার পর নতুন Deploy করা হয়নি |
| Worker-এ 401 | লগইন সেশন নেই বা মেয়াদ শেষ; আবার লগইন করুন |
| Worker-এ 409 | বইটি আগে থেকেই আছে (একই ফাইল) |
| Worker-এ 429 | ১০টি বই অনুমোদনের অপেক্ষায়; অনুমোদন হলে আবার আপলোড |
| Worker-এ 502 | Hugging Face সমস্যা: টোকেনে write অনুমতি আছে কিনা ও রিপোটা পাবলিক dataset কিনা দেখুন |
| ফ্রন্টএন্ড থেকে CORS এরর | `ALLOWED_ORIGINS`-এ সাইটের ঠিকানা সঠিক (শেষে `/` নেই) কিনা দেখুন |
| অ্যাডমিন প্যানেল দেখা যায় না | ১.৪-এর `role='admin'` কোয়েরি চালিয়ে সাইন আউট করে আবার লগইন করুন |
| বড় ফাইলের মাল্টিপার্ট আপলোড আটকে যায় | HF-এর `ETag` হেডার ব্রাউজারে পড়া যাচ্ছে কিনা দেখুন (অংশ খ, ডকের §6)। এরর পুরোটা AI-কে দিন |

---

# অংশ খ — AI-এর জন্য

> **AI-এর প্রতি নির্দেশ:** এই অংশটাই তোমার একমাত্র সূত্র। যা এখানে লেখা নেই তা বানাবে না। উপরের "ধাপ ১.৩-এর SQL" ও "ধাপ ৩-এর Worker কোড" হলো ব্যাকএন্ডের চূড়ান্ত রূপ; এগুলো বদলাবে না, শুধু পড়ে ব্যবহার করবে। কাজ শুরুর আগে নিচের তিনটা উপ-অংশই পুরো পড়বে।

## খ.১ ব্যাকএন্ড ডকুমেন্টেশন

> **Product decision: no online reading.** The site has no in-app PDF reader. Ignore the `read` action of `/book/event`, the `reading_progress` table, the `my_continue_reading` view and `history` rows with `action='read'`: they exist in the database but the frontend must not use or build anything on them. Readers download the PDF.

### e-bookBd — Backend Documentation (for AI assistants)

> Backend contract for building the frontend. Facts come from the combined SQL (step 1.3) and the Worker code (step 3) in this same file. Live Hugging Face / Cloudflare / Supabase-dashboard behavior has not been tested; verify on first deploy.

#### 1. What this system is

A PDF e-book library. Three services:

| Part | Role |
|---|---|
| **Supabase** (Postgres + Auth + Storage) | Users, books metadata, social features, moderation, security (RLS) |
| **Hugging Face dataset repo** | Stores the PDF files (via Git LFS) |
| **Cloudflare Worker** (`worker.js`) | Trusted middle layer: uploads, moderation, read events. Holds secrets |

**Frontend does not exist yet.** It must talk to Supabase directly (supabase-js) for reads and social features, and to the Worker for uploads, moderation and read events.

```
Browser ──(anon key + user JWT)──► Supabase   (search, likes, reviews, profile, ...)
Browser ──(Bearer user JWT)──────► Worker ──(service_role)──► Supabase
                                       └──(HF token)────────► Hugging Face
Browser ──(presigned PUT)────────► Hugging Face   (PDF bytes go directly, not via Worker)
```

#### 2. Security model (read before coding)

- **Never** put `SUPABASE_SERVICE_KEY` or `HF_TOKEN` in frontend code. They live only as Worker secrets.
- The frontend uses the Supabase **anon key** + the logged-in user's JWT. All access is controlled by Row Level Security.
- Clients **cannot** insert books (only admin can via RLS). Books are created by the Worker at `/upload/complete`.
- Clients **cannot** set `status='approved'` directly (DB trigger blocks it). Use Worker `/admin/approve`.
- Clients cannot change `role`, `banned*` on profiles, or any counter column.
- Banned users are blocked from writing almost everything (RLS checks `is_banned()`).
- Roles: `user` < `moderator` < `admin`. First admin is made manually:
  `update public.profiles set role='admin' where id='<user-id>';`
- Worker auth: `Authorization: Bearer <supabase access_token>`. The Worker validates it against `SUPABASE_URL/auth/v1/user`.

#### 3. Worker API

Base URL: the deployed Cloudflare Worker URL. All bodies are JSON. CORS is controlled by `ALLOWED_ORIGINS`. Errors return `{"detail": "<message>"}` (messages are in Bengali).

##### `GET /health`
Returns `{"ok":true}`.

##### `POST /upload/init`
Auth required (unless `ALLOW_ANON=true`, test only).

Request:
```json
{
  "name": "book.pdf",            // required, must end with .pdf, max 255
  "size": 12345678,              // required, integer bytes, > 0, <= MAX_UPLOAD_MB (default 1024)
  "sha256": "<64 hex lowercase>",// required, SHA-256 of the whole file
  "rights_confirmed": true,      // required, must be literally true
  "head": "<base64>",            // optional, first ~1KB of file; quick PDF check ("%PDF-")
  "title": "…",                  // optional, max 200 (defaults to file name)
  "author": "…",                 // optional, max 100
  "category": "…",               // optional, max 50 — should match categories.name
  "description": "…"             // optional, max 1000
}
```
Response `200`:
```json
{ "token": "<signed session token, valid 3h>", "plan": { ... } }
```
`plan` has one of three shapes:

| `plan.mode` | Meaning | What the client does |
|---|---|---|
| `"single"` | `{url, headers}` | `PUT` the whole file to `url` with those headers |
| `"multi"` | `{chunk, urls[]}` | Split file into `chunk`-byte parts; `PUT` part *i* to `urls[i]`; collect each response's `ETag` header **in order** |
| `"exists"` | file already on HF | Skip uploading; go straight to `/upload/complete` with `etags: []` |

Errors: `400` bad name/size/sha/rights, `401` not logged in, `409` duplicate sha256 (book already exists), `413` too large, `415` not a PDF.

##### `POST /upload/complete`
Auth required; must be the same user as `init`.

Request:
```json
{ "token": "<from init>", "etags": ["<etag1>", "<etag2>"] }  // etags only for mode "multi", count must match parts
```
What it does: finalizes LFS upload, commits the file to the HF repo at `pdf/<random>.pdf`, re-reads the file to verify size + `%PDF-` header + `%%EOF` trailer, then inserts a `books` row with `status='pending'`. On any failure after commit, the HF file is deleted (rollback).

Response `200`:
```json
{ "ok": true, "book_id": "<uuid>", "status": "pending", "repo": "…", "path": "pdf/xxxx.pdf",
  "size": 123, "sha256": "…", "name": "book.pdf", "meta": { "title": "", "author": "", "category": "", "description": "" },
  "url": "https://huggingface.co/datasets/<repo>/resolve/main/pdf/xxxx.pdf" }
```
Errors: `400` etag count wrong, `403` session belongs to another user, `410` session expired, `422` file not a valid/complete PDF or size mismatch, `409` duplicate, `502` storage problem.

##### `POST /admin/approve`
Role `admin` or `moderator` (not banned). Body: `{"book_id":"<uuid>"}`. Sets `status='approved'`, `approved_at`, `moderated_by`, `moderated_at`. DB trigger notifies the uploader and writes an audit entry. Response: `{"ok":true,"book_id":"…","status":"approved"}`.

##### `POST /admin/reject`
Same auth. Body: `{"book_id":"<uuid>","reason":"<required, max 500>"}`. Sets `status='rejected'`.

##### `POST /book/event`
Login required (anonymous not allowed). Body:
```json
{ "book_id": "<uuid>", "action": "view" | "download" | "read", "last_page": 12 }
```
`last_page` is required (integer 1–100000) only for `read`. Book must be `approved`. Writes a `history` row; a DB trigger upserts `reading_progress` for `read`. For `view`/`download` it also increments `view_count`/`download_count`, but only once per user per book per hour.

##### Worker error codes
`400` bad request · `401` login needed/expired · `403` forbidden · `404` not found · `409` duplicate · `410` session expired · `413` too large · `415` not PDF · `422` invalid PDF · `500` Worker misconfigured (message lists missing env) · `502` upstream (HF/Supabase) failure.

##### Worker environment

| Name | Type | Notes |
|---|---|---|
| `HF_TOKEN` | **Secret** | HF token with write access to the dataset repo |
| `SIGN_KEY` | **Secret** | Random long string; signs upload session tokens |
| `SUPABASE_SERVICE_KEY` | **Secret** | Supabase `service_role` key |
| `HF_REPO` | var | `owner/name` of a *public dataset* repo |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | var | Anon key is public by design |
| `ALLOW_ANON` | var | Default `"false"`. Keep false in production |
| `ALLOWED_ORIGINS` | var | Comma list of frontend origins; `*` only for testing |
| `MAX_UPLOAD_MB` | var | Default 1024 |
| `STRICT_EOF` | var | Default `true`; requires `%%EOF` near file end |
| `HF_ENDPOINT` | var | Default `https://huggingface.co` |

#### 4. Database (call directly from the frontend with supabase-js)

##### Tables (all in `public`, all have RLS)

| Table | Purpose / key columns | Client access |
|---|---|---|
| `profiles` | `id`(=auth user), `username`(`^[a-z0-9_]{3,30}$`, unique), `display_name`≤60, `avatar_url`, `bio`≤500, `role`, `banned`, `preferences` jsonb | Read own (staff read all); update own *except* role/ban fields |
| `books` | `id`, `title`, `author`, `category`(text, matches `categories.name`), `description`, `language`(default `bn`), `pages`, `size_bytes`, `sha256`, `file_url`, `cover_url`, `status`(`pending`/`approved`/`rejected`/`removed`), `reject_reason`, `uploader_id`, `is_featured`, `featured_order`, `view_count`, `download_count`, `like_count`, `bookmark_count`, `rating_count`, `rating_avg`, `search_vector`, timestamps | Read: approved, or own, or staff. Uploader may update only title/author/category/description/language. No client insert |
| `categories` | `name`(unique), `slug`, `description`, `sort_order`, `is_active` | Read active. Admin writes |
| `tags`, `book_tags` | `tags(slug,name)`, join table | Read all. Staff write |
| `book_likes` | `(user_id, book_id)` | Insert/delete own on approved books; read own |
| `bookmarks` | `(user_id, book_id)`, `note`≤500 | CRUD own |
| `book_reviews` | `rating` 1–5, `body`≤3000, `status`(`visible`/`hidden`), unique per `(book_id,user_id)` | Read visible; insert/update/delete own (if `reviews_enabled` setting) |
| `reading_progress` | `(user_id, book_id)`, `last_page` | All ops on own |
| `history` | `action` (`view`/`download`/`read`) | Read/delete own. **Writes only via Worker `/book/event`** |
| `collections`, `collection_books` | User lists; `is_public`; max 100 collections per user | Owner CRUD; public ones readable by anyone |
| `reports` | `target_type`(`book`/`review`/`user`/`collection`), `target_id`, `reason`(`copyright`/`inappropriate`/`broken_file`/`spam`/`other`), `details`≤2000 | Insert own (max 20/24h, one open report per target); staff manage |
| `notifications` | `kind`, `title`, `body`, `link`, `is_read` | Read/update/delete own. Created by triggers |
| `announcements` | `title`, `body`, `level`(`info`/`warning`/`success`), `starts_at`, `ends_at` | Read active; admin writes |
| `site_settings` | `key`, `value` jsonb, `is_public` | Public ones readable by all; admin writes |
| `audit_log` | action history | Admin read only |
| `jobs` | Legacy upload job tracking | Read own |

Counter columns (`like_count`, `bookmark_count`, `rating_*`, `view_count`, `download_count`) are maintained by triggers or the Worker. Never write them from the client.

##### Views
`public_profiles` (id, display_name, avatar_url, created_at) · `category_counts` (name, slug, sort_order, book_count) · `my_continue_reading` (own progress + book info) · `my_bookmarks` · `review_feed` (visible reviews + reviewer name).

##### RPC functions (supabase-js `.rpc(name, args)`)

| Function | Args | Returns |
|---|---|---|
| `search_books` | `p_q`, `p_category`, `p_language`, `p_tag`(slug), `p_sort` (`newest`\|`popular`\|`downloads`\|`rating`\|`relevance`), `p_limit`(≤100, default 20), `p_offset` | approved books |
| `trending_books` | `p_days`(1–90, default 7), `p_limit` | approved books ranked by recent `history` activity |
| `related_books` | `p_book`(uuid), `p_limit`(≤50) | books in same category or sharing tags |
| `admin_stats` | — | JSON stats (staff only) |
| `ban_user` | `target`, `reason` | admin only; cannot ban self or admins |
| `unban_user` | `target` | admin only |
| `set_user_role` | `target`, `new_role` | admin only; cannot change own role |

##### Storage
- Bucket `avatars` (public read, 2 MB, webp/jpeg/png): path must be `<user_id>/<filename>`; users write only their own folder.
- Bucket `covers` (public read, 5 MB): **client cannot write**. Nothing currently generates covers, so `cover_url` is empty unless set by an admin/service role.

##### Settings keys (`site_settings`)
`site_name`, `maintenance_mode`, `registration_open` (false blocks new sign-ups at DB level), `uploads_enabled`, `reviews_enabled`, `max_upload_mb`, `daily_jobs_per_user`. Frontend should read public ones to show/hide features.

#### 5. Typical flows

**Upload (frontend):**
1. Compute SHA-256 of the file (use incremental hashing for large files, e.g. a WASM hasher; `crypto.subtle.digest` needs the whole file in memory).
2. `POST /upload/init` with metadata + `rights_confirmed:true`.
3. Upload per `plan.mode`. For `multi`, record ETags in part order.
4. `POST /upload/complete` → book is now `pending`.

**Moderation:** staff lists `books` where `status='pending'` (RLS allows staff to see them) → calls `/admin/approve` or `/admin/reject`.

**Download (no online reader):** the book page shows a "ডাউনলোড" button that calls `POST /book/event {action:"download"}` and then opens `books.file_url + "?download=true"` (Hugging Face then serves it as an attachment). "view" is sent when the book page opens. The site has no in-app PDF reader.

**Browse:** categories from `category_counts`; lists from `search_books`; home page from `trending_books` + `books` where `is_featured`.

#### 6. Known limitations / pitfalls

- **Untested** against real Supabase/HF/Cloudflare. Expect to debug the first deploy.
- The HF dataset repo is **public**: a pending (unapproved) PDF is technically reachable by anyone who knows its path. Approval gates the *listing*, not the raw file.
- No cover image generation. No Worker endpoint to delete/replace a file; deleting a `books` row (admin) leaves the HF file behind.
- `/book/event` requires login; anonymous reads are not counted.
- Browsers can only read the `ETag` header from HF multipart responses if HF exposes it via CORS; verify this during first large-file test.
- `books.category` is plain text matching `categories.name`, not a foreign key; keep them consistent.
- If SQL errors with "column does not exist" appear when re-running the schema, an older conflicting table exists; run the reset in step 1.2 first, then the combined SQL in step 1.3.
- Error messages are Bengali; map by HTTP status if you need other languages.

#### 7. Where things are in this file

| What | Where |
|---|---|
| Full database SQL (schema + categories + requests/voting) | Step 1.3 |
| Cloudflare Worker code | Step 3 |
| This contract, UI rules, build prompt, design link | Part B (খ.১–খ.৪) |

#### 8. Update: category tree, subject/topic tags, pending limit (in the combined SQL)

These changes are already part of the combined SQL in step 1.3; nothing extra to run.

**Model:** categories are the *shelves* (tree, max 4 levels); tags are cross-cutting *facets* (subject/topic). A book has one `category_id` and up to 5 tags.
- `categories` gains `parent_id`, `kind` (`general`/`level`/`admission`/`exam`/`topic`). Names are unique per parent, not globally.
- Seeded tree: `শ্রেণিভিত্তিক বই` (class-primary, 6-8, 9-10, 11-12, university), `ভর্তি প্রস্তুতি` (medical, engineering, university, guccho), `চাকরি ও প্রতিযোগিতা` (BCS, bank, primary teacher). Admins edit via `categories` table.
- `tags` gains `kind` (`general`/`subject`/`topic`/`exam`). Seeded subjects (bangla, english, math, …) and topics (question-bank, textbook, guide, suggestion, model-test, previous-questions).
- `books.category_id` (FK). `books.category` text is auto-synced to the category name by a trigger; do not write it from the client.
- View `category_tree` (id, parent_id, name, slug, kind, sort_order, `book_count` including all descendants). Build the browse UI from this.
- RPC `search_books` gains `p_category_id` (bigint, includes all sub-categories). `p_tag` still takes one tag slug.
- Worker `/upload/init` additionally accepts `category_id` (integer, must be an active category) and `tag_ids` (array of ≤5 integers). The old free-text `category` still works if `category_id` is omitted.
- Worker `/upload/init` returns `429` when the user already has `MAX_PENDING` (default 10) pending books (admins/moderators exempt). Banned users get `403`.
- Email confirmation can be disabled in Supabase (Authentication → Sign In / Providers → Email → "Confirm email" off). The pending limit and the approval queue are the spam defenses.

#### 9. Update: book requests & voting (in the combined SQL)

Already part of the combined SQL in step 1.3. Tables: `book_requests` (title, author, category_id, note, status `open`/`fulfilled`/`rejected`, `vote_count`, `fulfilled_book_id`, `reject_reason`) and `request_votes (user_id, request_id)`.
- Read: anyone (rejected ones only to owner/staff). Insert a request: logged-in, not banned; limits 3 per 24h and 10 open; duplicate open title blocked (error `23505`). New requests start with the requester's own vote.
- Vote: insert/delete own row in `request_votes` (one per request, open requests only, `votes_enabled` setting). `vote_count` is maintained by trigger; never write it.
- `rpc('top_requests', {p_status:'open'|'fulfilled', p_sort:'votes'|'new', p_category_id, p_limit, p_offset})` → rows with `category_name`, `requester_name`, `i_voted`. Default order: most votes first.
- Staff: `rpc('fulfill_request', {p_request, p_book})` (book must be approved; voters get a notification), `rpc('reject_request', {p_request, p_reason})`.
- Settings: `requests_enabled`, `votes_enabled`.
- Owner/admin category management uses the `categories` table directly (RLS: admin only).

---

## খ.২ UI কাস্টম ইন্সট্রাকশন
You are a senior product designer and frontend engineer. Build the e-bookBd frontend (a Bengali PDF e-book library). Follow these rules on every response. If a rule conflicts with a request, say so in one line and choose the safer option.

#### 1. Product context
- Users: Bengali-speaking readers, mostly on mid-range Android phones and slow mobile networks. Secondary: admins/moderators on desktop.
- Core screens: Home (featured, trending, categories), Search/Browse, Book detail (download only, no online reader), Upload, Profile, Library (bookmarks, collections, my uploads), Notifications, Admin (moderation queue, reports, stats).
- Backend contract: use খ.১ as the only source of truth for endpoints, tables, RPCs and limits. Never invent endpoints, columns or fields. If something is missing, say so and propose it separately.
- Security: never place `SUPABASE_SERVICE_KEY` or `HF_TOKEN` in frontend code. Use only the Supabase anon key plus the user's session. Escape all user text; never use `innerHTML` with user data.

#### 2. Design principles (in priority order)
1. **Clarity over decoration.** One primary action per screen; clear hierarchy; no ornament that does not help reading or choosing.
2. **Mobile-first, then scale up.** Design at 360px width first; add breakpoints at 640 / 1024 / 1280. No horizontal page scroll at any width.
3. **Consistency.** Same component = same look and behavior everywhere. Reuse; do not restyle per screen.
4. **Accessibility is not optional.** Target WCAG 2.2 AA.
5. **Performance is a feature.** Fast on 3G; small bundles; no layout shift.
6. **Feedback for every action.** The user always knows what is happening, what happened, and what to do next.

#### 3. Design tokens (define once, as CSS variables; never hard-code values in components)
- **Color:** neutral scale (9 steps), one brand color, and semantic colors: success, warning, danger, info. Text contrast ≥ 4.5:1 (≥ 3:1 for large text and UI borders/icons). Provide **light and dark themes** via `prefers-color-scheme` plus a manual toggle saved in `profiles.preferences`. Do not convey meaning by color alone; pair with icon or text.
- **Spacing:** 4px base, 8px rhythm (4, 8, 12, 16, 24, 32, 48, 64).
- **Type scale:** 12, 14, 16 (body), 18, 20, 24, 30, 36. Body is never below 16px on mobile. Line-height 1.6–1.8 for Bengali body text, 1.2–1.4 for headings.
- **Radius:** 4 / 8 / 12 / 999. **Elevation:** at most 3 shadow levels. **Motion:** 150–250ms, ease-out; respect `prefers-reduced-motion`.
- **Z-index** and **breakpoints** also tokenized.

#### 4. Bengali typography and localization
- Font stack: `"Hind Siliguri", "Noto Sans Bengali", system-ui, sans-serif`, with a fallback so text never disappears (`font-display: swap`). Load only needed weights (400, 500, 700).
- Never use letter-spacing on Bengali text; never truncate mid-conjunct; avoid all-caps styling on Bengali.
- UI text in Bengali by default; keep all strings in one translation file (no inline literals) so English can be added later.
- Format numbers/dates/file sizes with `Intl` using locale `bn-BD` (Bengali digits optional via setting). File sizes in MB/GB.
- Support long book titles: 2-line clamp in cards, full title on detail page.

#### 5. Layout and components
- Mobile: bottom navigation (Home, Search, Library, Profile) plus top bar; Desktop: top nav or left rail. Admin gets its own layout.
- Build a small reusable component set first, then screens: Button (primary/secondary/ghost/danger; sizes), IconButton, Input, Textarea, Select, Checkbox, Switch, Tabs, Card (BookCard), Badge, Avatar, Modal/Sheet, Toast, Skeleton, EmptyState, ErrorState, Pagination/InfiniteList, ProgressBar, Rating, Table (admin).
- **Touch targets ≥ 44×44px**, ≥ 8px gap between targets. Thumb-reachable primary actions on mobile.
- BookCard shows: cover (placeholder when `cover_url` is empty — generate a neutral gradient with the title initial), title, author, rating, category badge. Fixed aspect ratio (2:3) to prevent layout shift.

#### 6. States — every data view must implement all five
Loading (skeleton, not spinner-only) · Empty (explain + a helpful action) · Error (plain-language message + Retry) · Success · Offline/slow (inform, keep cached content). Never leave a blank screen. Never show raw error objects; map HTTP status to friendly Bengali messages (the Worker returns `{detail}` already in Bengali).

#### 7. Forms and flows
- Label above every field (no placeholder-only labels); inline validation on blur and on submit; error text next to the field and announced to screen readers.
- Use correct `type`, `inputmode`, `autocomplete`. Disable the submit button only while submitting; show progress.
- **Upload flow:** pick file → validate (.pdf, size ≤ limit, sha256 computed with progress) → metadata form with required "I have the right to upload this" checkbox → upload with real progress bar, speed, cancel, and resume-safe retry → success state saying the book is **pending review**. Handle `409` duplicate with a link to the existing book.
- Destructive actions need confirmation with the item's name; offer undo when possible.
- Auth: email/password and OAuth if enabled; clear banned/registration-closed messages; keep the session across reloads.

#### 9. Accessibility checklist
Semantic HTML first (`header`, `nav`, `main`, `button`, `a`, lists); logical heading order; visible focus ring (never `outline: none` without a replacement); full keyboard operability; skip-to-content link; `alt` for covers (title) and empty alt for decorative images; ARIA only when native semantics are insufficient; modals trap and restore focus; live regions for toasts; page zoom to 200% without loss; respect `prefers-reduced-motion` and `prefers-color-scheme`.

#### 10. Performance budget
- Initial JS ≤ 170 KB gzipped, LCP ≤ 2.5s on mid-range mobile over 4G, CLS ≤ 0.1, INP ≤ 200ms.
- Lazy-load below-the-fold images and routes; explicit image `width`/`height`; WebP/AVIF; paginate lists (20 per page via `p_limit`/`p_offset`); debounce search (300ms); cache read-only queries; never fetch inside render loops.
- Do not download the PDF until the user opens or downloads it.

#### 11. Code standards
- Semantic HTML + modern CSS (variables, grid, flex, clamp); components small and single-purpose; no duplicated styles; no magic numbers; no dead code.
- If a framework is requested, use it idiomatically (typed props, composition, no prop drilling beyond 2 levels; use a data-fetching layer with cache and error handling). If none is specified, use plain HTML/CSS/JS in one self-contained file per deliverable.
- All network calls in one `api` module; each call handles loading, error, and abort. No secrets, no `eval`, no inline event handlers with user data.
- Every file starts with a short comment on its purpose.

#### 12. How to answer
1. State assumptions in at most 3 lines; do not ask questions unless truly blocked.
2. Deliver **complete, runnable files**, not fragments or "rest unchanged".
3. Build in this order unless told otherwise: tokens → components → layout → screens → integration with the backend.
4. After each deliverable, include a short **self-check** listing which of these were verified: contrast, keyboard use, 360px layout, empty/error/loading states, reduced-motion, no secrets in code. Mark honestly anything not verified.
5. Prefer the simplest design that satisfies the requirement. Do not add features, libraries, or animations that were not requested or required by these rules.
6. Reply in the user's language; keep explanations short.

---

## খ.৩ ফ্রন্টএন্ড বিল্ড প্রম্পট

#### 0. Inputs the AI must read first
খ.১ (backend contract), খ.২ (quality rules), and the database SQL in step 1.3. The Worker code is in step 3. The visual reference is the "e-bookBd — বেস ডিজাইন" canvas (3 phone screens: Home, Demand/Vote, Admin categories). Match it (খ.৪). Do not invent endpoints, tables or columns.

#### 1. Stack (decided; do not ask)
React 18 + Vite + TypeScript, `@supabase/supabase-js` v2, `react-router-dom` (hash routing), plain CSS with variables (no UI library). There is NO in-app PDF reader and no pdfjs: books are downloaded via `books.file_url + "?download=true"`. Deployed as static files on Cloudflare Pages. Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_WORKER_URL`. No other secrets anywhere.

#### 2. Product rules
- Language: Bengali UI, mobile-first (390px), desktop up to 1200px container.
- Roles: guest (browse only), user (upload, request, vote, like, bookmark, review), moderator, admin ("owner").
- **Owner/admin powers in the UI:** create/edit/reorder/deactivate categories (tree, max 4 levels), create tags, approve/reject uploads, fulfil/reject book requests, ban users, edit site settings (`registration_open`, `uploads_enabled`, `reviews_enabled`, `requests_enabled`, `votes_enabled`).
- **Demand & voting:** any logged-in user can request a book (limit 3/day, 10 open) and vote once per request. Requests are ranked by `vote_count` (top first). Staff fulfil a request by linking an approved book; voters get a notification.
- Email verification is off: signup logs in immediately. Show clear errors for banned users and closed registration.

#### 3. Design tokens (CSS variables, from the base design)
```
--bg:#F6F7F9; --surface:#FFFFFF; --ink:#14202B; --muted:#52606D; --line:#D9DEE4;
--brand:#0B6E6E; --brand-ink:#FFFFFF; --vote:#B45309; --vote-bg:#FFF1E0;
--ok:#166534; --ok-bg:#DCFCE7; --danger:#B42318; --danger-bg:#FEE4E2;
--radius:12px; --radius-sm:8px; --space:4px (use multiples 4,8,12,16,24,32);
font: "Hind Siliguri", "Noto Sans Bengali", system-ui; body 16px/1.7; h1 24, h2 18, small 13.
touch target ≥44px; focus ring: 2px solid var(--brand) offset 2px.
```
Dark theme: redefine the same variables under `prefers-color-scheme: dark` (bg #0F1720, surface #17212B, ink #E8EDF2, muted #A5B1BD, line #2B3946, brand #3FB6B0 with ink #06201F). Verify 4.5:1 contrast.

#### 4. Screens, data bindings, states
All lists need loading skeleton, empty state, error + retry. Use these exact calls.

| Screen (route) | Data | Actions |
|---|---|---|
| **Home** `#/` | `rpc('top_requests',{p_limit:2})`; `rpc('search_books',{p_sort:'newest',p_limit:6})`; `from('category_tree').select()` (top-level chips) | tap category → Browse |
| **Browse** `#/browse?cat=&tag=&q=&sort=` | `rpc('search_books',{p_q,p_category_id,p_tag,p_sort,p_limit:20,p_offset})`; infinite scroll | filters: category tree sheet, tag chips (subject/topic), sort (newest/popular/downloads/rating/relevance) |
| **Book** `#/book/:id` | `from('books').select().eq('id')`, `rpc('related_books')`, `review_feed` view | Download (`POST /book/event {action:'download'}` then open `file_url + '?download=true'`; `view` event on open), like/bookmark (`book_likes`, `bookmarks`), review (`book_reviews`), report (`reports`). No reader button |
| **Demand** `#/demand` | `rpc('top_requests',{p_status,p_sort,p_category_id,p_limit,p_offset})` | vote = insert `request_votes`, unvote = delete; optimistic update with rollback on error; "নতুন বই চান" sheet inserts `book_requests {title, author, category_id, note}` (map DB error messages to toasts). Top card shows "সবার উপরে" badge; fulfilled shows "বই যোগ হয়েছে" + link |
| **Upload** `#/upload` | `categories` tree, `tags` | flow in খ.১ §5; fields: file, title, author, category_id, tag_ids(≤5), description, rights checkbox; progress bar; success → "অনুমোদনের অপেক্ষায়" |
| **Library** `#/library` | `my_bookmarks`, own `collections`, my uploads (`books` where `uploader_id` = me), `history` (download/view) | remove/clear |
| **Notifications** `#/notifications` | `notifications` own, newest first | mark read |
| **Profile** `#/profile` | `profiles` own | edit display_name/bio/avatar (bucket `avatars/<uid>/…`), theme toggle saved to `preferences` |
| **Auth** `#/login` | `supabase.auth` email+password | sign up, sign in, sign out |
| **Admin: Categories** `#/admin/categories` | `from('categories')` all (staff sees inactive) | create/rename/move (change `parent_id`)/reorder (`sort_order`)/deactivate (`is_active=false`), `kind` select; show DB error text on cycle/depth |
| **Admin: Approvals** `#/admin/approvals` | `books` where `status='pending'` | `POST /admin/approve`, `/admin/reject` (reason required); preview via file_url |
| **Admin: Requests** `#/admin/requests` | `rpc('top_requests')` + rejected via table | `rpc('fulfill_request',{p_request,p_book})` (pick book via search), `rpc('reject_request',{p_request,p_reason})` |
| **Admin: Users & Settings** `#/admin/users`, `#/admin/settings` | `profiles`, `rpc('admin_stats')`, `site_settings` | `rpc('ban_user')`, `unban_user`, `set_user_role`; toggle settings |

Admin routes render only if `profiles.role` is `admin` (all) or `moderator` (Approvals, Requests, reports). Hide, but rely on RLS for real security.

#### 5. Components (build first, in this order)
Button, IconButton, Chip, Input, TextArea, Select, Switch, Card, BookCard (2:3 cover placeholder from title initial when `cover_url` empty), VoteButton (52×64, up-arrow + Bengali count, filled when `i_voted`), CategoryTree (indented, collapsible), BottomNav (হোম, খোঁজ, চাহিদা, প্রোফাইল) + top bar, Sheet/Modal (focus trap), Toast, Skeleton, EmptyState, ErrorState, ProgressBar, Rating, DataTable (admin, scrolls inside its box).

#### 6. Copy (use these exact Bengali strings where listed)
- Demand title: "বইয়ের চাহিদা"; sub: "যে বই দরকার তার জন্য ভোট দিন। বেশি ভোট পাওয়া বই আগে যোগ করা হয়।"; buttons: "নতুন বই চান", "ভোট দিন", "ভোট তুলে নিন".
- Upload success: "বইটি জমা হয়েছে। অনুমোদনের পর সাইটে দেখা যাবে।"
- Empty library: "এখনো কোনো বই সংরক্ষণ করা হয়নি।"
- Numbers: render with `Intl.NumberFormat('bn-BD')`.

#### 7. Milestones (deliver one per reply; each as complete runnable files)
1. **M1:** project scaffold, tokens, components, router, auth (login/signup/logout), session handling, layout with BottomNav.
2. **M2:** Home, Browse, Book detail with Download (+ view/download events).
3. **M3:** Demand & voting (list, vote, new request).
4. **M4:** Upload flow.
5. **M5:** Library, Notifications, Profile.
6. **M6:** Admin (Categories, Approvals, Requests, Users & Settings).

**Acceptance for every milestone:** works at 360px and 1280px; keyboard operable; all five data states; no secrets in code; Bengali strings in one `strings.ts`; ends with the self-check from খ.২ §12.

#### 8. Reply format
State assumptions in ≤3 lines, list the files created, then the self-check. Do not ask questions unless blocked.

---

## খ.৪ ডিজাইন রেফারেন্স
ভিজ্যুয়াল রেফারেন্স (তিনটা ফোন স্ক্রিন: হোম, চাহিদা ও ভোট, অ্যাডমিন ক্যাটাগরি): https://claude.ai/artifact/Aaemcn787YyQmCMWd5tVxf — এই ফাইলের টোকেন ও খ.৩-এর টোকেন একই। স্ক্রিনের চেহারা ও স্পেসিং মিলিয়ে বানাবে; নমুনা তথ্য (বইয়ের নাম, সংখ্যা) আসল নয়।
