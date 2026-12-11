-- ============================================================================
-- e-bookBd — Book Collections & Somogro (বইয়ের সমগ্র ও সংকলন) SQL Schema
-- Compatible & Idempotent upgrade over public.collections & public.collection_books
-- Target: Supabase PostgreSQL 15+
-- ============================================================================

-- 1. Upgrade public.collections with Somogro / Series / Curated metadata
create table if not exists public.collections (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 100),
  description text check (char_length(description) <= 500),
  is_public   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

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

-- Safe constraint upgrades (drop & re-add so re-running never fails)
alter table public.collections drop constraint if exists collections_kind_chk;
alter table public.collections
  add constraint collections_kind_chk
  check (kind in ('somogro', 'series', 'curated', 'reading_list'));

alter table public.collections drop constraint if exists collections_accent_tone_chk;
alter table public.collections
  add constraint collections_accent_tone_chk
  check (accent_tone in ('evergreen', 'rust', 'indigo', 'amber', 'crimson'));

alter table public.collections drop constraint if exists collections_author_focus_chk;
alter table public.collections
  add constraint collections_author_focus_chk
  check (author_focus is null or char_length(author_focus) <= 120);

-- Indexes for fast directory browsing, search, and featured shelves
create unique index if not exists collections_slug_uq
  on public.collections (slug)
  where slug is not null;

create index if not exists collections_owner_idx
  on public.collections (owner_id, created_at desc);

create index if not exists collections_public_kind_idx
  on public.collections (kind, is_featured desc, save_count desc, created_at desc)
  where is_public = true;

create index if not exists collections_featured_idx
  on public.collections (featured_order asc nulls last, created_at desc)
  where is_public = true and is_featured = true;

create index if not exists collections_search_tsv_idx
  on public.collections
  using gin (to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(author_focus, '') || ' ' || coalesce(description, '')));

-- 2. Upgrade public.collection_books with volume labels & curatorial notes
create table if not exists public.collection_books (
  collection_id uuid not null references public.collections(id) on delete cascade,
  book_id       uuid not null references public.books(id)       on delete cascade,
  position      int not null default 0,
  added_at      timestamptz not null default now(),
  primary key (collection_id, book_id)
);

alter table public.collection_books
  add column if not exists volume_label text,
  add column if not exists curator_note text;

alter table public.collection_books drop constraint if exists cb_volume_label_chk;
alter table public.collection_books
  add constraint cb_volume_label_chk
  check (volume_label is null or char_length(volume_label) <= 40);

alter table public.collection_books drop constraint if exists cb_curator_note_chk;
alter table public.collection_books
  add constraint cb_curator_note_chk
  check (curator_note is null or char_length(curator_note) <= 280);

create index if not exists cb_book_idx
  on public.collection_books (book_id);

create index if not exists cb_collection_pos_idx
  on public.collection_books (collection_id, position asc, added_at asc);

-- 3. New table: public.collection_saves (Save / Follow a public Somogro)
create table if not exists public.collection_saves (
  user_id       uuid not null references public.profiles(id)    on delete cascade,
  collection_id uuid not null references public.collections(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (user_id, collection_id)
);

create index if not exists collection_saves_coll_idx
  on public.collection_saves (collection_id, created_at desc);

-- 4. Triggers: Slug generation, Staff-only featured guard, Limits & Counter Sync

-- Helper: touch updated_at
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists collections_touch on public.collections;
create trigger collections_touch
  before update on public.collections
  for each row execute function public.touch_updated_at();

-- Auto-slug + guard featured/counters on collections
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

    -- Only staff can feature collections or seed counters directly
    if not coalesce(public.is_staff(), false) then
      new.is_featured := false;
      new.featured_order := null;
    end if;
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
drop trigger if exists collections_before_write_trg on public.collections;
create trigger collections_before_write_trg
  before insert or update on public.collections
  for each row execute function public.collections_before_write();

-- Guard collection_books: max 250 books per collection + default next position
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
create trigger cb_before_insert_trg
  before insert on public.collection_books
  for each row execute function public.collection_books_before_insert();

-- Keep collections.book_count synchronized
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
create trigger cb_sync_count_trg
  after insert or delete or update of collection_id on public.collection_books
  for each row execute function public.sync_collection_book_count();

-- Keep collections.save_count synchronized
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
create trigger cs_sync_count_trg
  after insert or delete on public.collection_saves
  for each row execute function public.sync_collection_save_count();

-- 5. Backfill existing collections (slug + book_count + save_count)
update public.collections c
set
  slug = coalesce(
    c.slug,
    left(coalesce(nullif(btrim(regexp_replace(lower(btrim(c.name)), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'somogro'), 48)
      || '-' || substr(replace(c.id::text, '-', ''), 1, 6)
  ),
  book_count = (select count(*)::int from public.collection_books cb where cb.collection_id = c.id),
  save_count = (select count(*)::int from public.collection_saves cs where cs.collection_id = c.id);

-- 6. Row Level Security (RLS)
alter table public.collections      enable row level security;
alter table public.collection_books enable row level security;
alter table public.collection_saves enable row level security;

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

-- 7. RPCs for Fast Single-Round-Trip Collection Queries & Mutations

-- 7a. Directory query with preview covers (up to 4 covers per collection) & curator info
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
  book_count     int,
  save_count     int,
  view_count     int,
  created_at     timestamptz,
  updated_at     timestamptz,
  owner_name     text,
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
    c.book_count,
    c.save_count,
    c.view_count,
    c.created_at,
    c.updated_at,
    p.display_name as owner_name,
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
        join public.books b2 on b2.id = cb2.book_id and b2.status = 'approved'
        where cb2.collection_id = c.id
        order by cb2.position asc, cb2.added_at asc
        limit 250
      ) cb
      join public.books b on b.id = cb.book_id
    ), '[]'::jsonb) as preview_covers
  from public.collections c
  left join public.profiles p on p.id = c.owner_id
  where c.is_public = true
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

-- 7b. Collection Detail by UUID or slug (single round-trip)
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
    and (b.status = 'approved' or b.uploader_id = v_uid or coalesce(public.is_staff(), false));

  return to_jsonb(v_coll) || jsonb_build_object('items', v_items);
end $$;

-- 7c. Atomic save/unsave toggle
create or replace function public.toggle_collection_save(p_collection_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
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

-- 7d. Atomic book order update (owner/staff only)
create or replace function public.reorder_collection_books(
  p_collection_id uuid,
  p_book_ids      uuid[]
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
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

-- 7e. Safe view counter increment
create or replace function public.inc_collection_view(p_collection_id uuid)
returns void
language sql security definer set search_path = public as $$
  update public.collections
  set view_count = view_count + 1
  where id = p_collection_id and is_public = true;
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
  order by c.profile_pinned desc, c.profile_order asc, c.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 24), 60));
$$;

grant execute on function public.get_public_collections(text, text, boolean, text, int, int) to anon, authenticated;
grant execute on function public.get_public_collections_by_owner(uuid, int) to anon, authenticated;
grant execute on function public.get_collection_detail(text) to anon, authenticated;
grant execute on function public.toggle_collection_save(uuid) to authenticated;
grant execute on function public.reorder_collection_books(uuid, uuid[]) to authenticated;
grant execute on function public.inc_collection_view(uuid) to anon, authenticated;
