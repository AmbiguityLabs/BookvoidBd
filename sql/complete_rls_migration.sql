-- ============================================================================
-- e-bookBd — Complete Database & Row-Level Security (RLS) Migration
-- Covers ALL tables, columns, triggers, views, RPCs, storage & RLS from start to now:
--   1. profiles (+ banner_url), public_profiles view & get_public_profile RPC (anon safe)
--   2. books (+ is_private, editions, publication dates, author_avatar_url) & hardened RLS/guard
--   3. categories (+ custom topic insert for auth users) & book_requests (+ cover_url)
--   4. authors (hardened RLS), author_follows (new DB table + RLS), creator_follows (new DB table + RLS)
--   5. collections (+ profile_pinned, profile_order), collection_books, collection_saves & RPCs
--   6. Explicit RLS + least-privilege GRANT/REVOKE audit across every table, view & storage bucket
-- Target: Supabase PostgreSQL 15+ (Idempotent — safe to run multiple times)
-- ============================================================================

-- ── 0. Extensions & Core Helpers ─────────────────────────────────────────────
create extension if not exists pg_trgm with schema extensions;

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

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ── 1. Profiles & Anonymous Public Profile View/RPC ──────────────────────────
alter table public.profiles
  add column if not exists banner_url text;

-- Backfill banner_url from preferences->>'banner_url' if present
update public.profiles
set banner_url = coalesce(banner_url, preferences->>'banner_url')
where banner_url is null
  and preferences ? 'banner_url'
  and nullif(btrim(preferences->>'banner_url'), '') is not null;

-- Keep public.public_profiles view safe for anon + authenticated visitors
-- (NO sensitive columns like email, banned, banned_reason, preferences leaked)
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

revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to anon, authenticated;

-- ── 2. Creator Follows (replaces localStorage creator follow state) ──────────
create table if not exists public.creator_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  creator_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, creator_id),
  constraint creator_follows_no_self_chk check (follower_id <> creator_id)
);

create index if not exists creator_follows_creator_idx
  on public.creator_follows (creator_id, created_at desc);

create index if not exists creator_follows_follower_idx
  on public.creator_follows (follower_id, created_at desc);

alter table public.creator_follows enable row level security;

drop policy if exists creator_follows_select on public.creator_follows;
create policy creator_follows_select on public.creator_follows
  for select using (
    follower_id = (select auth.uid())
    or creator_id = (select auth.uid())
    or (select public.is_staff())
  );

drop policy if exists creator_follows_insert on public.creator_follows;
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

drop policy if exists creator_follows_delete on public.creator_follows;
create policy creator_follows_delete on public.creator_follows
  for delete to authenticated using (
    follower_id = (select auth.uid())
  );

-- Safe follower count + follow state RPC (callable by anon & authenticated)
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

-- Safe Public Profile RPC by UUID or @username (callable by anon & authenticated)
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

-- ── 3. Books: Privacy, Archive Columns, Guard Trigger, Search & Hardened RLS ─
alter table public.books
  add column if not exists is_private boolean not null default false,
  add column if not exists published_year integer,
  add column if not exists published_date date,
  add column if not exists edition_number integer default 1,
  add column if not exists edition_label text,
  add column if not exists parent_book_id uuid references public.books(id) on delete set null,
  add column if not exists work_group_id text,
  add column if not exists author_avatar_url text;

create index if not exists idx_books_public_visible
  on public.books (status, is_private, created_at desc)
  where status = 'approved' and is_private = false;

create index if not exists idx_books_author_pub_year
  on public.books (lower(author), published_year desc nulls last, created_at desc);

create index if not exists idx_books_work_group
  on public.books (work_group_id)
  where work_group_id is not null;

create index if not exists idx_books_parent_book
  on public.books (parent_book_id)
  where parent_book_id is not null;

-- Allow owners to update safe metadata + is_private + cover_url + edition/chronology fields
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

-- Re-create category views & search functions excluding private books
create or replace view public.category_counts as
  select c.name, c.slug, c.sort_order, count(b.id)::int as book_count
  from public.categories c
  left join public.books b
    on b.category = c.name
   and b.status = 'approved'
   and not coalesce(b.is_private, false)
  where c.is_active
  group by c.id order by c.sort_order, c.name;

create or replace view public.category_tree as
with recursive d as (
  select id as root, id from public.categories where is_active
  union all
  select d.root, c.id from d join public.categories c on c.parent_id = d.id where c.is_active
)
select c.id, c.parent_id, c.name, c.slug, c.kind, c.sort_order,
       (select count(*) from public.books b
         where b.status = 'approved'
           and not coalesce(b.is_private, false)
           and b.category_id in (select id from d where d.root = c.id))::int as book_count
from public.categories c
where c.is_active
order by c.sort_order, c.name;

create or replace function public.search_books(
  p_q text default null,
  p_category text default null,
  p_language text default null,
  p_tag text default null,
  p_sort text default 'newest',
  p_limit int default 20,
  p_offset int default 0,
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
returns setof public.books language sql stable security definer set search_path = public as $$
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
returns setof public.books language sql stable security definer set search_path = public as $$
  select b.* from public.books b
  where b.status = 'approved'
    and not coalesce(b.is_private, false)
    and b.id <> p_book
    and (
      b.category = (select category from public.books where id = p_book and status = 'approved')
      or exists (
        select 1 from public.book_tags x
        join public.book_tags y on y.tag_id = x.tag_id
        where x.book_id = p_book and y.book_id = b.id
      )
    )
  order by b.download_count desc, b.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

-- ── 4. Authors & Author Follows (Hardened RLS + DB Persistence) ──────────────
create table if not exists public.authors (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  normalized_name text generated always as (lower(btrim(name))) stored,
  avatar_url      text,
  bio             text check (bio is null or char_length(bio) <= 2000),
  updated_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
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

-- New table: public.author_follows (replaces localStorage author follow & alerts)
create table if not exists public.author_follows (
  user_id                uuid not null references public.profiles(id) on delete cascade,
  normalized_author_name text not null check (char_length(btrim(normalized_author_name)) between 1 and 300),
  author_name            text not null check (char_length(btrim(author_name)) between 1 and 300),
  notify_new_books       boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  primary key (user_id, normalized_author_name)
);

create index if not exists author_follows_name_idx
  on public.author_follows (normalized_author_name, notify_new_books);

drop trigger if exists author_follows_touch on public.author_follows;
create trigger author_follows_touch
  before update on public.author_follows
  for each row execute function public.touch_updated_at();

alter table public.author_follows enable row level security;

drop policy if exists author_follows_select on public.author_follows;
create policy author_follows_select on public.author_follows
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists author_follows_insert on public.author_follows;
create policy author_follows_insert on public.author_follows
  for insert to authenticated with check (
    user_id = (select auth.uid()) and not (select public.is_banned())
  );

drop policy if exists author_follows_update on public.author_follows;
create policy author_follows_update on public.author_follows
  for update to authenticated
  using (user_id = (select auth.uid()) and not (select public.is_banned()))
  with check (user_id = (select auth.uid()));

drop policy if exists author_follows_delete on public.author_follows;
create policy author_follows_delete on public.author_follows
  for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.get_author_follower_count(p_author_name text)
returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int
  from public.author_follows
  where normalized_author_name = lower(btrim(regexp_replace(coalesce(p_author_name, ''), '\s+', ' ', 'g')));
$$;

-- ── 5. Book Requests (+ cover_url) & Hardened RLS ────────────────────────────
alter table public.book_requests
  add column if not exists cover_url text;

create index if not exists idx_book_requests_status_votes
  on public.book_requests (status, vote_count desc, created_at desc);

drop function if exists public.top_requests(text, text, bigint, int, int);
create or replace function public.top_requests(
  p_status text default 'open',
  p_sort text default 'votes',
  p_category_id bigint default null,
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id uuid,
  title text,
  author text,
  note text,
  cover_url text,
  category_id bigint,
  category_name text,
  status text,
  vote_count int,
  fulfilled_book_id uuid,
  created_at timestamptz,
  requester_name text,
  i_voted boolean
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

-- ── 6. Collections & Profile Showcase Customization ──────────────────────────
alter table public.collections
  add column if not exists slug           text,
  add column if not exists kind           text not null default 'somogro',
  add column if not exists author_focus   text,
  add column if not exists cover_url      text,
  add column if not exists accent_tone    text not null default 'evergreen',
  add column if not exists is_featured    boolean not null default false,
  add column if not exists featured_order int,
  add column if not exists profile_pinned boolean not null default false,
  add column if not exists profile_order  int not null default 0,
  add column if not exists book_count     int not null default 0,
  add column if not exists save_count     int not null default 0,
  add column if not exists view_count     int not null default 0;

create index if not exists collections_owner_profile_idx
  on public.collections (owner_id, is_public, profile_pinned desc, profile_order asc, updated_at desc);

alter table public.collection_books
  add column if not exists volume_label text,
  add column if not exists curator_note text;

create table if not exists public.collection_saves (
  user_id       uuid not null references public.profiles(id)    on delete cascade,
  collection_id uuid not null references public.collections(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (user_id, collection_id)
);

-- Guard trigger: owners can customize profile_pinned & profile_order, staff controls global featured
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

drop trigger if exists collections_before_write_trg on public.collections;
create trigger collections_before_write_trg
  before insert or update on public.collections
  for each row execute function public.collections_before_write();

-- Re-create public collections directory RPC (filters out private books + exposes owner_username)
drop function if exists public.get_public_collections(text, text, boolean, text, int, int);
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
    c.id,
    c.owner_id,
    c.slug,
    c.name,
    c.description,
    c.kind,
    c.author_focus,
    c.cover_url,
    c.accent_tone,
    c.is_public,
    c.is_featured,
    c.featured_order,
    c.profile_pinned,
    c.profile_order,
    c.book_count,
    c.save_count,
    c.view_count,
    c.created_at,
    c.updated_at,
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

-- New RPC: Fetch a creator's public collections ordered by profile_pinned & profile_order (anon safe)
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
    c.id,
    c.owner_id,
    c.slug,
    c.name,
    c.description,
    c.kind,
    c.author_focus,
    c.cover_url,
    c.accent_tone,
    c.is_public,
    c.is_featured,
    c.featured_order,
    c.profile_pinned,
    c.profile_order,
    c.book_count,
    c.save_count,
    c.view_count,
    c.created_at,
    c.updated_at,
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

-- Update get_collection_detail to also hide private books from non-owners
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

-- ── 7. Comprehensive Row-Level Security (RLS) Verification Across ALL Tables ─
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
alter table public.collection_saves enable row level security;
alter table public.reports          enable row level security;
alter table public.announcements    enable row level security;
alter table public.jobs             enable row level security;
alter table public.book_requests    enable row level security;
alter table public.request_votes    enable row level security;
alter table public.authors          enable row level security;
alter table public.author_follows   enable row level security;
alter table public.creator_follows  enable row level security;

-- Hardened policies on profiles (own + staff; public reads go through public_profiles/get_public_profile)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update
  using (id = (select auth.uid()) and not (select public.is_banned()))
  with check (id = (select auth.uid()));

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles
  for update using ((select public.is_admin()));

-- Hardened policies on books (hide private books from everyone except uploader/staff)
drop policy if exists books_select on public.books;
create policy books_select on public.books
  for select using (
    (status = 'approved' and not coalesce(is_private, false))
    or uploader_id = (select auth.uid())
    or (select public.is_staff())
  );

drop policy if exists books_update_owner on public.books;
create policy books_update_owner on public.books
  for update
  using (uploader_id = (select auth.uid()) and not (select public.is_banned()))
  with check (uploader_id = (select auth.uid()));

drop policy if exists books_update_staff on public.books;
create policy books_update_staff on public.books
  for update using ((select public.is_staff()));

drop policy if exists books_delete_owner on public.books;
create policy books_delete_owner on public.books
  for delete using (uploader_id = (select auth.uid()) or (select public.is_admin()));

-- Hardened policies on categories (allow authenticated non-banned users to propose 'topic' categories safely)
drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories
  for select using (is_active or (select public.is_staff()));

drop policy if exists categories_admin on public.categories;
create policy categories_admin on public.categories
  for all using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists categories_insert_topic on public.categories;
create policy categories_insert_topic on public.categories
  for insert to authenticated with check (
    not (select public.is_banned())
    and kind = 'topic'
    and parent_id is null
    and is_active = true
  );

-- Hardened policies on collections / collection_books / collection_saves
drop policy if exists coll_select on public.collections;
create policy coll_select on public.collections
  for select using (is_public or owner_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists coll_insert on public.collections;
create policy coll_insert on public.collections
  for insert with check (owner_id = (select auth.uid()) and not (select public.is_banned()));

drop policy if exists coll_update on public.collections;
create policy coll_update on public.collections
  for update
  using ((owner_id = (select auth.uid()) and not (select public.is_banned())) or (select public.is_staff()))
  with check (owner_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists coll_delete on public.collections;
create policy coll_delete on public.collections
  for delete using (owner_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists cb_select on public.collection_books;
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

drop policy if exists cb_write on public.collection_books;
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

drop policy if exists cs_select on public.collection_saves;
create policy cs_select on public.collection_saves
  for select using (user_id = (select auth.uid()));

drop policy if exists cs_insert on public.collection_saves;
create policy cs_insert on public.collection_saves
  for insert with check (
    user_id = (select auth.uid())
    and not (select public.is_banned())
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and (c.is_public or c.owner_id = (select auth.uid()))
    )
  );

drop policy if exists cs_delete on public.collection_saves;
create policy cs_delete on public.collection_saves
  for delete using (user_id = (select auth.uid()));

-- Keep reading_progress / likes / bookmarks / reviews aligned with private books rule
drop policy if exists likes_insert on public.book_likes;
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

drop policy if exists bm_insert on public.bookmarks;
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

-- ── 8. Storage Policies (avatars + covers buckets) ───────────────────────────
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

-- ── 9. Least-Privilege Grants & Function Execute Permissions ─────────────────
revoke all on public.author_follows, public.creator_follows from anon;
revoke truncate, references, trigger on public.authors, public.author_follows, public.creator_follows,
  public.collections, public.collection_books, public.collection_saves from authenticated;

grant select on public.authors, public.collections, public.collection_books,
  public.public_profiles, public.category_counts, public.category_tree,
  public.book_requests, public.books, public.categories, public.tags, public.book_tags,
  public.announcements, public.site_settings, public.book_reviews, public.review_feed
  to anon;

grant select, insert, update, delete on public.author_follows, public.creator_follows,
  public.collections, public.collection_books, public.collection_saves to authenticated;
grant select, insert, update on public.authors to authenticated;

grant execute on function
  public.get_public_profile(text),
  public.get_creator_follow_state(uuid),
  public.get_author_follower_count(text),
  public.get_public_collections(text, text, boolean, text, int, int),
  public.get_public_collections_by_owner(uuid, int),
  public.get_collection_detail(text),
  public.inc_collection_view(uuid),
  public.search_books(text, text, text, text, text, int, int, bigint),
  public.trending_books(int, int),
  public.related_books(uuid, int),
  public.top_requests(text, text, bigint, int, int)
  to anon, authenticated;

grant execute on function
  public.toggle_collection_save(uuid),
  public.reorder_collection_books(uuid, uuid[])
  to authenticated;
