/**
 * Collections & Somogro Data Layer
 * Uses Supabase RPCs/tables with graceful schema-adaptive fallbacks
 * so both base and upgraded SQL schemas work seamlessly.
 */

import { supabase, searchBooks } from './supabase';
import {
  cached,
  cachedSWR,
  emitCollectionsChanged,
  getAuthCacheScope,
  invalidate,
  userCacheKey,
} from './cache';
import type {
  Book,
  BookCollection,
  CollectionAccentTone,
  CollectionBookItem,
  CollectionKind,
  CollectionPreviewBook,
} from '../types';

const META_STORAGE_KEY = 'ebookbd_collection_meta_v1';

type LocalMetaMap = Record<
  string,
  {
    kind?: CollectionKind;
    author_focus?: string | null;
    accent_tone?: CollectionAccentTone;
    items?: Record<string, { volume_label?: string | null; curator_note?: string | null }>;
  }
>;

function readLocalMeta(): LocalMetaMap {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalMeta(next: LocalMetaMap): void {
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

function mergeLocalMeta(c: BookCollection): BookCollection {
  const meta = readLocalMeta()[c.id];
  if (!meta) return c;
  return {
    ...c,
    kind: c.kind || meta.kind || 'somogro',
    author_focus: c.author_focus ?? meta.author_focus ?? null,
    accent_tone: c.accent_tone || meta.accent_tone || 'evergreen',
    items: c.items?.map((item) => {
      const m = meta.items?.[item.book_id];
      if (!m) return item;
      return {
        ...item,
        volume_label: item.volume_label ?? m.volume_label ?? null,
        curator_note: item.curator_note ?? m.curator_note ?? null,
      };
    }),
  };
}

let getPublicCollectionsRpcAvailable: boolean | null = null;
let getCollectionDetailRpcAvailable: boolean | null = null;
let reorderCollectionBooksRpcAvailable: boolean | null = null;
let toggleCollectionSaveRpcAvailable: boolean | null = null;
const checkedEmptyPreviewIds = new Set<string>();

function isMissingSchemaError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const status = Number(err.status || 0);
  const msg = String(err.message || '').toLowerCase();
  return (
    status === 404 ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === '42883' ||
    code === '42P01' ||
    msg.includes('could not find') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

const BOOK_JOIN_FIELDS =
  'id, title, author, category, category_id, language, cover_url, size_bytes, pages, status, is_private, uploader_id, download_count, view_count, like_count, rating_avg, rating_count, is_featured, created_at';

function normalizeCollectionRow(raw: any, publicOnly = true): BookCollection {
  const itemsRaw: any[] = Array.isArray(raw.collection_books)
    ? raw.collection_books
    : Array.isArray(raw.items)
      ? raw.items
      : [];

  const sortedItems: CollectionBookItem[] = itemsRaw
    .filter((it) => {
      if (!it) return false;
      const b = it.book || it.books;
      if (!b) return false;
      if (publicOnly && ((b.status && b.status !== 'approved') || b.is_private)) return false;
      return true;
    })
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((it, idx) => ({
      collection_id: it.collection_id || raw.id,
      book_id: it.book_id || it.book?.id || it.books?.id,
      position: it.position ?? idx + 1,
      volume_label: it.volume_label ?? null,
      curator_note: it.curator_note ?? null,
      added_at: it.added_at || raw.created_at,
      book: (it.book || it.books) as Book,
    }));

  const previewCovers: CollectionPreviewBook[] =
    sortedItems.length > 0
      ? sortedItems.slice(0, 250).map((it) => ({
          book_id: it.book.id,
          title: it.book.title,
          author: it.book.author,
          cover_url: it.book.cover_url,
          category: it.book.category,
        }))
      : Array.isArray(raw.preview_covers)
        ? raw.preview_covers
        : [];

  return mergeLocalMeta({
    id: raw.id,
    owner_id: raw.owner_id,
    slug: raw.slug ?? null,
    name: raw.name || 'বুকলিস্ট',
    description: raw.description ?? null,
    kind: raw.kind || 'series',
    author_focus: raw.author_focus ?? null,
    cover_url: raw.cover_url ?? null,
    accent_tone: raw.accent_tone || 'evergreen',
    is_public: Boolean(raw.is_public),
    is_featured: Boolean(raw.is_featured),
    featured_order: raw.featured_order ?? null,
    profile_pinned: Boolean(raw.profile_pinned),
    profile_order: typeof raw.profile_order === 'number' ? raw.profile_order : 0,
    book_count: typeof raw.book_count === 'number' ? raw.book_count : sortedItems.length,
    save_count: typeof raw.save_count === 'number' ? raw.save_count : 0,
    view_count: typeof raw.view_count === 'number' ? raw.view_count : 0,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    owner_name: raw.owner_name ?? raw.profiles?.display_name ?? null,
    owner_username: raw.owner_username ?? raw.profiles?.username ?? null,
    owner_avatar: raw.owner_avatar ?? raw.profiles?.avatar_url ?? null,
    i_saved: Boolean(raw.i_saved),
    preview_covers: previewCovers,
    items: sortedItems.length > 0 ? sortedItems : undefined,
  });
}

async function hydrateMissingPreviewCovers(collections: BookCollection[]): Promise<BookCollection[]> {
  const truncatedIds = collections
    .filter((c) => {
      if (c.isSamplePreview || c.book_count <= 0) return false;
      const previewLen = c.preview_covers?.length || 0;
      if (previewLen >= 250 && c.book_count > previewLen) return true;
      return previewLen === 0 && !checkedEmptyPreviewIds.has(c.id);
    })
    .map((c) => c.id);

  if (truncatedIds.length === 0) return collections;
  for (const id of truncatedIds) checkedEmptyPreviewIds.add(id);
  if (checkedEmptyPreviewIds.size > 300) checkedEmptyPreviewIds.clear();

  try {
    const { data, error } = await supabase
      .from('collection_books')
      .select('collection_id, book_id, position, books(id, title, author, category, cover_url, status, is_private)')
      .in('collection_id', truncatedIds)
      .order('position', { ascending: true })
      .limit(Math.min(truncatedIds.length * 60, 480));

    if (error || !Array.isArray(data) || data.length === 0) return collections;

    const byColl = new Map<string, CollectionPreviewBook[]>();
    for (const row of data as any[]) {
      const b = Array.isArray(row.books) ? row.books[0] : row.books;
      if (!b || (b.status && b.status !== 'approved') || b.is_private) continue;
      const list = byColl.get(row.collection_id) || [];
      list.push({
        book_id: b.id,
        title: b.title,
        author: b.author,
        cover_url: b.cover_url,
        category: b.category,
      });
      byColl.set(row.collection_id, list);
    }

    return collections.map((c) => {
      const full = byColl.get(c.id);
      if (!full || full.length === 0) return c;
      return {
        ...c,
        preview_covers: full,
      };
    });
  } catch {
    return collections;
  }
}

export interface GetPublicCollectionsOptions {
  kind?: CollectionKind | 'all';
  q?: string;
  featuredOnly?: boolean;
  sort?: 'popular' | 'newest' | 'books' | 'featured';
  limit?: number;
  offset?: number;
}

export async function getPublicCollections(
  options: GetPublicCollectionsOptions = {}
): Promise<BookCollection[]> {
  const {
    kind = 'all',
    q = '',
    featuredOnly = false,
    sort = 'popular',
    limit = 18,
    offset = 0,
  } = options;

  const cacheKey = `collections:pub:${getAuthCacheScope()}:${kind}:${q.trim()}:${featuredOnly ? 1 : 0}:${sort}:${limit}:${offset}`;

  return cachedSWR(
    cacheKey,
    60_000,
    300_000,
    async () => {
    // 1. Try optimized collections directory RPC
    if (getPublicCollectionsRpcAvailable !== false) {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_collections', {
        p_kind: kind === 'all' ? null : kind,
        p_q: q.trim() || null,
        p_featured: featuredOnly ? true : null,
        p_sort: sort,
        p_limit: limit,
        p_offset: offset,
      });

      if (!rpcErr && Array.isArray(rpcData)) {
        getPublicCollectionsRpcAvailable = true;
        const normalized = rpcData.map((row) => normalizeCollectionRow(row));
        return hydrateMissingPreviewCovers(normalized);
      }
      if (isMissingSchemaError(rpcErr)) {
        getPublicCollectionsRpcAvailable = false;
      }
    }

    // 2. Fallback to direct table select
    let query = supabase
      .from('collections')
      .select(
        `*, profiles(display_name, avatar_url), collection_books(book_id, position, added_at, books(${BOOK_JOIN_FIELDS}))`
      )
      .eq('is_public', true)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const trimmedQ = q.trim();
    if (trimmedQ) {
      query = query.ilike('name', `%${trimmedQ}%`);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaError(error)) return [];
      throw error;
    }

    let rows = (data || []).map((row) => normalizeCollectionRow(row));
    if (kind !== 'all') {
      rows = rows.filter((c) => c.kind === kind);
    }
    if (featuredOnly) {
      rows = rows.filter((c) => c.is_featured);
    }
    if (sort === 'books') {
      rows.sort((a, b) => b.book_count - a.book_count);
    } else if (sort === 'popular') {
      rows.sort((a, b) => b.save_count - a.save_count || b.book_count - a.book_count);
    }
    return rows;
  },
    { persistL2: getAuthCacheScope() === 'anon' && !q.trim() }
  );
}

let getPublicCollectionsByOwnerRpcAvailable: boolean | null = null;

export async function getPublicCollectionsByOwner(
  ownerId: string,
  limit = 24
): Promise<BookCollection[]> {
  if (!ownerId) return [];
  const cacheKey = `collections:owner:${getAuthCacheScope()}:${ownerId}:${limit}`;
  return cached(cacheKey, 35_000, async () => {
    // 1. Prefer hardened security definer RPC (works cleanly for anon + returns profile_pinned & owner_username)
    if (getPublicCollectionsByOwnerRpcAvailable !== false) {
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_collections_by_owner', {
          p_owner_id: ownerId,
          p_limit: limit,
        });
        if (!rpcErr && Array.isArray(rpcData)) {
          getPublicCollectionsByOwnerRpcAvailable = true;
          const normalized = rpcData.map((row) => normalizeCollectionRow(row));
          return hydrateMissingPreviewCovers(normalized);
        }
        if (isMissingSchemaError(rpcErr)) {
          getPublicCollectionsByOwnerRpcAvailable = false;
        }
      } catch {
        // fallback below
      }
    }

    // 2. Fallback direct table select (note: anon cannot join private profiles table, so use public-safe query)
    try {
      const { data, error } = await supabase
        .from('collections')
        .select(
          `*, collection_books(book_id, position, added_at, books(${BOOK_JOIN_FIELDS}))`
        )
        .eq('owner_id', ownerId)
        .eq('is_public', true)
        .order('updated_at', { ascending: false })
        .limit(limit);

      if (error) {
        if (isMissingSchemaError(error)) return [];
        throw error;
      }
      const rows = (data || []).map((row) => normalizeCollectionRow(row));
      rows.sort((a, b) => {
        const pinDiff = Number(Boolean(b.profile_pinned)) - Number(Boolean(a.profile_pinned));
        if (pinDiff !== 0) return pinDiff;
        const ordDiff = (a.profile_order ?? 0) - (b.profile_order ?? 0);
        if (ordDiff !== 0) return ordDiff;
        return (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at);
      });
      return hydrateMissingPreviewCovers(rows);
    } catch {
      return [];
    }
  });
}

export async function getMyCollections(userId: string): Promise<{
  owned: BookCollection[];
  saved: BookCollection[];
}> {
  return cached(userCacheKey(userId, 'collections:mine'), 25_000, async () => {
    const { data: ownedRows, error: ownedErr } = await supabase
      .from('collections')
      .select(
        `*, collection_books(book_id, position, added_at, books(${BOOK_JOIN_FIELDS}))`
      )
      .eq('owner_id', userId)
      .order('updated_at', { ascending: false });

    if (ownedErr && !isMissingSchemaError(ownedErr)) {
      throw ownedErr;
    }

    const owned = (ownedRows || []).map((row) => normalizeCollectionRow(row, false));
    owned.sort((a, b) => {
      const pinDiff = Number(Boolean(b.profile_pinned)) - Number(Boolean(a.profile_pinned));
      if (pinDiff !== 0) return pinDiff;
      const ordDiff = (a.profile_order ?? 0) - (b.profile_order ?? 0);
      if (ordDiff !== 0) return ordDiff;
      return (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at);
    });

    let saved: BookCollection[] = [];
    try {
      const { data: saveRows, error: saveErr } = await supabase
        .from('collection_saves')
        .select(
          `collection_id, collections(*, profiles(display_name, avatar_url), collection_books(book_id, position, added_at, books(${BOOK_JOIN_FIELDS})))`
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (!saveErr && Array.isArray(saveRows)) {
        saved = saveRows
          .filter((r: any) => Boolean(r.collections))
          .map((r: any) => ({ ...normalizeCollectionRow(r.collections), i_saved: true }));
      }
    } catch {
      // collection_saves table not yet migrated
    }

    return { owned, saved };
  });
}

export async function getCollectionDetail(idOrSlug: string): Promise<BookCollection | null> {
  return cached(`collections:detail:${getAuthCacheScope()}:${idOrSlug}`, 20_000, async () => {
    if (getCollectionDetailRpcAvailable !== false) {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_collection_detail', {
        p_id_or_slug: idOrSlug,
      });

      if (!rpcErr && rpcData) {
        getCollectionDetailRpcAvailable = true;
        return normalizeCollectionRow(rpcData, false);
      }
      if (isMissingSchemaError(rpcErr)) {
        getCollectionDetailRpcAvailable = false;
      }
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    let query = supabase
      .from('collections')
      .select(
        `*, profiles(display_name, username, avatar_url), collection_books(collection_id, book_id, position, added_at, books(${BOOK_JOIN_FIELDS}))`
      );

    query = isUuid ? query.eq('id', idOrSlug) : query.eq('slug', idOrSlug);
    const { data, error } = await query.maybeSingle();

    if (error) {
      if (isMissingSchemaError(error) || String(error.code || '') === '22P02') {
        return null;
      }
      throw error;
    }
    if (!data) return null;
    return normalizeCollectionRow(data, false);
  });
}

export interface CreateCollectionPayload {
  name: string;
  description?: string | null;
  kind?: CollectionKind;
  author_focus?: string | null;
  accent_tone?: CollectionAccentTone;
  cover_url?: string | null;
  is_public: boolean;
  profile_pinned?: boolean;
  profile_order?: number;
}

export async function createCollection(
  ownerId: string,
  payload: CreateCollectionPayload
): Promise<BookCollection> {
  const baseRow = {
    owner_id: ownerId,
    name: payload.name.trim(),
    description: payload.description?.trim() || null,
    is_public: payload.is_public,
  };

  const extendedRow = {
    ...baseRow,
    kind: payload.kind || 'somogro',
    author_focus: payload.author_focus?.trim() || null,
    accent_tone: payload.accent_tone || 'evergreen',
    cover_url: payload.cover_url || null,
    ...(payload.profile_pinned !== undefined ? { profile_pinned: payload.profile_pinned } : {}),
    ...(payload.profile_order !== undefined ? { profile_order: payload.profile_order } : {}),
  };

  let res = await supabase.from('collections').insert(extendedRow).select().single();
  if (res.error && isMissingSchemaError(res.error)) {
    res = await supabase.from('collections').insert(baseRow).select().single();
  }

  if (res.error) throw res.error;

  const meta = readLocalMeta();
  meta[res.data.id] = {
    kind: payload.kind || 'somogro',
    author_focus: payload.author_focus?.trim() || null,
    accent_tone: payload.accent_tone || 'evergreen',
  };
  writeLocalMeta(meta);

  invalidate(userCacheKey(ownerId, 'collections:'), false);
  invalidate(`collections:owner:`, false);
  emitCollectionsChanged();
  return normalizeCollectionRow(res.data);
}

export async function updateCollection(
  collectionId: string,
  ownerId: string,
  updates: Partial<CreateCollectionPayload>
): Promise<BookCollection> {
  const baseUpdates: Record<string, any> = {};
  if (updates.name !== undefined) baseUpdates.name = updates.name.trim();
  if (updates.description !== undefined) baseUpdates.description = updates.description?.trim() || null;
  if (updates.is_public !== undefined) baseUpdates.is_public = updates.is_public;

  const extendedUpdates: Record<string, any> = { ...baseUpdates };
  if (updates.kind !== undefined) extendedUpdates.kind = updates.kind;
  if (updates.author_focus !== undefined) extendedUpdates.author_focus = updates.author_focus?.trim() || null;
  if (updates.accent_tone !== undefined) extendedUpdates.accent_tone = updates.accent_tone;
  if (updates.cover_url !== undefined) extendedUpdates.cover_url = updates.cover_url;
  if (updates.profile_pinned !== undefined) extendedUpdates.profile_pinned = updates.profile_pinned;
  if (updates.profile_order !== undefined) extendedUpdates.profile_order = updates.profile_order;

  let res = await supabase
    .from('collections')
    .update(extendedUpdates)
    .eq('id', collectionId)
    .select()
    .single();

  if (res.error && isMissingSchemaError(res.error) && Object.keys(baseUpdates).length > 0) {
    res = await supabase
      .from('collections')
      .update(baseUpdates)
      .eq('id', collectionId)
      .select()
      .single();
  }

  if (res.error) throw res.error;

  const meta = readLocalMeta();
  meta[collectionId] = {
    ...(meta[collectionId] || {}),
    ...(updates.kind ? { kind: updates.kind } : {}),
    ...(updates.author_focus !== undefined ? { author_focus: updates.author_focus } : {}),
    ...(updates.accent_tone ? { accent_tone: updates.accent_tone } : {}),
  };
  writeLocalMeta(meta);

  invalidate(userCacheKey(ownerId, 'collections:'), false);
  invalidate(`collections:owner:`, false);
  invalidate(`collections:detail:`, false);
  emitCollectionsChanged();
  return normalizeCollectionRow(res.data);
}

export async function reorderProfileCollections(
  ownerId: string,
  orderedIds: string[]
): Promise<void> {
  await Promise.all(
    orderedIds.map((id, idx) =>
      supabase
        .from('collections')
        .update({ profile_order: idx + 1 })
        .eq('id', id)
        .eq('owner_id', ownerId)
    )
  );
  invalidate(userCacheKey(ownerId, 'collections:'), false);
  invalidate(`collections:owner:`, false);
  emitCollectionsChanged();
}

export async function deleteCollection(collectionId: string, ownerId: string): Promise<void> {
  const { error } = await supabase.from('collections').delete().eq('id', collectionId);
  if (error) throw error;
  invalidate(userCacheKey(ownerId, 'collections:'), false);
  emitCollectionsChanged();
}

export async function addBookToCollection(
  collectionId: string,
  bookId: string,
  ownerId: string,
  options?: { volume_label?: string | null; curator_note?: string | null; position?: number }
): Promise<void> {
  const baseRow = {
    collection_id: collectionId,
    book_id: bookId,
    position: options?.position ?? 0,
  };
  const extendedRow = {
    ...baseRow,
    volume_label: options?.volume_label?.trim() || null,
    curator_note: options?.curator_note?.trim() || null,
  };

  let res = await supabase
    .from('collection_books')
    .upsert(extendedRow, { onConflict: 'collection_id,book_id' });

  if (res.error && isMissingSchemaError(res.error)) {
    res = await supabase
      .from('collection_books')
      .upsert(baseRow, { onConflict: 'collection_id,book_id' });
  }
  if (res.error) throw res.error;

  if (options?.volume_label || options?.curator_note) {
    const meta = readLocalMeta();
    const cur = meta[collectionId] || {};
    cur.items = {
      ...(cur.items || {}),
      [bookId]: {
        volume_label: options.volume_label?.trim() || null,
        curator_note: options.curator_note?.trim() || null,
      },
    };
    meta[collectionId] = cur;
    writeLocalMeta(meta);
  }

  checkedEmptyPreviewIds.delete(collectionId);
  invalidate(userCacheKey(ownerId, 'collections:'), false);
  emitCollectionsChanged();
}

export async function updateCollectionBookItem(
  collectionId: string,
  bookId: string,
  ownerId: string,
  updates: { volume_label?: string | null; curator_note?: string | null }
): Promise<void> {
  const payload = {
    volume_label: updates.volume_label?.trim() || null,
    curator_note: updates.curator_note?.trim() || null,
  };

  const { error } = await supabase
    .from('collection_books')
    .update(payload)
    .eq('collection_id', collectionId)
    .eq('book_id', bookId);

  if (error && !isMissingSchemaError(error)) {
    throw error;
  }

  const meta = readLocalMeta();
  const cur = meta[collectionId] || {};
  cur.items = { ...(cur.items || {}), [bookId]: payload };
  meta[collectionId] = cur;
  writeLocalMeta(meta);

  invalidate(userCacheKey(ownerId, 'collections:'), false);
  emitCollectionsChanged();
}

export async function removeBookFromCollection(
  collectionId: string,
  bookId: string,
  ownerId: string
): Promise<void> {
  const { error } = await supabase
    .from('collection_books')
    .delete()
    .eq('collection_id', collectionId)
    .eq('book_id', bookId);

  if (error) throw error;
  invalidate(userCacheKey(ownerId, 'collections:'), false);
  emitCollectionsChanged();
}

export async function reorderCollectionBooks(
  collectionId: string,
  bookIds: string[],
  ownerId: string
): Promise<void> {
  let fellBack = reorderCollectionBooksRpcAvailable === false;
  if (reorderCollectionBooksRpcAvailable !== false) {
    const { error: rpcErr } = await supabase.rpc('reorder_collection_books', {
      p_collection_id: collectionId,
      p_book_ids: bookIds,
    });
    if (!rpcErr) {
      reorderCollectionBooksRpcAvailable = true;
    } else if (isMissingSchemaError(rpcErr)) {
      reorderCollectionBooksRpcAvailable = false;
      fellBack = true;
    } else {
      throw rpcErr;
    }
  }

  if (fellBack) {
    await Promise.all(
      bookIds.map((id, idx) =>
        supabase
          .from('collection_books')
          .update({ position: idx + 1 })
          .eq('collection_id', collectionId)
          .eq('book_id', id)
      )
    );
  }

  invalidate(userCacheKey(ownerId, 'collections:'), false);
  emitCollectionsChanged();
}

export async function toggleCollectionSave(
  collectionId: string,
  userId: string
): Promise<{ saved: boolean; save_count: number }> {
  if (toggleCollectionSaveRpcAvailable !== false) {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('toggle_collection_save', {
      p_collection_id: collectionId,
    });

    if (!rpcErr && rpcData) {
      toggleCollectionSaveRpcAvailable = true;
      invalidate(userCacheKey(userId, 'collections:'), false);
      emitCollectionsChanged();
      return rpcData as { saved: boolean; save_count: number };
    }
    if (isMissingSchemaError(rpcErr)) {
      toggleCollectionSaveRpcAvailable = false;
    }
  }

  // Fallback for direct table
  const { data: existing } = await supabase
    .from('collection_saves')
    .select('collection_id')
    .eq('user_id', userId)
    .eq('collection_id', collectionId)
    .maybeSingle();

  if (existing) {
    await supabase
      .from('collection_saves')
      .delete()
      .eq('user_id', userId)
      .eq('collection_id', collectionId);
    invalidate(userCacheKey(userId, 'collections:'), false);
    emitCollectionsChanged();
    return { saved: false, save_count: 0 };
  } else {
    const { error } = await supabase
      .from('collection_saves')
      .insert({ user_id: userId, collection_id: collectionId });
    if (error) throw error;
    invalidate(userCacheKey(userId, 'collections:'), false);
    emitCollectionsChanged();
    return { saved: true, save_count: 1 };
  }
}

export async function getBookCollectionIds(userId: string, bookId: string): Promise<string[]> {
  try {
    const { data, error } = await supabase
      .from('collection_books')
      .select('collection_id, collections!inner(owner_id)')
      .eq('book_id', bookId)
      .eq('collections.owner_id', userId);
    if (error || !data) return [];
    return data.map((r: any) => r.collection_id);
  } catch {
    return [];
  }
}

export async function getBookPublicCollections(bookId: string): Promise<BookCollection[]> {
  return cached(`collections:for_book:${getAuthCacheScope()}:${bookId}`, 30_000, async () => {
    try {
      const { data, error } = await supabase
        .from('collection_books')
        .select(
          `collection_id, collections!inner(*, profiles(display_name, avatar_url), collection_books(book_id, position, added_at, books(${BOOK_JOIN_FIELDS})))`
        )
        .eq('book_id', bookId)
        .eq('collections.is_public', true)
        .limit(8);

      if (error || !Array.isArray(data)) return [];
      const seen = new Set<string>();
      const out: BookCollection[] = [];
      for (const row of data as any[]) {
        if (!row.collections || seen.has(row.collections.id)) continue;
        seen.add(row.collections.id);
        out.push(normalizeCollectionRow(row.collections));
      }
      return out;
    } catch {
      return [];
    }
  });
}

/**
 * Dynamically groups real approved catalog books by category/author into
 * non-persisted preview Booklists/Playlists when public collections haven't been created yet.
 */
export async function buildCatalogPreviewCollections(): Promise<BookCollection[]> {
  return cached(
    'collections:catalog_preview',
    120_000,
    async () => {
      const books = await searchBooks({ sort: 'popular', limit: 24 });
      if (!books || books.length === 0) return [];

      const groups = new Map<string, Book[]>();
      for (const b of books) {
        const key = (b.category || 'নির্বাচিত বই').trim();
        const arr = groups.get(key) || [];
        arr.push(b);
        groups.set(key, arr);
      }

      const tones: CollectionAccentTone[] = ['evergreen', 'rust', 'indigo', 'amber', 'crimson'];
      const kinds: CollectionKind[] = ['series', 'somogro', 'curated'];

      return Array.from(groups.entries())
        .filter(([, list]) => list.length >= 1)
        .slice(0, 6)
        .map(([cat, list], idx): BookCollection => ({
          id: `preview-${idx + 1}`,
          owner_id: '',
          slug: `preview-${idx + 1}`,
          name: `${cat} — প্লেলিস্ট`,
          description: `${cat} বিষয়ের নির্বাচিত ${list.length}টি বইয়ের ধারাবাহিক পাঠ্য প্লেলিস্ট।`,
          kind: kinds[idx % kinds.length],
          author_focus: list[0]?.author || cat,
          accent_tone: tones[idx % tones.length],
          is_public: true,
          is_featured: idx === 0,
          book_count: list.length,
          save_count: 0,
          created_at: list[0]?.created_at || new Date().toISOString(),
          owner_name: 'OpenShelf Library',
          preview_covers: list.slice(0, 250).map((b) => ({
            book_id: b.id,
            title: b.title,
            author: b.author,
            cover_url: b.cover_url,
            category: b.category,
          })),
          items: list.map((b, pos) => ({
            collection_id: `preview-${idx + 1}`,
            book_id: b.id,
            position: pos + 1,
            volume_label: `পর্ব ${pos + 1}`,
            curator_note: null,
            added_at: b.created_at,
            book: b,
          })),
          isSamplePreview: true,
        }));
    },
    { shouldCache: (rows) => rows.length > 0 }
  );
}
