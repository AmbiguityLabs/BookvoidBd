/**
 * Supabase Live Data Layer
 * Directly interfaces with https://msuetondmaoivismldpy.supabase.co
 * Implements multi-tier cached queries, SWR, lean column projections,
 * offset pagination (limit + 1), and strict mutation cache invalidation.
 */

import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config';
import { makePortraitCover } from '../utils/image';
import {
  cached,
  cachedSWR,
  emitCategoriesChanged,
  emitRequestsChanged,
  emitSiteSettingsChanged,
  getAuthCacheScope,
  invalidate,
  invalidateCatalogCaches,
  prefetch,
  primeCache,
  userCacheKey,
} from './cache';
import type {
  Book,
  Category,
  Tag,
  BookReview,
  ContinueReadingItem,
  Bookmark,
  PageMark,
  PageMarkColor,
  NormalizedRect,
  Report,
  AdminStats,
  Announcement,
  SiteSettings,
  ReportTargetType,
  ReportReason,
  Profile,
  BookRequest,
  HistoryItem,
  AuthorSummary,
  BookArchiveMetaUpdate,
} from '../types';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/**
 * Lean projection for catalog cards and list rows (omits heavy synopsis/sha256/file_url blobs).
 * BookDetailScreen hydrates full record via getBookById() when description is missing.
 */
const BOOK_LIST_COLUMNS = [
  'id',
  'title',
  'author',
  'category',
  'category_id',
  'description',
  'language',
  'cover_url',
  'size_bytes',
  'pages',
  'status',
  'reject_reason',
  'uploader_id',
  'download_count',
  'view_count',
  'like_count',
  'rating_avg',
  'rating_count',
  'is_featured',
  'featured_order',
  'is_private',
  'created_at',
].join(', ');

const BOOK_PENDING_COLUMNS = `${BOOK_LIST_COLUMNS}, sha256`;

const BOOK_META_STORAGE_KEY = 'ebookbd_book_meta_v1';
const AUTHOR_META_STORAGE_KEY = 'ebookbd_author_meta_v1';
const ARCHIVE_META_RE = /\n?<!--ebookbd-meta:([\s\S]*?)-->\s*$/;

interface CompactBookMeta {
  y?: number | null;
  d?: string | null;
  en?: number | null;
  el?: string | null;
  p?: string | null;
  w?: string | null;
  aa?: string | null;
  t?: string[] | null;
}

export interface GlobalLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const GLOBAL_BOOK_LANGUAGES: GlobalLanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية' },
  { code: 'fr', label: 'French', nativeLabel: 'Français' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português' },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語' },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어' },
  { code: 'ru', label: 'Russian', nativeLabel: 'Русский' },
  { code: 'tr', label: 'Turkish', nativeLabel: 'Türkçe' },
  { code: 'it', label: 'Italian', nativeLabel: 'Italiano' },
  { code: 'id', label: 'Indonesian', nativeLabel: 'Bahasa Indonesia' },
  { code: 'fa', label: 'Persian', nativeLabel: 'فارسی' },
  { code: 'other', label: 'Other', nativeLabel: 'Other' },
];

export function getBookLanguageLabel(code: string | null | undefined, uiLang: 'en' | 'bn' = 'en'): string {
  const clean = (code || '').trim().toLowerCase();
  if (!clean) return '';
  const found = GLOBAL_BOOK_LANGUAGES.find((l) => l.code === clean);
  if (found) {
    return uiLang === 'bn' && found.code === 'bn' ? 'বাংলা' : found.label;
  }
  return clean.toUpperCase();
}

export function normalizeTagName(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 32);
}

export function toTagSlug(raw: string): string {
  const clean = normalizeTagName(raw).toLowerCase();
  const ascii = clean
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);
  if (ascii) return ascii;
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = ((hash << 5) - hash + clean.charCodeAt(i)) | 0;
  }
  return `tag-${Math.abs(hash).toString(36)}`;
}

type LocalBookMetaMap = Record<string, BookArchiveMetaUpdate>;
type LocalAuthorMetaMap = Record<string, { avatar_url?: string | null; bio?: string | null; updated_at?: string }>;

function normalizeAuthorKey(name: string | null | undefined): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeWorkTitleKey(title: string | null | undefined): string {
  return (title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*\((?:[^)]*(?:সংস্করণ|edition|ed\.|ভলিউম|খণ্ড)[^)]*)\)\s*$/i, '')
    .trim()
    .toLowerCase();
}

function readLocalBookMeta(): LocalBookMetaMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(BOOK_META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalBookMeta(next: LocalBookMetaMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(BOOK_META_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

function readLocalAuthorMeta(): LocalAuthorMetaMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(AUTHOR_META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalAuthorMeta(next: LocalAuthorMetaMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AUTHOR_META_STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

function stripBookArchiveMetaTag(description: string | null | undefined): {
  cleanDescription: string | null;
  embeddedMeta: BookArchiveMetaUpdate | null;
} {
  if (!description) return { cleanDescription: description ?? null, embeddedMeta: null };
  const match = description.match(ARCHIVE_META_RE);
  if (!match) return { cleanDescription: description, embeddedMeta: null };

  const clean = description.replace(ARCHIVE_META_RE, '').trimEnd();
  try {
    const parsed = JSON.parse(match[1]) as CompactBookMeta;
    return {
      cleanDescription: clean || null,
      embeddedMeta: {
        published_year: typeof parsed.y === 'number' ? parsed.y : null,
        published_date: typeof parsed.d === 'string' ? parsed.d : null,
        edition_number: typeof parsed.en === 'number' ? parsed.en : null,
        edition_label: typeof parsed.el === 'string' ? parsed.el : null,
        parent_book_id: typeof parsed.p === 'string' ? parsed.p : null,
        work_group_id: typeof parsed.w === 'string' ? parsed.w : null,
        author_avatar_url: typeof parsed.aa === 'string' ? parsed.aa : null,
        tags: Array.isArray(parsed.t)
          ? parsed.t.map((x) => normalizeTagName(String(x))).filter(Boolean).slice(0, 8)
          : null,
      },
    };
  } catch {
    return { cleanDescription: clean || null, embeddedMeta: null };
  }
}

function encodeBookArchiveDescription(
  baseDescription: string | null | undefined,
  meta: BookArchiveMetaUpdate
): string | null {
  const { cleanDescription } = stripBookArchiveMetaTag(baseDescription);
  const compact: CompactBookMeta = {};
  if (meta.published_year != null) compact.y = meta.published_year;
  if (meta.published_date) compact.d = meta.published_date;
  if (meta.edition_number != null && meta.edition_number > 1) compact.en = meta.edition_number;
  if (meta.edition_label) compact.el = meta.edition_label.slice(0, 60);
  if (meta.parent_book_id) compact.p = meta.parent_book_id;
  if (meta.work_group_id) compact.w = meta.work_group_id;
  if (meta.author_avatar_url) compact.aa = meta.author_avatar_url;
  if (Array.isArray(meta.tags) && meta.tags.length > 0) {
    compact.t = meta.tags.map((x) => normalizeTagName(x)).filter(Boolean).slice(0, 8);
  }

  if (Object.keys(compact).length === 0) {
    return cleanDescription ?? null;
  }

  const tag = `<!--ebookbd-meta:${JSON.stringify(compact)}-->`;
  const maxBodyLen = Math.max(0, 995 - tag.length - 1);
  const body = (cleanDescription || '').slice(0, maxBodyLen).trimEnd();
  return body ? `${body}\n${tag}` : tag;
}

function hydrateBookRecord(raw: Book): Book {
  if (!raw || !raw.id) return raw;
  const { cleanDescription, embeddedMeta } = stripBookArchiveMetaTag(raw.description);
  const localMeta = readLocalBookMeta()[raw.id];
  const authorMeta = readLocalAuthorMeta()[normalizeAuthorKey(raw.author)];

  const pubYear =
    raw.published_year ??
    embeddedMeta?.published_year ??
    localMeta?.published_year ??
    null;
  const pubDate =
    raw.published_date ??
    embeddedMeta?.published_date ??
    localMeta?.published_date ??
    null;
  const derivedYear =
    pubYear ??
    (pubDate && /^\d{4}/.test(pubDate) ? Number(pubDate.slice(0, 4)) : null);

  const mergedTags =
    (Array.isArray(raw.tags) && raw.tags.length > 0 ? raw.tags : null) ??
    embeddedMeta?.tags ??
    localMeta?.tags ??
    undefined;

  const cleanCategory =
    raw.category && !isLegacyLocalCategoryName(raw.category) ? raw.category : '';

  return {
    ...raw,
    category: cleanCategory,
    description: cleanDescription,
    tags: mergedTags,
    published_year: derivedYear,
    published_date: pubDate,
    edition_number:
      raw.edition_number ??
      embeddedMeta?.edition_number ??
      localMeta?.edition_number ??
      null,
    edition_label:
      raw.edition_label ??
      embeddedMeta?.edition_label ??
      localMeta?.edition_label ??
      null,
    parent_book_id:
      raw.parent_book_id ??
      embeddedMeta?.parent_book_id ??
      localMeta?.parent_book_id ??
      null,
    work_group_id:
      raw.work_group_id ??
      embeddedMeta?.work_group_id ??
      localMeta?.work_group_id ??
      null,
    author_avatar_url:
      raw.author_avatar_url ??
      embeddedMeta?.author_avatar_url ??
      localMeta?.author_avatar_url ??
      authorMeta?.avatar_url ??
      null,
  };
}

function hydrateBookList(rows: Book[] | null | undefined): Book[] {
  if (!Array.isArray(rows)) return [];
  return rows.map(hydrateBookRecord);
}

export function getBookPublicationSortTimestamp(book: Pick<Book, 'published_year' | 'published_date' | 'created_at'>): number {
  if (book.published_date) {
    const ts = Date.parse(book.published_date);
    if (!Number.isNaN(ts)) return ts;
  }
  if (typeof book.published_year === 'number' && book.published_year > 0) {
    return Date.UTC(book.published_year, 0, 1);
  }
  const createdTs = Date.parse(book.created_at || '');
  return Number.isNaN(createdTs) ? 0 : createdTs;
}

function sanitizeFilterQuery(q: string): string {
  return q.trim().replace(/[%,()\\*'"`]/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface SearchOptions {
  q?: string;
  category?: string;
  categoryId?: number;
  categoryIds?: number[];
  language?: string;
  tag?: string;
  sort?: 'newest' | 'popular' | 'downloads' | 'rating' | 'relevance' | 'pub_year_desc' | 'pub_year_asc';
  limit?: number;
  offset?: number;
}

export interface PaginationOptions {
  limit?: number;
  offset?: number;
}

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

let categoryTreeAvailable: boolean | null = null;
let relatedRpcAvailable: boolean | null = null;
let continueViewAvailable: boolean | null = null;
let reviewFeedAvailable: boolean | null = null;
let adminStatsRpcAvailable: boolean | null = null;
let topRequestsRpcAvailable: boolean | null = null;
let topRequestsAnonAllowed: boolean | null = null;
let bookRequestsCoverColAvailable: boolean | null = null;
let publicProfilesViewAvailable: boolean | null = null;
let getPublicProfileRpcAvailable: boolean | null = null;
let creatorFollowsTableAvailable: boolean | null = null;
let authorFollowsTableAvailable: boolean | null = null;
let authorsTableAvailable: boolean | null = null;
let fulfillRequestRpcAvailable: boolean | null = null;
let rejectRequestRpcAvailable: boolean | null = null;
let banUserRpcAvailable: boolean | null = null;
let unbanUserRpcAvailable: boolean | null = null;

function isMissingCapabilityError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const status = Number(err.status || 0);
  const msg = String(err.message || '').toLowerCase();
  return (
    status === 404 ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42883' ||
    code === '42703' ||
    msg.includes('could not find') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

/**
 * RPC: search_books(p_q, p_category, p_language, p_tag, p_sort, p_limit, p_offset, p_category_id)
 */
async function searchBooksUncached(options: SearchOptions = {}): Promise<Book[]> {
  const {
    q = '',
    category = '',
    categoryId,
    categoryIds,
    language = '',
    tag,
    sort = 'newest',
    limit = 20,
    offset = 0,
  } = options;

  try {
    const isPubYearSort = sort === 'pub_year_desc' || sort === 'pub_year_asc';
    const rpcParams: Record<string, any> = {
      p_q: q.trim() || null,
      p_category: category.trim() || null,
      p_language: language || null,
      p_tag: tag || null,
      p_sort: sort,
      p_limit: limit,
      p_offset: offset,
    };
    if (categoryId !== undefined) {
      rpcParams.p_category_id = categoryId;
    }

    const hasSubtreeIds = Boolean(categoryIds && categoryIds.length > 1);
    if (!isPubYearSort && !hasSubtreeIds) {
      const { data, error } = await supabase.rpc('search_books', rpcParams);
      if (!error && data) {
        const rpcRows = hydrateBookList((data as Book[]).filter((b) => !b.is_private));
        if (!tag || rpcRows.length > 0) {
          return rpcRows;
        }
      }
    }

    // Direct table query fallback with lean projection
    let query = supabase
      .from('books')
      .select(BOOK_LIST_COLUMNS)
      .eq('status', 'approved')
      .eq('is_private', false);

    if (categoryIds && categoryIds.length > 0) {
      query = categoryIds.length === 1
        ? query.eq('category_id', categoryIds[0])
        : query.in('category_id', categoryIds);
    } else if (categoryId) {
      query = query.eq('category_id', categoryId);
    } else if (category) {
      query = query.ilike('category', category.trim());
    }

    if (language) {
      query = query.eq('language', language);
    }

    const safe = sanitizeFilterQuery(q);
    if (safe) {
      query = query.or(`title.ilike.%${safe}%,author.ilike.%${safe}%,category.ilike.%${safe}%`);
    }

    if (tag) {
      const cleanTagKey = normalizeTagName(tag).toLowerCase();
      const cleanTagSlug = toTagSlug(tag);
      const windowLimit = Math.min(800, Math.max(240, offset + limit * 4));
      const { data: tableData, error: tableErr } = await query
        .order('created_at', { ascending: false })
        .range(0, windowLimit - 1);
      if (tableErr) throw tableErr;
      const hydrated = hydrateBookList((tableData || []) as unknown as Book[]).filter((b) =>
        (b.tags || []).some(
          (tName) =>
            normalizeTagName(tName).toLowerCase() === cleanTagKey ||
            toTagSlug(tName) === cleanTagSlug
        )
      );
      return hydrated.slice(offset, offset + limit);
    }

    if (isPubYearSort) {
      const windowLimit = Math.min(800, Math.max(240, offset + limit * 3));
      const { data: tableData, error: tableErr } = await query
        .order('created_at', { ascending: false })
        .range(0, windowLimit - 1);
      if (tableErr) throw tableErr;
      const hydrated = hydrateBookList((tableData || []) as unknown as Book[]);
      hydrated.sort((a, b) => {
        const tsA = getBookPublicationSortTimestamp(a);
        const tsB = getBookPublicationSortTimestamp(b);
        return sort === 'pub_year_desc' ? tsB - tsA : tsA - tsB;
      });
      return hydrated.slice(offset, offset + limit);
    }

    switch (sort) {
      case 'popular':
        query = query.order('view_count', { ascending: false });
        break;
      case 'downloads':
        query = query.order('download_count', { ascending: false });
        break;
      case 'rating':
        query = query.order('rating_avg', { ascending: false });
        break;
      case 'newest':
      default:
        query = query.order('created_at', { ascending: false });
        break;
    }

    query = query.range(offset, offset + limit - 1);
    const { data: tableData, error: tableErr } = await query;
    if (tableErr) throw tableErr;
    return hydrateBookList((tableData || []) as unknown as Book[]);
  } catch (err) {
    console.warn('searchBooks query error:', err);
    throw err;
  }
}

export function searchBooks(options: SearchOptions = {}): Promise<Book[]> {
  const hasFreeText = Boolean(options.q && options.q.trim().length > 0);
  return cachedSWR(
    'search:' + JSON.stringify(options),
    60_000,
    240_000,
    () => searchBooksUncached(options),
    { persistL2: !hasFreeText }
  );
}

/**
 * RPC: search_books({ p_sort: 'newest', p_limit })
 * Cached across L1 + L2 with SWR
 */
export function getRecentlyAddedBooks(limit = 6): Promise<Book[]> {
  return cachedSWR(
    `home:newest:${limit}`,
    60_000,
    300_000,
    async () => {
      const res = await supabase.rpc('search_books', {
        p_sort: 'newest',
        p_limit: limit,
      });

      if (res.error) {
        console.error('getRecentlyAddedBooks RPC search_books error:', res.error, res);
        throw res.error;
      }

      return hydrateBookList(((res.data || []) as Book[]).filter((b) => !b.is_private));
    },
    { persistL2: true }
  );
}

/**
 * Fetch top trending books strictly calculated by download_count DESC
 */
export async function getTopDownloadedBooks(limit = 6): Promise<Book[]> {
  try {
    return await cachedSWR(
      `home:trending:downloads:${limit}`,
      60_000,
      300_000,
      async () => {
        const { data, error } = await supabase
          .from('books')
          .select(BOOK_LIST_COLUMNS)
          .eq('status', 'approved')
          .eq('is_private', false)
          .order('download_count', { ascending: false })
          .order('view_count', { ascending: false })
          .limit(limit);

        if (!error && data) {
          return hydrateBookList(data as unknown as Book[]);
        }
        return searchBooksUncached({ sort: 'downloads', limit, offset: 0 });
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('getTopDownloadedBooks error:', err);
    return [];
  }
}

const LEGACY_LOCAL_CATEGORY_SLUGS = new Set([
  'literature',
  'novel',
  'poetry',
  'religion',
  'history',
  'science',
  'education',
  'biography',
  'general-knowledge',
  'others',
  'class-books',
  'class-primary',
  'class-6-8',
  'class-9-10',
  'class-11-12',
  'university',
  'admission',
  'admission-medical',
  'admission-engineering',
  'admission-university',
  'admission-guccho',
  'job-prep',
  'bcs',
  'bank-job',
  'primary-teacher',
]);

const LEGACY_LOCAL_CATEGORY_NAMES = new Set([
  'সাহিত্য',
  'উপন্যাস',
  'কবিতা',
  'ধর্ম',
  'ইতিহাস',
  'বিজ্ঞান',
  'শিক্ষা',
  'জীবনী',
  'সাধারণ জ্ঞান',
  'অন্যান্য',
  'শ্রেণিভিত্তিক বই',
  'প্রাথমিক (১ম–৫ম)',
  '৬ষ্ঠ–৮ম শ্রেণি',
  'নবম–দশম (এসএসসি)',
  'একাদশ–দ্বাদশ (এইচএসসি)',
  'অনার্স / বিশ্ববিদ্যালয়',
  'মেডিকেল ভর্তি',
  'ইঞ্জিনিয়ারিং ভর্তি',
  'বিশ্ববিদ্যালয় ভর্তি',
  'গুচ্ছ ভর্তি',
  'ভর্তি প্রস্তুতি',
  'চাকরি ও প্রতিযোগিতা',
  'বিসিএস',
  'ব্যাংক চাকরি',
  'প্রাথমিক শিক্ষক নিয়োগ',
]);

const LEGACY_LOCAL_TAG_SLUGS = new Set([
  'bangla',
  'english',
  'math',
  'physics',
  'chemistry',
  'biology',
  'ict',
  'history',
  'geography',
  'general-knowledge',
  'higher-math',
  'question-bank',
  'textbook',
  'guide',
  'suggestion',
  'model-test',
  'previous-questions',
]);

export function isLegacyLocalCategoryName(name: string | null | undefined): boolean {
  const clean = (name || '').trim();
  if (!clean) return false;
  return LEGACY_LOCAL_CATEGORY_NAMES.has(clean);
}

export function isLegacyLocalCategoryRow(cat: Partial<Category> | null | undefined): boolean {
  if (!cat) return false;
  const slug = (cat.slug || '').trim().toLowerCase();
  const name = (cat.name || '').trim();
  const kind = (cat.kind || '').trim().toLowerCase();
  if (kind === 'level' || kind === 'admission' || kind === 'exam') return true;
  if (slug && LEGACY_LOCAL_CATEGORY_SLUGS.has(slug)) return true;
  if (name && LEGACY_LOCAL_CATEGORY_NAMES.has(name)) return true;
  return false;
}

/**
 * Dynamic, worldwide YouTube-style Topics derived from organic creator categories
 * and approved catalog books (excludes legacy hardcoded local academic presets).
 */
export function getCategories(): Promise<Category[]> {
  return cachedSWR(
    'categories',
    5 * 60_000,
    20 * 60_000,
    async () => {
      // Fast server-side aggregation RPC for large catalogs
      try {
        const { data: rpcTopics, error: rpcErr } = await supabase.rpc('get_top_topics', {
          p_limit: 120,
        });
        if (!rpcErr && Array.isArray(rpcTopics)) {
          const list: Category[] = [];
          for (const row of rpcTopics as Array<{
            id?: number | null;
            name?: string | null;
            slug?: string | null;
            sort_order?: number | null;
            book_count?: number | null;
          }>) {
            const cleanName = (row.name || '').trim();
            if (!cleanName || isLegacyLocalCategoryName(cleanName)) continue;
            const count = Number(row.book_count || 0);
            list.push({
              id: row.id ?? undefined,
              name: cleanName,
              slug: row.slug || toTagSlug(cleanName),
              description: null,
              parent_id: null,
              kind: 'topic',
              sort_order: row.sort_order ?? 200,
              is_active: true,
              book_count: count,
              total_book_count: count,
            });
          }
          if (list.length > 0) return list;
        }
      } catch {
        // Fall through to bounded query if RPC not yet installed
      }

      let dbCategories: Category[] = [];
      try {
        const { data: cats, error: catsErr } = await supabase
          .from('categories')
          .select('*')
          .eq('is_active', true)
          .order('sort_order', { ascending: true })
          .limit(200);
        if (!catsErr && Array.isArray(cats)) {
          dbCategories = cats as Category[];
        }
      } catch {
        // Ignore and still derive from books
      }

      const topicMap = new Map<string, Category>();
      for (const cat of dbCategories) {
        if (isLegacyLocalCategoryRow(cat)) continue;
        const cleanName = (cat.name || '').trim();
        if (!cleanName) continue;
        const key = cleanName.toLowerCase();
        topicMap.set(key, {
          ...cat,
          name: cleanName,
          parent_id: null,
          kind: 'topic',
          book_count: 0,
          total_book_count: 0,
        });
      }

      try {
        const { data: bookCats } = await supabase
          .from('books')
          .select('category, category_id')
          .eq('status', 'approved')
          .eq('is_private', false)
          .order('created_at', { ascending: false })
          .limit(300);

        if (Array.isArray(bookCats)) {
          const countByCatId = new Map<number, number>();
          const countByLower = new Map<string, number>();
          const displayByLower = new Map<string, string>();

          for (const row of bookCats as Array<{ category?: string | null; category_id?: number | null }>) {
            const cname = (row.category || '').trim();
            if (cname && !isLegacyLocalCategoryName(cname)) {
              const lower = cname.toLowerCase();
              countByLower.set(lower, (countByLower.get(lower) || 0) + 1);
              if (!displayByLower.has(lower)) displayByLower.set(lower, cname);
            }
            if (row.category_id != null) {
              countByCatId.set(row.category_id, (countByCatId.get(row.category_id) || 0) + 1);
            }
          }

          for (const [lower, item] of topicMap.entries()) {
            const c = Math.max(
              countByLower.get(lower) || 0,
              item.id != null ? countByCatId.get(item.id) || 0 : 0
            );
            item.book_count = c;
            item.total_book_count = c;
          }

          let customOrder = 200;
          for (const [lower, displayName] of displayByLower.entries()) {
            if (!topicMap.has(lower)) {
              const c = countByLower.get(lower) || 0;
              topicMap.set(lower, {
                name: displayName,
                slug: toTagSlug(displayName),
                description: null,
                parent_id: null,
                kind: 'topic',
                sort_order: customOrder++,
                is_active: true,
                book_count: c,
                total_book_count: c,
              });
            }
          }
        }
      } catch {
        // Return organic topics collected so far
      }

      return Array.from(topicMap.values()).sort((a, b) => {
        const diff = (b.total_book_count ?? 0) - (a.total_book_count ?? 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
    },
    { persistL2: true, shouldCache: () => true }
  );
}

export function isOtherCategoryPlaceholder(_rawName: string): boolean {
  return false;
}

/**
 * Resolve or create a worldwide creator topic without hardcoded local restrictions.
 */
export async function ensureUserCategory(
  rawName: string,
  _parentId?: number | null
): Promise<{ name: string; id?: number }> {
  const cleanName = rawName.trim().replace(/\s+/g, ' ').slice(0, 50);
  if (!cleanName) {
    throw new Error('Topic name is required');
  }

  try {
    const existingList = await getCategories();
    const match = existingList.find(
      (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (match) {
      return { name: match.name, id: match.id ?? undefined };
    }
  } catch {
    // Continue to direct lookup / creation
  }

  try {
    const { data: exactDb } = await supabase
      .from('categories')
      .select('id, name, kind, slug')
      .ilike('name', cleanName)
      .limit(1)
      .maybeSingle();
    if (exactDb && !isLegacyLocalCategoryRow(exactDb)) {
      return { name: exactDb.name, id: exactDb.id };
    }
  } catch {
    // Continue to insert
  }

  let hash = 0;
  for (let i = 0; i < cleanName.length; i++) {
    hash = ((hash << 5) - hash + cleanName.charCodeAt(i)) | 0;
  }
  const asciiSlug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 38);
  const slugBase = asciiSlug || `topic-${Math.abs(hash).toString(36)}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const slug =
      attempt === 0
        ? slugBase
        : `${slugBase.slice(0, 32)}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const { data, error } = await supabase
        .from('categories')
        .insert({
          name: cleanName,
          slug,
          parent_id: null,
          kind: 'topic',
          sort_order: 200,
          is_active: true,
        })
        .select('id, name')
        .single();

      if (!error && data) {
        emitCategoriesChanged();
        return { name: data.name, id: data.id };
      }

      if (error?.code === '23505') {
        const { data: existingAfterConflict } = await supabase
          .from('categories')
          .select('id, name')
          .ilike('name', cleanName)
          .limit(1)
          .maybeSingle();
        if (existingAfterConflict) {
          emitCategoriesChanged();
          return { name: existingAfterConflict.name, id: existingAfterConflict.id };
        }
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  emitCategoriesChanged();
  return { name: cleanName, id: undefined };
}

/**
 * Dynamic worldwide tags derived from real books & active book_tags
 * (never renders unused local school/exam tags).
 */
export function getTags(): Promise<Tag[]> {
  return cachedSWR(
    'tags',
    10 * 60_000,
    30 * 60_000,
    async () => {
      // Fast server-side SQL aggregation RPC for large catalogs
      try {
        const { data: rpcTags, error: rpcErr } = await supabase.rpc('get_top_tags', {
          p_limit: 50,
        });
        if (!rpcErr && Array.isArray(rpcTags) && rpcTags.length > 0) {
          return (rpcTags as Array<{
            id?: number;
            name: string;
            slug: string;
            kind?: string;
            book_count?: number;
          }>)
            .filter((t) => Number(t.book_count || 0) > 0)
            .map((t) => ({
              id: t.id,
              name: t.name,
              slug: t.slug,
              kind: t.kind || 'topic',
              book_count: Number(t.book_count || 0),
            }));
        }
      } catch {
        // Fall through to bounded client merge
      }

      const tagMap = new Map<string, Tag>();

      try {
        const [{ data: tagRows }, { data: bookTagLinks }, { data: bookRows }] = await Promise.all([
          supabase.from('tags').select('*').limit(150),
          supabase.from('book_tags').select('tag_id').limit(500),
          supabase
            .from('books')
            .select('id, description')
            .eq('status', 'approved')
            .eq('is_private', false)
            .order('created_at', { ascending: false })
            .limit(150),
        ]);

        const usageByTagId = new Map<number, number>();
        if (Array.isArray(bookTagLinks)) {
          for (const link of bookTagLinks as Array<{ tag_id?: number }>) {
            if (link.tag_id != null) {
              usageByTagId.set(link.tag_id, (usageByTagId.get(link.tag_id) || 0) + 1);
            }
          }
        }

        if (Array.isArray(tagRows)) {
          for (const tg of tagRows as Tag[]) {
            const count = tg.id != null ? usageByTagId.get(tg.id) || 0 : 0;
            const slug = (tg.slug || '').trim().toLowerCase();
            if (count <= 0) continue;
            if (LEGACY_LOCAL_TAG_SLUGS.has(slug) && count === 0) continue;
            tagMap.set(slug || tg.name.toLowerCase(), {
              ...tg,
              book_count: count,
            });
          }
        }

        if (Array.isArray(bookRows)) {
          for (const row of bookRows as Array<{ id: string; description?: string | null }>) {
            const { embeddedMeta } = stripBookArchiveMetaTag(row.description);
            for (const rawTag of embeddedMeta?.tags || []) {
              const clean = normalizeTagName(rawTag);
              if (!clean) continue;
              const slug = toTagSlug(clean);
              const existing = tagMap.get(slug);
              if (existing) {
                existing.book_count = (existing.book_count || 0) + 1;
              } else {
                tagMap.set(slug, {
                  name: clean,
                  slug,
                  kind: 'topic',
                  book_count: 1,
                });
              }
            }
          }
        }
      } catch {
        // Return any tags collected
      }

      return Array.from(tagMap.values()).sort((a, b) => {
        const diff = (b.book_count || 0) - (a.book_count || 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
    },
    { persistL2: true, shouldCache: () => true }
  );
}

/**
 * Single book details (full row)
 */
export async function getBookById(id: string): Promise<Book | null> {
  try {
    return await cachedSWR(
      `book:${id}`,
      60_000,
      180_000,
      async () => {
        const { data, error } = await supabase
          .from('books')
          .select('*')
          .eq('id', id)
          .single();

        if (error) throw error;
        return hydrateBookRecord(data as Book);
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('getBookById error:', err);
    return null;
  }
}

/**
 * RPC: related_books(p_book, p_limit)
 */
export async function getRelatedBooks(bookId: string, limit = 4): Promise<Book[]> {
  try {
    return await cachedSWR(
      `related:${bookId}:${limit}`,
      120_000,
      360_000,
      async () => {
        if (relatedRpcAvailable !== false) {
          const { data, error } = await supabase.rpc('related_books', {
            p_book: bookId,
            p_limit: limit,
          });
          if (!error && data) {
            relatedRpcAvailable = true;
            return hydrateBookList((data as Book[]).filter((b) => !b.is_private));
          }
          if (isMissingCapabilityError(error)) {
            relatedRpcAvailable = false;
          }
        }

        const book = await getBookById(bookId);
        if (!book) return [];

        const { data: related, error: rErr } = await supabase
          .from('books')
          .select(BOOK_LIST_COLUMNS)
          .eq('status', 'approved')
          .eq('is_private', false)
          .neq('id', bookId)
          .eq('category', book.category)
          .limit(limit);

        if (rErr) throw rErr;
        return hydrateBookList((related || []) as unknown as Book[]);
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('getRelatedBooks error:', err);
    return [];
  }
}

/**
 * View: my_continue_reading (requires user session)
 */
export async function getContinueReading(
  userId: string,
  options: PaginationOptions = {}
): Promise<ContinueReadingItem[]> {
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  try {
    return await cached(userCacheKey(userId, `continue:${limit}:${offset}`), 30_000, async () => {
      if (continueViewAvailable !== false) {
        const { data, error } = await supabase
          .from('my_continue_reading')
          .select('*')
          .order('updated_at', { ascending: false })
          .range(offset, offset + limit - 1);

        if (!error && data) {
          continueViewAvailable = true;
          return data as ContinueReadingItem[];
        }
        if (isMissingCapabilityError(error)) {
          continueViewAvailable = false;
        }
      }

      const { data: progress, error: pErr } = await supabase
        .from('reading_progress')
        .select(`
          book_id,
          last_page,
          updated_at,
          book:books(
            id,
            title,
            author,
            pages,
            cover_url,
            file_url,
            category
          )
        `)
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (pErr) throw pErr;

      return (progress || []).map((row: any) => ({
        book_id: row.book_id,
        last_page: row.last_page,
        updated_at: row.updated_at,
        title: row.book?.title || 'Untitled',
        author: row.book?.author || '',
        pages: row.book?.pages || null,
        cover_url: row.book?.cover_url || null,
        file_url: row.book?.file_url || '',
        category: row.book?.category && !isLegacyLocalCategoryName(row.book.category) ? row.book.category : '',
      }));
    });
  } catch (err) {
    console.warn('getContinueReading error:', err);
    return [];
  }
}

/**
 * Bookmarks: paginated list & toggle
 */
const BOOK_NESTED_COLUMNS = BOOK_LIST_COLUMNS;

export async function getBookmarks(
  userId: string,
  options: PaginationOptions = {}
): Promise<Bookmark[]> {
  const limit = options.limit ?? 24;
  const offset = options.offset ?? 0;

  try {
    return await cached(userCacheKey(userId, `bookmarks:${limit}:${offset}`), 30_000, async () => {
      const { data, error } = await supabase
        .from('bookmarks')
        .select(`
          user_id,
          book_id,
          note,
          created_at,
          book:books(${BOOK_NESTED_COLUMNS})
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      return (data || []).map((b: any) => ({
        ...b,
        book: b.book ? hydrateBookRecord(b.book as Book) : b.book,
      })) as Bookmark[];
    });
  } catch (err) {
    console.warn('getBookmarks error:', err);
    return [];
  }
}

export async function setBookmark(userId: string, bookId: string, on: boolean): Promise<void> {
  if (on) {
    const { error } = await supabase.from('bookmarks').insert({ user_id: userId, book_id: bookId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await supabase.from('bookmarks').delete().eq('user_id', userId).eq('book_id', bookId);
    if (error) throw error;
  }
  primeCache(userCacheKey(userId, `bm:${bookId}`), on);
  invalidate(userCacheKey(userId, 'bookmarks:'), false);
  invalidate(userCacheKey(userId, 'libcounts'), false);
  invalidate(userCacheKey(userId, 'stats'), false);
}

export interface UploadListOptions extends PaginationOptions {
  status?: 'all' | 'approved' | 'pending' | 'rejected';
}

/**
 * Fetch books uploaded by the current user (paginated & optionally status-filtered)
 */
export async function getMyUploads(
  userId: string,
  options: UploadListOptions = {}
): Promise<Book[]> {
  const limit = options.limit ?? 24;
  const offset = options.offset ?? 0;
  const status = options.status ?? 'all';

  return cached(
    userCacheKey(userId, `uploads:${status}:${limit}:${offset}`),
    30_000,
    async () => {
      let query = supabase
        .from('books')
        .select(BOOK_LIST_COLUMNS)
        .eq('uploader_id', userId);

      if (status !== 'all') {
        query = query.eq('status', status);
      }

      const res = await query
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (res.error) {
        console.error('getMyUploads error:', res.error, res);
        throw res.error;
      }

      return hydrateBookList((res.data || []) as unknown as Book[]);
    }
  );
}

/**
 * Fetch download/view history for user (paginated)
 */
export async function getUserHistory(
  userId: string,
  options: PaginationOptions = {}
): Promise<HistoryItem[]> {
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  try {
    return await cached(userCacheKey(userId, `history:${limit}:${offset}`), 20_000, async () => {
      const { data, error } = await supabase
        .from('history')
        .select(`
          id,
          user_id,
          book_id,
          action,
          created_at,
          book:books(${BOOK_NESTED_COLUMNS})
        `)
        .eq('user_id', userId)
        .in('action', ['download', 'view'])
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      return (data || []).map((row: any) => {
        const bookRow = Array.isArray(row.book) ? row.book[0] : row.book;
        return {
          ...row,
          book: bookRow ? hydrateBookRecord(bookRow as Book) : bookRow,
        };
      }) as HistoryItem[];
    });
  } catch (err) {
    console.warn('getUserHistory error:', err);
    return [];
  }
}

/**
 * Clear user history
 */
export async function clearUserHistory(userId: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('history')
      .delete()
      .eq('user_id', userId);
    if (error) throw error;
    invalidate(userCacheKey(userId, 'history:'), false);
    invalidate(userCacheKey(userId, 'libcounts'), false);
  } catch (err) {
    console.warn('clearUserHistory error:', err);
  }
}

/**
 * Light cached tab counts for LibraryScreen (head-only exact counts, no row payloads)
 */
export async function getUserLibraryCounts(userId: string): Promise<{
  bookmarks: number;
  uploads: number;
  history: number;
}> {
  try {
    return await cached(userCacheKey(userId, 'libcounts'), 30_000, async () => {
      const [bmRes, upRes, histRes] = await Promise.all([
        supabase.from('bookmarks').select('*', { count: 'exact', head: true }).eq('user_id', userId),
        supabase.from('books').select('*', { count: 'exact', head: true }).eq('uploader_id', userId),
        supabase
          .from('history')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .in('action', ['download', 'view']),
      ]);

      if (bmRes.error) throw bmRes.error;
      if (upRes.error) throw upRes.error;
      if (histRes.error) throw histRes.error;

      return {
        bookmarks: bmRes.count ?? 0,
        uploads: upRes.count ?? 0,
        history: histRes.count ?? 0,
      };
    });
  } catch (err) {
    console.warn('getUserLibraryCounts error:', err);
    return { bookmarks: 0, uploads: 0, history: 0 };
  }
}

export async function isBookmarked(userId: string, bookId: string): Promise<boolean> {
  try {
    return await cached(userCacheKey(userId, `bm:${bookId}`), 60_000, async () => {
      const { data, error } = await supabase
        .from('bookmarks')
        .select('book_id')
        .eq('user_id', userId)
        .eq('book_id', bookId)
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    });
  } catch {
    return false;
  }
}

/**
 * Page Marks ("দাগানো পৃষ্ঠা") — DB-persisted per-page bookmarks & normalized area highlights
 */
function normalizeRectPayload(rect: NormalizedRect): NormalizedRect {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  const round4 = (v: number) => Number(clamp01(v).toFixed(4));
  const x = clamp01(rect.x);
  const y = clamp01(rect.y);
  const w = clamp01(Math.min(1 - x, Math.max(0.004, rect.w)));
  const h = clamp01(Math.min(1 - y, Math.max(0.004, rect.h)));
  const base: NormalizedRect = {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };

  if (rect.kind && rect.kind !== 'highlight') {
    base.v = 2;
    base.kind = rect.kind;
  } else if (rect.v === 2) {
    base.v = 2;
    base.kind = 'highlight';
  }
  if (rect.pen) base.pen = rect.pen;
  if (rect.shape) base.shape = rect.shape;
  if (typeof rect.hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(rect.hex)) {
    base.hex = rect.hex.toUpperCase();
  }
  if (typeof rect.opacity === 'number' && Number.isFinite(rect.opacity)) {
    base.opacity = Number(Math.max(0.08, Math.min(1, rect.opacity)).toFixed(2));
  }
  if (typeof rect.strokeW === 'number' && Number.isFinite(rect.strokeW)) {
    base.strokeW = Number(Math.max(0.5, Math.min(28, rect.strokeW)).toFixed(1));
  }
  if (typeof rect.filled === 'boolean') base.filled = rect.filled;
  if (typeof rect.x1 === 'number') base.x1 = round4(rect.x1);
  if (typeof rect.y1 === 'number') base.y1 = round4(rect.y1);
  if (typeof rect.x2 === 'number') base.x2 = round4(rect.x2);
  if (typeof rect.y2 === 'number') base.y2 = round4(rect.y2);
  if (Array.isArray(rect.points) && rect.points.length > 0) {
    base.points = rect.points
      .slice(0, 260)
      .map((pt) => [round4(pt[0]), round4(pt[1])] as [number, number]);
  }
  if (Array.isArray(rect.paths) && rect.paths.length > 0) {
    base.paths = rect.paths
      .slice(0, 48)
      .map((path) =>
        path.slice(0, 140).map((pt) => [round4(pt[0]), round4(pt[1])] as [number, number])
      );
  }
  if (rect.surface === 'notebook') base.surface = 'notebook';
  if (typeof rect.text === 'string') {
    base.text = rect.text.slice(0, 1200);
  }
  if (typeof rect.fontSize === 'number' && Number.isFinite(rect.fontSize)) {
    base.fontSize = Math.max(8, Math.min(64, Math.round(rect.fontSize)));
  }
  if (typeof rect.bold === 'boolean') base.bold = rect.bold;
  if (typeof rect.italic === 'boolean') base.italic = rect.italic;

  return base;
}

export async function getBookPageMarks(userId: string, bookId: string): Promise<PageMark[]> {
  try {
    return await cached(userCacheKey(userId, `pagemarks:${bookId}`), 60_000, async () => {
      const { data, error } = await supabase
        .from('page_marks')
        .select('*')
        .eq('user_id', userId)
        .eq('book_id', bookId)
        .order('page_number', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data || []) as PageMark[];
    });
  } catch (err) {
    console.warn('getBookPageMarks error:', err);
    return [];
  }
}

export async function upsertPageBookmark(
  userId: string,
  bookId: string,
  pageNumber: number,
  color: PageMarkColor = 'amber',
  note: string | null = null
): Promise<PageMark> {
  const cleanNote = note ? note.trim().slice(0, 500) : null;
  const page = Math.max(1, Math.floor(pageNumber));

  const { data: existing, error: selErr } = await supabase
    .from('page_marks')
    .select('*')
    .eq('user_id', userId)
    .eq('book_id', bookId)
    .eq('page_number', page)
    .eq('mark_type', 'bookmark')
    .maybeSingle();
  if (selErr) throw selErr;

  let saved: PageMark;
  if (existing) {
    const { data, error } = await supabase
      .from('page_marks')
      .update({ color, note: cleanNote })
      .eq('id', existing.id)
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error) throw error;
    saved = data as PageMark;
  } else {
    const { data, error } = await supabase
      .from('page_marks')
      .insert({
        user_id: userId,
        book_id: bookId,
        page_number: page,
        mark_type: 'bookmark',
        color,
        note: cleanNote,
        rect: null,
      })
      .select('*')
      .single();
    if (error) throw error;
    saved = data as PageMark;
  }

  invalidate(userCacheKey(userId, `pagemarks:${bookId}`), false);
  return saved;
}

export async function createPageHighlight(
  userId: string,
  bookId: string,
  pageNumber: number,
  color: PageMarkColor,
  rect: NormalizedRect,
  note: string | null = null
): Promise<PageMark> {
  const cleanNote = note ? note.trim().slice(0, 500) : null;
  const page = Math.max(1, Math.floor(pageNumber));
  const cleanRect = normalizeRectPayload(rect);

  const { data, error } = await supabase
    .from('page_marks')
    .insert({
      user_id: userId,
      book_id: bookId,
      page_number: page,
      mark_type: 'highlight',
      color,
      note: cleanNote,
      rect: cleanRect,
    })
    .select('*')
    .single();
  if (error) throw error;

  invalidate(userCacheKey(userId, `pagemarks:${bookId}`), false);
  return data as PageMark;
}

export async function updatePageMark(
  userId: string,
  bookId: string,
  markId: string,
  patch: { color?: PageMarkColor; note?: string | null; rect?: NormalizedRect | null }
): Promise<PageMark> {
  const payload: Record<string, unknown> = {};
  if (patch.color !== undefined) payload.color = patch.color;
  if (patch.note !== undefined) {
    payload.note = patch.note ? patch.note.trim().slice(0, 500) : null;
  }
  if (patch.rect !== undefined) {
    payload.rect = patch.rect ? normalizeRectPayload(patch.rect) : null;
  }

  const { data, error } = await supabase
    .from('page_marks')
    .update(payload)
    .eq('id', markId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) throw error;

  invalidate(userCacheKey(userId, `pagemarks:${bookId}`), false);
  return data as PageMark;
}

export async function deletePageMark(
  userId: string,
  bookId: string,
  markId: string
): Promise<void> {
  const { error } = await supabase
    .from('page_marks')
    .delete()
    .eq('id', markId)
    .eq('user_id', userId);
  if (error) throw error;
  invalidate(userCacheKey(userId, `pagemarks:${bookId}`), false);
}

/**
 * Likes: toggle & status
 */
export async function setLike(userId: string, bookId: string, on: boolean): Promise<void> {
  if (on) {
    const { error } = await supabase.from('book_likes').insert({ user_id: userId, book_id: bookId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await supabase.from('book_likes').delete().eq('user_id', userId).eq('book_id', bookId);
    if (error) throw error;
  }
  primeCache(userCacheKey(userId, `lk:${bookId}`), on);
  invalidate(`book:${bookId}`);
}

export async function isLiked(userId: string, bookId: string): Promise<boolean> {
  try {
    return await cached(userCacheKey(userId, `lk:${bookId}`), 60_000, async () => {
      const { data, error } = await supabase
        .from('book_likes')
        .select('book_id')
        .eq('user_id', userId)
        .eq('book_id', bookId)
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    });
  } catch {
    return false;
  }
}

/**
 * Reviews: paginated list & submit (cached 30s per page)
 */
export async function getReviews(
  bookId: string,
  options: PaginationOptions = {}
): Promise<BookReview[]> {
  const limit = options.limit ?? 15;
  const offset = options.offset ?? 0;

  try {
    return await cached(`reviews:${bookId}:${limit}:${offset}`, 30_000, async () => {
      if (reviewFeedAvailable !== false) {
        const { data: feed, error: fErr } = await supabase
          .from('review_feed')
          .select('*')
          .eq('book_id', bookId)
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);

        if (!fErr && feed) {
          reviewFeedAvailable = true;
          return feed.map((r: any) => ({
            id: r.id,
            book_id: r.book_id,
            user_id: r.user_id,
            rating: r.rating,
            body: r.body,
            status: r.status || 'visible',
            created_at: r.created_at,
            author_name: r.reviewer_name || r.display_name || 'Reader',
            author_avatar: r.reviewer_avatar || null,
          }));
        }
        if (isMissingCapabilityError(fErr)) {
          reviewFeedAvailable = false;
        }
      }

      const { data: reviews, error: rErr } = await supabase
        .from('book_reviews')
        .select(`
          id,
          book_id,
          user_id,
          rating,
          body,
          status,
          created_at,
          profiles(display_name, avatar_url)
        `)
        .eq('book_id', bookId)
        .eq('status', 'visible')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (rErr) throw rErr;

      return (reviews || []).map((r: any) => ({
        id: r.id,
        book_id: r.book_id,
        user_id: r.user_id,
        rating: r.rating,
        body: r.body,
        status: r.status,
        created_at: r.created_at,
        author_name: r.profiles?.display_name || 'Reader',
        author_avatar: r.profiles?.avatar_url || null,
      }));
    });
  } catch (err) {
    console.warn('getReviews error:', err);
    return [];
  }
}

export async function addReview(
  bookId: string,
  userId: string,
  authorName: string,
  rating: number,
  body: string
): Promise<BookReview> {
  const { data, error } = await supabase
    .from('book_reviews')
    .upsert({
      book_id: bookId,
      user_id: userId,
      rating,
      body,
      status: 'visible',
    })
    .select()
    .single();

  if (error) throw error;

  invalidate(`reviews:${bookId}`);
  invalidate(`book:${bookId}`);

  return {
    id: data.id,
    book_id: data.book_id,
    user_id: data.user_id,
    rating: data.rating,
    body: data.body,
    status: data.status,
    created_at: data.created_at,
    author_name: authorName,
  };
}

/**
 * Moderation: Pending books (paginated)
 */
export async function getPendingBooks(options: PaginationOptions = {}): Promise<Book[]> {
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  try {
    return await cached(`admin:pending:${limit}:${offset}`, 20_000, async () => {
      const { data, error } = await supabase
        .from('books')
        .select(BOOK_PENDING_COLUMNS)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      return (data || []) as unknown as Book[];
    });
  } catch (err) {
    console.warn('getPendingBooks error:', err);
    return [];
  }
}

/**
 * Reports (paginated & cached)
 */
export async function submitReport(
  reporterId: string,
  targetType: ReportTargetType,
  targetId: string,
  reason: ReportReason,
  details: string
): Promise<void> {
  const { error } = await supabase.from('reports').insert({
    reporter_id: reporterId,
    target_type: targetType,
    target_id: targetId,
    reason,
    details: details.trim() || null,
  });
  if (error) throw error;
  invalidate('admin:reports:');
  invalidate('admin:stats');
}

export async function getReports(options: PaginationOptions = {}): Promise<Report[]> {
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  try {
    return await cached(`admin:reports:${limit}:${offset}`, 30_000, async () => {
      const { data, error } = await supabase
        .from('reports')
        .select('*')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      return (data || []) as Report[];
    });
  } catch (err) {
    console.warn('getReports error:', err);
    return [];
  }
}

export async function adminResolveReport(
  reportId: string,
  status: 'resolved' | 'dismissed' = 'resolved'
): Promise<void> {
  const { error } = await supabase
    .from('reports')
    .update({ status })
    .eq('id', reportId);

  if (error) throw error;
  invalidate('admin:reports:');
  invalidate('admin:stats');
}

/**
 * RPC: admin_stats (cached 30s)
 */
export async function getAdminStats(): Promise<AdminStats> {
  try {
    return await cached('admin:stats', 30_000, async () => {
      if (adminStatsRpcAvailable !== false) {
        const { data, error } = await supabase.rpc('admin_stats');
        if (!error && data) {
          adminStatsRpcAvailable = true;
          return data as AdminStats;
        }
        if (isMissingCapabilityError(error)) {
          adminStatsRpcAvailable = false;
        }
      }

      const [booksRes, approvedRes, pendingRes, reportsRes, usersRes] = await Promise.all([
        supabase.from('books').select('*', { count: 'exact', head: true }),
        supabase.from('books').select('*', { count: 'exact', head: true }).eq('status', 'approved'),
        supabase.from('books').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('reports').select('*', { count: 'exact', head: true }),
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
      ]);

      if (booksRes.error) throw booksRes.error;
      if (approvedRes.error) throw approvedRes.error;
      if (pendingRes.error) throw pendingRes.error;
      if (reportsRes.error) throw reportsRes.error;
      if (usersRes.error) throw usersRes.error;

      return {
        total_books: booksRes.count || 0,
        approved_books: approvedRes.count || 0,
        pending_books: pendingRes.count || 0,
        total_users: usersRes.count || 0,
        total_views: 0,
        total_downloads: 0,
        total_reports: reportsRes.count || 0,
      };
    });
  } catch (err) {
    console.warn('getAdminStats error:', err);
    return {
      total_books: 0,
      approved_books: 0,
      pending_books: 0,
      total_users: 0,
      total_views: 0,
      total_downloads: 0,
      total_reports: 0,
    };
  }
}

/**
 * User Profile Stats Summary & Notifications (centralized + cached)
 */
export async function getUserStatsSummary(
  userId: string,
  isStaff: boolean
): Promise<{
  uploadCount: number;
  bookmarkCount: number;
  requestCount: number;
  unreadNotifCount: number;
  readingCount: number;
  pendingBooksCount: number;
}> {
  return cached(userCacheKey(userId, `stats:${isStaff ? 1 : 0}`), 30_000, async () => {
    const [uploadsRes, bookmarksRes, requestsRes, notifsRes, readingRes, staffRes] = await Promise.all([
      supabase.from('books').select('*', { count: 'exact', head: true }).eq('uploader_id', userId),
      supabase.from('bookmarks').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      supabase.from('book_requests').select('*', { count: 'exact', head: true }).eq('requester_id', userId),
      supabase.from('notifications').select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('is_read', false),
      supabase.from('reading_progress').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      isStaff
        ? supabase.from('books').select('*', { count: 'exact', head: true }).eq('status', 'pending')
        : Promise.resolve({ count: 0, error: null }),
    ]);

    if (uploadsRes.error) throw uploadsRes.error;
    if (bookmarksRes.error) throw bookmarksRes.error;
    if (requestsRes.error) throw requestsRes.error;
    if (notifsRes.error) throw notifsRes.error;
    if (readingRes.error) throw readingRes.error;
    if (staffRes.error) throw staffRes.error;

    return {
      uploadCount: uploadsRes.count ?? 0,
      bookmarkCount: bookmarksRes.count ?? 0,
      requestCount: requestsRes.count ?? 0,
      unreadNotifCount: notifsRes.count ?? 0,
      readingCount: readingRes.count ?? 0,
      pendingBooksCount: staffRes.count ?? 0,
    };
  });
}

export async function getUserNotifications(
  userId: string,
  options: PaginationOptions = {}
): Promise<NotificationItem[]> {
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;

  return cached(userCacheKey(userId, `notifs:${limit}:${offset}`), 20_000, async () => {
    const { data, error } = await supabase
      .from('notifications')
      .select('id, kind, title, body, link, is_read, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;
    return (data || []) as NotificationItem[];
  });
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);

  if (error) throw error;
  invalidate(userCacheKey(userId, 'notifs:'), false);
  invalidate(userCacheKey(userId, 'stats'), false);
}

/**
 * Announcements & Settings
 */
export async function getActiveAnnouncement(): Promise<Announcement | null> {
  try {
    return await cachedSWR(
      'announcement',
      5 * 60_000,
      15 * 60_000,
      async () => {
        const now = new Date().toISOString();
        const { data, error } = await supabase
          .from('announcements')
          .select('*')
          .lte('starts_at', now)
          .or(`ends_at.is.null,ends_at.gte.${now}`)
          .limit(1)
          .maybeSingle();

        if (error) throw error;
        return (data as Announcement) || null;
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('getActiveAnnouncement error:', err);
    return null;
  }
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  site_name: 'OpenShelf',
  site_logo_url: null,
  site_tagline: '',
  site_hide_title: false,
  maintenance_mode: false,
  registration_open: true,
  uploads_enabled: true,
  reviews_enabled: true,
  max_upload_mb: 600,
  daily_jobs_per_user: 10,
};

export async function getSiteSettings(): Promise<SiteSettings> {
  try {
    return await cachedSWR(
      'site_settings',
      5 * 60_000,
      15 * 60_000,
      async () => {
        const { data, error } = await supabase.from('site_settings').select('*');
        if (error) throw error;
        if (!data) return DEFAULT_SITE_SETTINGS;

        const mapped: Record<string, any> = { ...DEFAULT_SITE_SETTINGS };
        for (const item of data) {
          if (item.key in mapped) {
            mapped[item.key] = item.value;
          }
        }
        return {
          ...DEFAULT_SITE_SETTINGS,
          ...mapped,
          site_name: (() => {
            const raw = typeof mapped.site_name === 'string' ? mapped.site_name.trim() : '';
            if (!raw || /^(e-?book\s*bd|ই-?বুক\s*বিডি)$/i.test(raw)) {
              return DEFAULT_SITE_SETTINGS.site_name;
            }
            return raw;
          })(),
          site_logo_url:
            typeof mapped.site_logo_url === 'string' && mapped.site_logo_url.trim()
              ? mapped.site_logo_url.trim()
              : null,
          site_tagline:
            typeof mapped.site_tagline === 'string' ? mapped.site_tagline.trim() : '',
          site_hide_title: Boolean(mapped.site_hide_title),
        } as SiteSettings;
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('getSiteSettings error:', err);
    return DEFAULT_SITE_SETTINGS;
  }
}

/**
 * Fetch profile for authenticated user (cached & deduplicated)
 */
export async function getProfile(userId: string): Promise<Profile | null> {
  try {
    return await cached(userCacheKey(userId, 'profile'), 60_000, async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) throw error;
      return (data as Profile) || null;
    });
  } catch (err) {
    console.warn('getProfile error:', err);
    return null;
  }
}

/**
 * Update user preferences
 */
export async function updateProfilePreferences(
  userId: string,
  preferences: Record<string, any>
): Promise<void> {
  try {
    await supabase
      .from('profiles')
      .update({ preferences })
      .eq('id', userId);
    invalidate(userCacheKey(userId, 'profile'), false);
    invalidate(`profile:${userId}`, false);
  } catch (err) {
    console.warn('updateProfilePreferences error:', err);
  }
}

/**
 * ============================================================================
 * Book Requests & Voting API
 * Table: book_requests, request_votes
 * RPC: top_requests, fulfill_request, reject_request
 * ============================================================================
 */

export interface GetTopRequestsOptions {
  status?: 'open' | 'fulfilled' | 'rejected';
  sort?: 'votes' | 'new';
  categoryId?: number;
  limit?: number;
  offset?: number;
}

export function getTopRequestsCacheKey(options: GetTopRequestsOptions = {}): string {
  const {
    status = 'open',
    sort = 'votes',
    categoryId,
    limit = 20,
    offset = 0,
  } = options;
  return `requests:${getAuthCacheScope()}:${status}:${sort}:${categoryId ?? 'all'}:${limit}:${offset}`;
}

const REQUEST_COVER_TAG_RE = /\n?<!--req-cover:(https?:\/\/[^\s>]+|data:image\/[^\s>]+)-->\s*$/i;

function parseRequestNoteAndCover(
  rawNote: string | null | undefined,
  rawCoverUrl?: string | null
): { note: string | null; cover_url: string | null } {
  const cleanDirectCover = rawCoverUrl?.trim() || null;
  if (!rawNote) {
    return { note: null, cover_url: cleanDirectCover };
  }
  const match = rawNote.match(REQUEST_COVER_TAG_RE);
  if (!match) {
    return { note: rawNote.trim() || null, cover_url: cleanDirectCover };
  }
  const cleanNote = rawNote.replace(REQUEST_COVER_TAG_RE, '').trim() || null;
  return {
    note: cleanNote,
    cover_url: cleanDirectCover || match[1] || null,
  };
}

function encodeRequestNoteWithCover(
  rawNote: string | null | undefined,
  coverUrl: string | null | undefined
): string | null {
  const { note } = parseRequestNoteAndCover(rawNote, null);
  const cleanCover = coverUrl?.trim();
  if (!cleanCover) return note;
  const tag = `<!--req-cover:${cleanCover}-->`;
  return note ? `${note}\n${tag}` : tag;
}

function normalizeBookRequest(r: any): BookRequest {
  const { note, cover_url } = parseRequestNoteAndCover(r.note, r.cover_url);
  return {
    id: r.id,
    user_id: r.requester_id ?? r.user_id,
    title: r.title,
    author: r.author || '',
    category_id: r.category_id ?? null,
    category_name: r.category_name ?? r.categories?.name ?? null,
    category: r.category ?? r.category_name ?? r.categories?.name ?? null,
    note,
    cover_url,
    status: r.status,
    fulfilled_book_id: r.fulfilled_book_id ?? null,
    fulfilled_book: r.fulfilled_book ?? null,
    reject_reason: r.reject_reason ?? null,
    vote_count: r.vote_count || 0,
    i_voted: Boolean(r.i_voted),
    requester_name: r.requester_name ?? null,
    created_at: r.created_at,
  };
}

export async function uploadRequestCoverImage(userId: string, imageBlob: Blob): Promise<string> {
  const portrait = await makePortraitCover(imageBlob, 400, 600);
  const ext = portrait.type === 'image/webp' ? 'webp' : 'jpg';
  const filePath = `${userId}/request_cover_${Date.now()}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('avatars')
    .upload(filePath, portrait, {
      upsert: true,
      cacheControl: '31536000',
      contentType: portrait.type,
    });

  if (!uploadErr) {
    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
    if (urlData?.publicUrl) return urlData.publicUrl;
  }

  // Fallback: compact 180x270 WebP data URL if bucket upload is unavailable
  const compact = await makePortraitCover(imageBlob, 180, 270);
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(uploadErr || new Error('Cover upload failed'));
    reader.readAsDataURL(compact);
  });
}

export function getTopRequests(options: GetTopRequestsOptions = {}): Promise<BookRequest[]> {
  const {
    status = 'open',
    sort = 'votes',
    categoryId,
    limit = 20,
    offset = 0,
  } = options;

  const cacheKey = getTopRequestsCacheKey(options);

  return cachedSWR(cacheKey, 35_000, 120_000, async () => {
    const rpcParams: Record<string, any> = {
      p_status: status,
      p_sort: sort,
      p_limit: limit,
      p_offset: offset,
    };
    if (categoryId !== undefined) {
      rpcParams.p_category_id = categoryId;
    }

    const isAnon = getAuthCacheScope() === 'anon';
    if (topRequestsRpcAvailable !== false && (!isAnon || topRequestsAnonAllowed !== false)) {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('top_requests', rpcParams);
      if (!rpcErr && rpcData && Array.isArray(rpcData)) {
        topRequestsRpcAvailable = true;
        if (isAnon) topRequestsAnonAllowed = true;

        const baseRows = rpcData.map(normalizeBookRequest);
        // Hydrate native cover_url or fulfilled book cover if RPC omits cover_url
        if (baseRows.length > 0 && bookRequestsCoverColAvailable !== false) {
          const missingCoverIds = baseRows.filter((r) => !r.cover_url).map((r) => r.id);
          if (missingCoverIds.length > 0) {
            try {
              const { data: covRows, error: covErr } = await supabase
                .from('book_requests')
                .select('id, cover_url')
                .in('id', missingCoverIds);
              if (covErr) {
                if (isMissingCapabilityError(covErr)) {
                  bookRequestsCoverColAvailable = false;
                }
              } else {
                bookRequestsCoverColAvailable = true;
                const coverMap = new Map<string, string>();
                for (const cr of covRows || []) {
                  if (cr.cover_url) coverMap.set(cr.id, cr.cover_url);
                }
                for (const row of baseRows) {
                  if (!row.cover_url && coverMap.has(row.id)) {
                    row.cover_url = coverMap.get(row.id) || null;
                  }
                }
              }
            } catch {}
          }
        }
        return baseRows;
      }
      const errStatus = Number((rpcErr as any)?.status || 0);
      const errCode = String((rpcErr as any)?.code || '');
      if (isMissingCapabilityError(rpcErr)) {
        topRequestsRpcAvailable = false;
      } else if (errStatus === 401 || errStatus === 403 || errCode === '42501') {
        if (isAnon) topRequestsAnonAllowed = false;
        else topRequestsRpcAvailable = false;
      }
    }

    const buildSelectColumns = (includeCover: boolean) => `
        id,
        requester_id,
        title,
        author,
        category_id,
        note,
        ${includeCover ? 'cover_url,' : ''}
        status,
        fulfilled_book_id,
        reject_reason,
        vote_count,
        created_at,
        categories(name)
      `;

    const runQuery = async (includeCover: boolean) => {
      let query = supabase
        .from('book_requests')
        .select(buildSelectColumns(includeCover));

      if (status) {
        query = query.eq('status', status);
      }
      if (categoryId) {
        query = query.eq('category_id', categoryId);
      }

      if (sort === 'votes') {
        query = query.order('vote_count', { ascending: false });
      } else {
        query = query.order('created_at', { ascending: false });
      }

      query = query.range(offset, offset + limit - 1);
      return await query;
    };

    let rows: any[] | null = null;
    if (bookRequestsCoverColAvailable !== false) {
      const { data: withCovData, error: withCovErr } = await runQuery(true);
      if (!withCovErr) {
        bookRequestsCoverColAvailable = true;
        rows = withCovData;
      } else if (isMissingCapabilityError(withCovErr)) {
        bookRequestsCoverColAvailable = false;
        const { data: fallbackData, error: fallbackErr } = await runQuery(false);
        if (fallbackErr) throw fallbackErr;
        rows = fallbackData;
      } else {
        throw withCovErr;
      }
    } else {
      const { data: fallbackData, error: fallbackErr } = await runQuery(false);
      if (fallbackErr) throw fallbackErr;
      rows = fallbackData;
    }

    const session = (await supabase.auth.getSession()).data.session;
    let myVotedSet = new Set<string>();

    if (session?.user && rows && rows.length > 0) {
      const ids = rows.map((r: any) => r.id);
      const { data: myVotes } = await supabase
        .from('request_votes')
        .select('request_id')
        .eq('user_id', session.user.id)
        .in('request_id', ids);

      if (myVotes) {
        myVotedSet = new Set(myVotes.map((v: any) => v.request_id));
      }
    }

    return (rows || []).map((r: any) =>
      normalizeBookRequest({
        ...r,
        i_voted: myVotedSet.has(r.id),
      })
    );
  });
}

export async function voteRequest(requestId: string, userId: string): Promise<void> {
  const { error } = await supabase.from('request_votes').insert({
    request_id: requestId,
    user_id: userId,
  });
  if (error) throw error;
  emitRequestsChanged();
}

export async function unvoteRequest(requestId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('request_votes')
    .delete()
    .eq('request_id', requestId)
    .eq('user_id', userId);
  if (error) throw error;
  emitRequestsChanged();
}

export async function createBookRequest(payload: {
  title: string;
  author: string;
  categoryId?: number | null;
  note?: string | null;
  coverUrl?: string | null;
}): Promise<BookRequest> {
  const baseRow = {
    title: payload.title.trim(),
    author: payload.author.trim(),
    category_id: payload.categoryId || null,
    note: payload.note?.trim() || null,
  };
  const cleanCover = payload.coverUrl?.trim() || null;

  if (cleanCover && bookRequestsCoverColAvailable !== false) {
    const { data, error } = await supabase
      .from('book_requests')
      .insert({ ...baseRow, cover_url: cleanCover })
      .select()
      .single();

    if (!error && data) {
      bookRequestsCoverColAvailable = true;
      emitRequestsChanged();
      return normalizeBookRequest(data);
    }

    if (error && !isMissingCapabilityError(error)) {
      throw error;
    }
    if (error && isMissingCapabilityError(error)) {
      bookRequestsCoverColAvailable = false;
    }
  }

  const encodedNote = cleanCover ? encodeRequestNoteWithCover(baseRow.note, cleanCover) : baseRow.note;
  const { data, error } = await supabase
    .from('book_requests')
    .insert({
      ...baseRow,
      note: encodedNote,
    })
    .select()
    .single();

  if (error) throw error;
  emitRequestsChanged();
  return normalizeBookRequest(data);
}

export async function fulfillBookRequest(requestId: string, bookId: string): Promise<void> {
  if (fulfillRequestRpcAvailable !== false) {
    try {
      const { error: rpcErr } = await supabase.rpc('fulfill_request', {
        p_request: requestId,
        p_book: bookId,
      });
      if (!rpcErr) {
        fulfillRequestRpcAvailable = true;
        emitRequestsChanged();
        return;
      }
      if (isMissingCapabilityError(rpcErr)) {
        fulfillRequestRpcAvailable = false;
      }
    } catch {}
  }

  const { error } = await supabase
    .from('book_requests')
    .update({
      status: 'fulfilled',
      fulfilled_book_id: bookId,
    })
    .eq('id', requestId);

  if (error) throw error;
  emitRequestsChanged();
}

export async function rejectBookRequest(requestId: string, reason: string): Promise<void> {
  if (rejectRequestRpcAvailable !== false) {
    try {
      const { error: rpcErr } = await supabase.rpc('reject_request', {
        p_request: requestId,
        p_reason: reason,
      });
      if (!rpcErr) {
        rejectRequestRpcAvailable = true;
        emitRequestsChanged();
        return;
      }
      if (isMissingCapabilityError(rpcErr)) {
        rejectRequestRpcAvailable = false;
      }
    } catch {}
  }

  const { error } = await supabase
    .from('book_requests')
    .update({
      status: 'rejected',
      reject_reason: reason,
    })
    .eq('id', requestId);

  if (error) throw error;
  emitRequestsChanged();
}

/**
 * ============================================================================
 * Admin Management API
 * Categories, Users, Settings
 * ============================================================================
 */

export async function adminGetAllCategories(): Promise<Category[]> {
  try {
    return await cached('admin:categories', 60_000, async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('sort_order', { ascending: true });

      if (error) throw error;
      return (data || []) as Category[];
    });
  } catch (err) {
    console.warn('adminGetAllCategories error:', err);
    return [];
  }
}

export async function adminCreateCategory(cat: {
  name: string;
  slug: string;
  parent_id?: number | null;
  kind?: string;
  description?: string;
  sort_order?: number;
}): Promise<Category> {
  const { data, error } = await supabase
    .from('categories')
    .insert({
      name: cat.name.trim(),
      slug: cat.slug.trim(),
      parent_id: cat.parent_id || null,
      kind: cat.kind || 'general',
      description: cat.description?.trim() || null,
      sort_order: cat.sort_order || 0,
      is_active: true,
    })
    .select()
    .single();

  if (error) throw error;
  invalidate('categories');
  invalidate('admin:categories');
  return data as Category;
}

export async function adminUpdateCategory(
  id: number,
  updates: Partial<Category>
): Promise<void> {
  const { error } = await supabase
    .from('categories')
    .update(updates)
    .eq('id', id);

  if (error) throw error;
  invalidate('categories');
  invalidate('admin:categories');
}

export interface AdminUsersOptions extends PaginationOptions {
  q?: string;
}

export async function adminGetAllUsers(options: AdminUsersOptions = {}): Promise<Profile[]> {
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;
  const safeQ = sanitizeFilterQuery(options.q || '');

  try {
    return await cached(`admin:users:${safeQ}:${limit}:${offset}`, 30_000, async () => {
      let query = supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, role, banned, banned_reason, created_at');

      if (safeQ) {
        query = query.or(`display_name.ilike.%${safeQ}%,username.ilike.%${safeQ}%`);
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      return (data || []) as unknown as Profile[];
    });
  } catch (err) {
    console.warn('adminGetAllUsers error:', err);
    return [];
  }
}

export async function adminBanUser(targetUserId: string, reason: string): Promise<void> {
  if (banUserRpcAvailable !== false) {
    try {
      const { error: rpcErr } = await supabase.rpc('ban_user', {
        target: targetUserId,
        reason,
      });
      if (!rpcErr) {
        banUserRpcAvailable = true;
        invalidate('admin:users:');
        invalidate('profile:');
        return;
      }
      if (isMissingCapabilityError(rpcErr)) {
        banUserRpcAvailable = false;
      }
    } catch {}
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      banned: true,
      banned_reason: reason,
      banned_at: new Date().toISOString(),
    })
    .eq('id', targetUserId);

  if (error) throw error;
  invalidate('admin:users:');
  invalidate('profile:');
}

export async function adminUnbanUser(targetUserId: string): Promise<void> {
  if (unbanUserRpcAvailable !== false) {
    try {
      const { error: rpcErr } = await supabase.rpc('unban_user', {
        target: targetUserId,
      });
      if (!rpcErr) {
        unbanUserRpcAvailable = true;
        invalidate('admin:users:');
        invalidate('profile:');
        return;
      }
      if (isMissingCapabilityError(rpcErr)) {
        unbanUserRpcAvailable = false;
      }
    } catch {}
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      banned: false,
      banned_reason: null,
      banned_at: null,
    })
    .eq('id', targetUserId);

  if (error) throw error;
  invalidate('admin:users:');
  invalidate('profile:');
}

export async function adminUpdateSiteSetting(
  key: string,
  value: any,
  isPublic = true
): Promise<void> {
  const { error } = await supabase
    .from('site_settings')
    .upsert({ key, value, is_public: isPublic });

  if (error) throw error;
  emitSiteSettingsChanged();
}

export async function adminUpdateSiteSettingsBatch(
  entries: Array<{ key: string; value: any; description?: string; is_public?: boolean }>
): Promise<void> {
  if (entries.length === 0) return;
  const rows = entries.map((entry) => ({
    key: entry.key,
    value: entry.value,
    is_public: entry.is_public ?? true,
    ...(entry.description ? { description: entry.description } : {}),
  }));

  const { error } = await supabase.from('site_settings').upsert(rows);
  if (error) throw error;
  emitSiteSettingsChanged();
}

/**
 * Fetch books uploaded by a specific user (paginated & cached)
 */
export async function getUserUploadedBooks(
  userId: string,
  options: UploadListOptions = {}
): Promise<Book[]> {
  return getMyUploads(userId, options);
}

export interface PublicProfileRecord {
  id: string;
  display_name: string | null;
  username?: string | null;
  avatar_url: string | null;
  banner_url?: string | null;
  bio?: string | null;
  role?: string | null;
  follower_count?: number;
  i_follow?: boolean;
  preferences?: Record<string, any> | null;
  created_at: string;
}

/**
 * Fetch public profile information for any contributor by UUID or @username (anon safe)
 */
export async function getPublicProfile(idOrUsername: string): Promise<PublicProfileRecord | null> {
  const cleanKey = (idOrUsername || '').trim().replace(/^@+/, '');
  if (!cleanKey) return null;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanKey);

  try {
    return await cachedSWR(
      `profile:${getAuthCacheScope()}:${cleanKey.toLowerCase()}`,
      120_000,
      480_000,
      async () => {
        // 1. Prefer hardened security definer RPC (supports UUID or username + anon safe)
        if (getPublicProfileRpcAvailable !== false) {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('get_public_profile', {
            p_id_or_username: cleanKey,
          });
          if (!rpcErr && rpcData) {
            getPublicProfileRpcAvailable = true;
            return rpcData as PublicProfileRecord;
          }
          if (isMissingCapabilityError(rpcErr)) {
            getPublicProfileRpcAvailable = false;
          }
        }

        // 2. Fallback to public_profiles view
        if (publicProfilesViewAvailable !== false) {
          let viewQ = supabase.from('public_profiles').select('*');
          viewQ = isUuid ? viewQ.eq('id', cleanKey) : viewQ.ilike('username', cleanKey);
          const { data, error } = await viewQ.maybeSingle();

          if (!error && data) {
            publicProfilesViewAvailable = true;
            return data as PublicProfileRecord;
          }
          if (isMissingCapabilityError(error)) {
            publicProfilesViewAvailable = false;
          }
        }

        // 3. Last-resort direct profiles select (works for own profile / staff)
        let profQ = supabase
          .from('profiles')
          .select('id, display_name, username, avatar_url, banner_url, preferences, bio, role, created_at');
        profQ = isUuid ? profQ.eq('id', cleanKey) : profQ.ilike('username', cleanKey);
        const { data: pData, error: pError } = await profQ.maybeSingle();

        if (pError) throw pError;
        return (pData as PublicProfileRecord) || null;
      },
      { persistL2: true }
    );
  } catch (err) {
    console.warn('getPublicProfile error:', err);
    return null;
  }
}

const CREATOR_FOLLOW_LOCAL_KEY = 'ebookbd_followed_creators_v1';

function readLocalCreatorFollows(): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = window.localStorage.getItem(CREATOR_FOLLOW_LOCAL_KEY);
    return new Set<string>(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function writeLocalCreatorFollows(set: Set<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CREATOR_FOLLOW_LOCAL_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

/**
 * Fetch creator follower count & viewer follow status from DB (or localStorage fallback if unmigrated)
 */
export async function getCreatorFollowState(
  creatorId: string,
  viewerId?: string | null
): Promise<{ followerCount: number; iFollow: boolean }> {
  if (!creatorId) return { followerCount: 0, iFollow: false };

  if (creatorFollowsTableAvailable !== false) {
    try {
      const { data, error } = await supabase.rpc('get_creator_follow_state', {
        p_creator_id: creatorId,
      });
      if (!error && data) {
        creatorFollowsTableAvailable = true;
        return {
          followerCount: Number((data as any).follower_count || 0),
          iFollow: Boolean((data as any).i_follow),
        };
      }
      if (isMissingCapabilityError(error)) {
        creatorFollowsTableAvailable = false;
      }
    } catch {
      // fall through
    }
  }

  // Direct table fallback if RPC unavailable but table exists
  if (creatorFollowsTableAvailable !== false && viewerId) {
    try {
      const { data, error } = await supabase
        .from('creator_follows')
        .select('follower_id')
        .eq('creator_id', creatorId)
        .eq('follower_id', viewerId)
        .maybeSingle();
      if (!error) {
        creatorFollowsTableAvailable = true;
        return { followerCount: data ? 1 : 0, iFollow: Boolean(data) };
      }
      if (isMissingCapabilityError(error)) {
        creatorFollowsTableAvailable = false;
      }
    } catch {}
  }

  const localSet = readLocalCreatorFollows();
  const has = localSet.has(creatorId);
  return { followerCount: has ? 1 : 0, iFollow: has };
}

/**
 * Toggle creator follow in PostgreSQL (public.creator_follows), with graceful fallback
 */
export async function toggleCreatorFollow(
  creatorId: string,
  viewerId?: string | null
): Promise<{ following: boolean; followerCount: number }> {
  if (!creatorId) return { following: false, followerCount: 0 };

  if (viewerId && creatorFollowsTableAvailable !== false) {
    try {
      const { data: existing, error: selErr } = await supabase
        .from('creator_follows')
        .select('follower_id')
        .eq('follower_id', viewerId)
        .eq('creator_id', creatorId)
        .maybeSingle();

      if (!selErr) {
        creatorFollowsTableAvailable = true;
        let nextFollowing = false;
        if (existing) {
          const { error: delErr } = await supabase
            .from('creator_follows')
            .delete()
            .eq('follower_id', viewerId)
            .eq('creator_id', creatorId);
          if (delErr) throw delErr;
          nextFollowing = false;
        } else {
          const { error: insErr } = await supabase
            .from('creator_follows')
            .insert({ follower_id: viewerId, creator_id: creatorId });
          if (insErr) throw insErr;
          nextFollowing = true;
        }
        invalidate(`profile:${getAuthCacheScope()}:`);
        const state = await getCreatorFollowState(creatorId, viewerId);
        return { following: nextFollowing, followerCount: state.followerCount };
      } else if (isMissingCapabilityError(selErr)) {
        creatorFollowsTableAvailable = false;
      }
    } catch (err) {
      if (isMissingCapabilityError(err)) {
        creatorFollowsTableAvailable = false;
      } else {
        throw err;
      }
    }
  }

  const localSet = readLocalCreatorFollows();
  const nextFollowing = !localSet.has(creatorId);
  if (nextFollowing) localSet.add(creatorId);
  else localSet.delete(creatorId);
  writeLocalCreatorFollows(localSet);
  return { following: nextFollowing, followerCount: nextFollowing ? 1 : 0 };
}

/**
 * Load user's followed & notified authors from public.author_follows
 */
export async function getUserAuthorFollows(userId: string): Promise<{
  followed: Set<string>;
  notified: Set<string>;
  fromDb: boolean;
}> {
  if (!userId || authorFollowsTableAvailable === false) {
    return { followed: new Set(), notified: new Set(), fromDb: false };
  }
  try {
    const { data, error } = await supabase
      .from('author_follows')
      .select('normalized_author_name, notify_new_books')
      .eq('user_id', userId);

    if (error) {
      if (isMissingCapabilityError(error)) authorFollowsTableAvailable = false;
      return { followed: new Set(), notified: new Set(), fromDb: false };
    }
    authorFollowsTableAvailable = true;
    const followed = new Set<string>();
    const notified = new Set<string>();
    for (const row of (data || []) as Array<{ normalized_author_name: string; notify_new_books: boolean }>) {
      const k = normalizeAuthorKey(row.normalized_author_name);
      if (!k) continue;
      followed.add(k);
      if (row.notify_new_books) notified.add(k);
    }
    return { followed, notified, fromDb: true };
  } catch {
    return { followed: new Set(), notified: new Set(), fromDb: false };
  }
}

export async function toggleAuthorFollowDB(
  userId: string,
  authorName: string,
  shouldFollow: boolean
): Promise<boolean> {
  const cleanName = authorName.trim().replace(/\s+/g, ' ');
  const key = normalizeAuthorKey(cleanName);
  if (!userId || !key || authorFollowsTableAvailable === false) return false;
  try {
    if (shouldFollow) {
      const { error } = await supabase.from('author_follows').upsert(
        {
          user_id: userId,
          normalized_author_name: key,
          author_name: cleanName,
        },
        { onConflict: 'user_id,normalized_author_name' }
      );
      if (error) {
        if (isMissingCapabilityError(error)) authorFollowsTableAvailable = false;
        return false;
      }
    } else {
      const { error } = await supabase
        .from('author_follows')
        .delete()
        .eq('user_id', userId)
        .eq('normalized_author_name', key);
      if (error) {
        if (isMissingCapabilityError(error)) authorFollowsTableAvailable = false;
        return false;
      }
    }
    authorFollowsTableAvailable = true;
    return true;
  } catch {
    return false;
  }
}

export async function toggleAuthorNotifyDB(
  userId: string,
  authorName: string,
  shouldNotify: boolean
): Promise<boolean> {
  const cleanName = authorName.trim().replace(/\s+/g, ' ');
  const key = normalizeAuthorKey(cleanName);
  if (!userId || !key || authorFollowsTableAvailable === false) return false;
  try {
    const { error } = await supabase.from('author_follows').upsert(
      {
        user_id: userId,
        normalized_author_name: key,
        author_name: cleanName,
        notify_new_books: shouldNotify,
      },
      { onConflict: 'user_id,normalized_author_name' }
    );
    if (error) {
      if (isMissingCapabilityError(error)) authorFollowsTableAvailable = false;
      return false;
    }
    authorFollowsTableAvailable = true;
    return true;
  } catch {
    return false;
  }
}

export interface PublicUploaderBooksOptions extends PaginationOptions {
  q?: string;
}

/**
 * Fetch approved books contributed by a specific uploader (paginated, filterable & cached)
 */
export async function getPublicUploaderBooks(
  userId: string,
  options: PublicUploaderBooksOptions = {}
): Promise<Book[]> {
  const limit = options.limit ?? 12;
  const offset = options.offset ?? 0;
  const safeQ = sanitizeFilterQuery(options.q || '');

  try {
    return await cachedSWR(
      `uploader:${userId}:books:${safeQ}:${limit}:${offset}`,
      120_000,
      360_000,
      async () => {
        let query = supabase
          .from('books')
          .select(BOOK_LIST_COLUMNS)
          .eq('uploader_id', userId)
          .eq('status', 'approved')
          .eq('is_private', false);

        if (safeQ) {
          query = query.or(`title.ilike.%${safeQ}%,category.ilike.%${safeQ}%`);
        }

        const { data, error } = await query
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);

        if (error) throw error;
        return hydrateBookList((data || []) as unknown as Book[]);
      },
      { persistL2: !safeQ }
    );
  } catch (err) {
    console.warn('Error fetching public uploader books:', err);
    return [];
  }
}

/**
 * Fetch aggregate count + download sum for a public contributor without pulling all rows
 */
export async function getPublicUploaderStats(userId: string): Promise<{
  totalBooks: number;
  totalDownloads: number;
}> {
  try {
    return await cachedSWR(
      `uploader:${userId}:stats`,
      120_000,
      360_000,
      async () => {
        const { data, error } = await supabase
          .from('books')
          .select('download_count')
          .eq('uploader_id', userId)
          .eq('status', 'approved')
          .eq('is_private', false);

        if (error) throw error;
        if (!data) return { totalBooks: 0, totalDownloads: 0 };
        let totalDownloads = 0;
        for (const row of data) {
          totalDownloads += row.download_count || 0;
        }
        return { totalBooks: data.length, totalDownloads };
      },
      { persistL2: true }
    );
  } catch {
    return { totalBooks: 0, totalDownloads: 0 };
  }
}

const prefetchedBookIds = new Set<string>();
const prefetchedCoverUrls = new Set<string>();

/**
 * Warm BookDetail queries & cover image on hover/touch for instant navigation
 */
export function prefetchBookDetail(
  book: Pick<Book, 'id' | 'description' | 'file_url' | 'uploader_id' | 'cover_url'>
): void {
  if (!book?.id) return;

  if (book.cover_url && typeof Image !== 'undefined' && !prefetchedCoverUrls.has(book.cover_url)) {
    prefetchedCoverUrls.add(book.cover_url);
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.src = book.cover_url;
  }

  if (prefetchedBookIds.has(book.id)) return;
  prefetchedBookIds.add(book.id);
  if (prefetchedBookIds.size > 120) {
    prefetchedBookIds.clear();
  }

  if (book.file_url === undefined || book.description === undefined) {
    prefetch(
      `book:${book.id}`,
      60_000,
      async () => {
        const { data, error } = await supabase.from('books').select('*').eq('id', book.id).single();
        if (error) throw error;
        return hydrateBookRecord(data as Book);
      },
      { persistL2: true }
    );
  }

  prefetch(`reviews:${book.id}:11:0`, 30_000, () => getReviews(book.id, { limit: 11, offset: 0 }));
  prefetch(`related:${book.id}:4`, 120_000, () => getRelatedBooks(book.id, 4), { persistL2: true });
  if (book.uploader_id) {
    const profileKey = `profile:${getAuthCacheScope()}:${book.uploader_id.toLowerCase()}`;
    prefetch(profileKey, 120_000, () => getPublicProfile(book.uploader_id!), { persistL2: true });
  }
}

/**
 * Helper to paginate all rows without silent truncation
 */
async function fetchAllRows<T>(table: string, cols: string, page = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from(table)
      .select(cols)
      .order('id')
      .range(from, from + page - 1);
    if (error) throw error;
    out.push(...((data || []) as T[]));
    if (!data || data.length < page) break;
  }
  return out;
}

/**
 * Export full catalog snapshot for disaster recovery and daily backups
 */
export async function adminExportCatalogBackup(): Promise<{
  timestamp: string;
  version: string;
  counts: { books: number; categories: number; tags: number; requests: number };
  data: {
    categories: Category[];
    tags: Tag[];
    books: Partial<Book>[];
    requests: BookRequest[];
  };
}> {
  const [cats, tags, allBooks, allRequests] = await Promise.all([
    supabase.from('categories').select('*'),
    supabase.from('tags').select('*'),
    fetchAllRows<Partial<Book>>('books', 'id, title, author, category, category_id, size_bytes, sha256, status, created_at'),
    fetchAllRows<BookRequest>('book_requests', '*'),
  ]);

  return {
    timestamp: new Date().toISOString(),
    version: '1.0',
    counts: {
      books: allBooks.length,
      categories: cats.data?.length || 0,
      tags: tags.data?.length || 0,
      requests: allRequests.length,
    },
    data: {
      categories: (cats.data || []) as Category[],
      tags: (tags.data || []) as Tag[],
      books: allBooks,
      requests: allRequests,
    },
  };
}

/**
 * Persist publication chronology, author portrait, cover reuse, and edition linkage.
 * Writes native DB columns first, falling back to embedded description metadata + localStorage if needed.
 */
export async function saveBookArchiveMeta(
  bookId: string,
  meta: BookArchiveMetaUpdate,
  options?: { baseDescription?: string | null; authorName?: string | null }
): Promise<void> {
  if (!bookId) return;

  const localMap = readLocalBookMeta();
  localMap[bookId] = {
    ...(localMap[bookId] || {}),
    ...meta,
  };
  writeLocalBookMeta(localMap);

  if (options?.authorName && meta.author_avatar_url) {
    const aMap = readLocalAuthorMeta();
    const key = normalizeAuthorKey(options.authorName);
    if (key) {
      aMap[key] = {
        ...(aMap[key] || {}),
        avatar_url: meta.author_avatar_url,
        updated_at: new Date().toISOString(),
      };
      writeLocalAuthorMeta(aMap);
    }
    saveAuthorPhoto(options.authorName, meta.author_avatar_url).catch(() => {});
  }

  const nativePayload: Record<string, any> = {};
  if (meta.cover_url !== undefined) nativePayload.cover_url = meta.cover_url;
  if (meta.language !== undefined && meta.language) nativePayload.language = meta.language;
  if (meta.published_year !== undefined) nativePayload.published_year = meta.published_year;
  if (meta.published_date !== undefined) nativePayload.published_date = meta.published_date;
  if (meta.edition_number !== undefined) nativePayload.edition_number = meta.edition_number;
  if (meta.edition_label !== undefined) nativePayload.edition_label = meta.edition_label;
  if (meta.parent_book_id !== undefined) nativePayload.parent_book_id = meta.parent_book_id;
  if (meta.work_group_id !== undefined) nativePayload.work_group_id = meta.work_group_id;
  if (meta.author_avatar_url !== undefined) nativePayload.author_avatar_url = meta.author_avatar_url;
  if (Array.isArray(meta.tags) && meta.tags.length > 0) {
    nativePayload.description = encodeBookArchiveDescription(
      options?.baseDescription ?? null,
      localMap[bookId]
    );
  }

  if (Object.keys(nativePayload).length > 0) {
    try {
      const { error } = await supabase
        .from('books')
        .update(nativePayload)
        .eq('id', bookId);

      if (error && isMissingCapabilityError(error)) {
        let baseDesc = options?.baseDescription;
        if (baseDesc === undefined) {
          const { data: existingRow } = await supabase
            .from('books')
            .select('description')
            .eq('id', bookId)
            .maybeSingle();
          baseDesc = existingRow?.description ?? null;
        }
        const fallbackUpdate: Record<string, any> = {
          description: encodeBookArchiveDescription(baseDesc, localMap[bookId]),
        };
        if (meta.cover_url !== undefined) {
          fallbackUpdate.cover_url = meta.cover_url;
        }
        if (meta.language !== undefined && meta.language) {
          fallbackUpdate.language = meta.language;
        }
        await supabase.from('books').update(fallbackUpdate).eq('id', bookId);
      }
    } catch {
      // localStorage already updated cleanly
    }
  }

  invalidate(`book:${bookId}`);
  invalidate('authors:');
  invalidate('editions:');
  invalidate('tags');
  invalidateCatalogCaches(true);
}

/**
 * Save or update an author's portrait photo and brief
 */
export async function saveAuthorPhoto(
  authorName: string,
  avatarUrl?: string | null,
  bio?: string | null
): Promise<void> {
  const cleanName = authorName.trim().replace(/\s+/g, ' ');
  const key = normalizeAuthorKey(cleanName);
  if (!key) return;

  const map = readLocalAuthorMeta();
  map[key] = {
    ...(map[key] || {}),
    ...(avatarUrl !== undefined ? { avatar_url: avatarUrl } : {}),
    ...(bio !== undefined ? { bio } : {}),
    updated_at: new Date().toISOString(),
  };
  writeLocalAuthorMeta(map);

  if (authorsTableAvailable !== false) {
    try {
      const payload: Record<string, any> = {
        name: cleanName,
        updated_at: new Date().toISOString(),
      };
      if (avatarUrl !== undefined) payload.avatar_url = avatarUrl;
      if (bio !== undefined) payload.bio = bio;
      const { error } = await supabase
        .from('authors')
        .upsert(payload, { onConflict: 'normalized_name' });
      if (!error) {
        authorsTableAvailable = true;
      } else if (isMissingCapabilityError(error)) {
        authorsTableAvailable = false;
      }
    } catch {
      // gracefully ignore if RLS or table not migrated
    }
  }

  invalidate('authors:');
}

/**
 * Lightweight, index-backed author autocomplete for large-scale databases.
 * Never loads full catalog; queries only up to `limit` matching rows on demand.
 */
export async function searchAuthorsAutocomplete(
  query: string,
  limit = 8
): Promise<AuthorSummary[]> {
  const clean = query.trim().replace(/\s+/g, ' ');
  const norm = normalizeAuthorKey(clean);
  const safeLim = Math.min(Math.max(limit, 1), 24);

  return cachedSWR(
    `authors:ac:${norm || '__top__'}:${safeLim}`,
    60_000,
    240_000,
    async () => {
      // 1. Primary fast path: trigram-indexed RPC on public.authors
      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('autocomplete_authors', {
          p_query: clean,
          p_limit: safeLim,
        });
        if (!rpcErr && Array.isArray(rpcRows)) {
          const localMeta = readLocalAuthorMeta();
          return (rpcRows as Array<{
            name: string;
            avatar_url?: string | null;
            bio?: string | null;
            book_count?: number;
            total_downloads?: number;
          }>).map((r): AuthorSummary => {
            const k = normalizeAuthorKey(r.name);
            const loc = localMeta[k];
            return {
              name: r.name,
              slug: encodeURIComponent(r.name),
              avatar_url: r.avatar_url || loc?.avatar_url || null,
              bio: r.bio ?? loc?.bio ?? null,
              book_count: Number(r.book_count || 0),
              total_downloads: Number(r.total_downloads || 0),
              total_views: 0,
              avg_rating: 0,
              earliest_year: null,
              latest_year: null,
              latest_upload_at: '',
              preview_covers: [],
              categories: [],
            };
          });
        }
      } catch {
        // Fallback below if RPC not yet installed
      }

      // 2. Fallback: indexed query on public.authors + bounded trigram books query
      const safe = sanitizeFilterQuery(clean);
      const localMeta = readLocalAuthorMeta();
      const map = new Map<string, AuthorSummary>();

      if (authorsTableAvailable !== false) {
        try {
          let q = supabase.from('authors').select('name, avatar_url, bio').limit(safeLim);
          if (safe) {
            q = q.ilike('name', `%${safe}%`);
          }
          const { data: aRows, error: aErr } = await q;
          if (!aErr && Array.isArray(aRows)) {
            authorsTableAvailable = true;
            for (const row of aRows as Array<{ name: string; avatar_url?: string | null; bio?: string | null }>) {
              const k = normalizeAuthorKey(row.name);
              if (!k || map.has(k)) continue;
              const loc = localMeta[k];
              map.set(k, {
                name: row.name,
                slug: encodeURIComponent(row.name),
                avatar_url: row.avatar_url || loc?.avatar_url || null,
                bio: row.bio ?? loc?.bio ?? null,
                book_count: 0,
                total_downloads: 0,
                total_views: 0,
                avg_rating: 0,
                earliest_year: null,
                latest_year: null,
                latest_upload_at: '',
                preview_covers: [],
                categories: [],
              });
            }
          } else if (isMissingCapabilityError(aErr)) {
            authorsTableAvailable = false;
          }
        } catch {}
      }

      if (map.size < safeLim) {
        let bq = supabase
          .from('books')
          .select('author, author_avatar_url, download_count, created_at')
          .eq('status', 'approved')
          .eq('is_private', false)
          .order('download_count', { ascending: false })
          .limit(safeLim * 4);
        if (safe) {
          bq = bq.ilike('author', `%${safe}%`);
        }
        const { data: bRows } = await bq;
        for (const row of (bRows || []) as Array<{
          author?: string | null;
          author_avatar_url?: string | null;
          download_count?: number;
          created_at?: string;
        }>) {
          const display = (row.author || '').trim().replace(/\s+/g, ' ');
          if (!display) continue;
          const k = normalizeAuthorKey(display);
          const existing = map.get(k);
          if (existing) {
            existing.book_count += 1;
            existing.total_downloads += row.download_count || 0;
            if (!existing.avatar_url && row.author_avatar_url) {
              existing.avatar_url = row.author_avatar_url;
            }
          } else if (map.size < safeLim) {
            const loc = localMeta[k];
            map.set(k, {
              name: display,
              slug: encodeURIComponent(display),
              avatar_url: loc?.avatar_url || row.author_avatar_url || null,
              bio: loc?.bio ?? null,
              book_count: 1,
              total_downloads: row.download_count || 0,
              total_views: 0,
              avg_rating: 0,
              earliest_year: null,
              latest_year: null,
              latest_upload_at: row.created_at || '',
              preview_covers: [],
              categories: [],
            });
          }
        }
      }

      return Array.from(map.values())
        .sort((a, b) => {
          if (norm) {
            const aStarts = normalizeAuthorKey(a.name).startsWith(norm) ? 0 : 1;
            const bStarts = normalizeAuthorKey(b.name).startsWith(norm) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
          }
          return b.book_count - a.book_count || b.total_downloads - a.total_downloads;
        })
        .slice(0, safeLim);
    },
    { persistL2: true }
  );
}

/**
 * O(1) indexed exact match lookup for checking whether an author already exists in a large DB.
 */
export async function findExactAuthor(authorName: string): Promise<AuthorSummary | null> {
  const clean = authorName.trim().replace(/\s+/g, ' ');
  const key = normalizeAuthorKey(clean);
  if (!key) return null;

  return cachedSWR(
    `authors:exact:${key}`,
    60_000,
    240_000,
    async () => {
      const localRec = readLocalAuthorMeta()[key];

      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('match_author_exact', {
          p_name: clean,
        });
        if (!rpcErr && Array.isArray(rpcRows)) {
          const row = rpcRows[0] as
            | {
                name: string;
                avatar_url?: string | null;
                bio?: string | null;
                book_count?: number;
                total_downloads?: number;
              }
            | undefined;
          if (row) {
            return {
              name: row.name,
              slug: encodeURIComponent(row.name),
              avatar_url: row.avatar_url || localRec?.avatar_url || null,
              bio: row.bio ?? localRec?.bio ?? null,
              book_count: Number(row.book_count || 0),
              total_downloads: Number(row.total_downloads || 0),
              total_views: 0,
              avg_rating: 0,
              earliest_year: null,
              latest_year: null,
              latest_upload_at: '',
              preview_covers: [],
              categories: [],
            };
          }
          return null;
        }
      } catch {
        // Fallback below if RPC not yet installed
      }

      if (authorsTableAvailable !== false) {
        try {
          const { data: aRow, error: aErr } = await supabase
            .from('authors')
            .select('name, avatar_url, bio')
            .eq('normalized_name', key)
            .maybeSingle();
          if (!aErr && aRow) {
            authorsTableAvailable = true;
            return {
              name: aRow.name,
              slug: encodeURIComponent(aRow.name),
              avatar_url: aRow.avatar_url || localRec?.avatar_url || null,
              bio: aRow.bio ?? localRec?.bio ?? null,
              book_count: 1,
              total_downloads: 0,
              total_views: 0,
              avg_rating: 0,
              earliest_year: null,
              latest_year: null,
              latest_upload_at: '',
              preview_covers: [],
              categories: [],
            };
          }
          if (isMissingCapabilityError(aErr)) authorsTableAvailable = false;
        } catch {}
      }

      const safe = sanitizeFilterQuery(clean);
      const { data: bRow } = await supabase
        .from('books')
        .select('author, author_avatar_url, created_at')
        .eq('status', 'approved')
        .eq('is_private', false)
        .ilike('author', safe)
        .limit(1)
        .maybeSingle();

      if (bRow && normalizeAuthorKey(bRow.author) === key) {
        return {
          name: (bRow.author || clean).trim(),
          slug: encodeURIComponent((bRow.author || clean).trim()),
          avatar_url: localRec?.avatar_url || bRow.author_avatar_url || null,
          bio: localRec?.bio ?? null,
          book_count: 1,
          total_downloads: 0,
          total_views: 0,
          avg_rating: 0,
          earliest_year: null,
          latest_year: null,
          latest_upload_at: bRow.created_at || '',
          preview_covers: [],
          categories: [],
        };
      }

      return null;
    },
    { persistL2: true }
  );
}

/**
 * Server-side paginated author directory lookup for large-scale databases.
 */
export async function searchAuthorsDirectoryPage(params: {
  query?: string;
  sort?: 'books' | 'downloads' | 'latest_pub' | 'name';
  limit?: number;
  offset?: number;
} = {}): Promise<{ authors: AuthorSummary[]; hasMore: boolean }> {
  const clean = (params.query || '').trim().replace(/\s+/g, ' ');
  const sort = params.sort || 'books';
  const limit = Math.min(Math.max(params.limit ?? 24, 1), 48);
  const offset = Math.max(params.offset ?? 0, 0);

  return cachedSWR(
    `authors:page:${normalizeAuthorKey(clean)}:${sort}:${limit}:${offset}`,
    45_000,
    180_000,
    async () => {
      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('search_authors_directory', {
          p_query: clean || null,
          p_sort: sort,
          p_limit: limit + 1,
          p_offset: offset,
        });
        if (!rpcErr && Array.isArray(rpcRows)) {
          const hasMore = rpcRows.length > limit;
          const sliced = rpcRows.slice(0, limit);
          const localMeta = readLocalAuthorMeta();
          const authors = sliced.map((r: any): AuthorSummary => {
            const k = normalizeAuthorKey(r.name);
            const loc = localMeta[k];
            const covers = Array.isArray(r.preview_covers) ? r.preview_covers : [];
            return {
              name: r.name,
              slug: encodeURIComponent(r.name),
              avatar_url: r.avatar_url || loc?.avatar_url || null,
              bio: r.bio ?? loc?.bio ?? null,
              book_count: Number(r.book_count || 0),
              total_downloads: Number(r.total_downloads || 0),
              total_views: Number(r.total_views || 0),
              avg_rating: 0,
              earliest_year: r.earliest_year ?? null,
              latest_year: r.latest_year ?? null,
              latest_upload_at: r.latest_upload_at || '',
              preview_covers: covers,
              categories: Array.isArray(r.categories) ? r.categories : [],
            };
          });
          return { authors, hasMore };
        }
      } catch {
        // Fallback below when RPC is not yet deployed
      }

      // Bounded fallback when SQL RPC is unavailable
      const all = await getAuthorsDirectory();
      const qLower = clean.toLowerCase();
      const filtered = qLower
        ? all.filter(
            (a) =>
              a.name.toLowerCase().includes(qLower) ||
              a.categories.some((c) => c.toLowerCase().includes(qLower))
          )
        : [...all];

      filtered.sort((a, b) => {
        switch (sort) {
          case 'downloads':
            return b.total_downloads - a.total_downloads || b.book_count - a.book_count;
          case 'latest_pub': {
            const yrA = a.latest_year ?? 0;
            const yrB = b.latest_year ?? 0;
            if (yrA !== yrB) return yrB - yrA;
            return b.latest_upload_at.localeCompare(a.latest_upload_at);
          }
          case 'name':
            return a.name.localeCompare(b.name);
          case 'books':
          default:
            return b.book_count - a.book_count || b.total_downloads - a.total_downloads;
        }
      });

      return {
        authors: filtered.slice(offset, offset + limit),
        hasMore: offset + limit < filtered.length,
      };
    },
    { persistL2: true }
  );
}

/**
 * Legacy directory helper (bounded fallback for pre-migration environments)
 */
export async function getAuthorsDirectory(): Promise<AuthorSummary[]> {
  return cachedSWR(
    'authors:directory',
    60_000,
    240_000,
    async () => {
      // Try server-side indexed RPC first (fast, pre-aggregated)
      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('search_authors_directory', {
          p_query: null,
          p_sort: 'books',
          p_limit: 48,
          p_offset: 0,
        });
        if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
          const localMeta = readLocalAuthorMeta();
          return (rpcRows as any[]).map((r): AuthorSummary => {
            const k = normalizeAuthorKey(r.name);
            const loc = localMeta[k];
            return {
              name: r.name,
              slug: encodeURIComponent(r.name),
              avatar_url: r.avatar_url || loc?.avatar_url || null,
              bio: r.bio ?? loc?.bio ?? null,
              book_count: Number(r.book_count || 0),
              total_downloads: Number(r.total_downloads || 0),
              total_views: Number(r.total_views || 0),
              avg_rating: 0,
              earliest_year: r.earliest_year ?? null,
              latest_year: r.latest_year ?? null,
              latest_upload_at: r.latest_upload_at || '',
              preview_covers: Array.isArray(r.preview_covers) ? r.preview_covers : [],
              categories: Array.isArray(r.categories) ? r.categories : [],
            };
          });
        }
      } catch {
        // Fallback below
      }

      const { data, error } = await supabase
        .from('books')
        .select(BOOK_LIST_COLUMNS)
        .eq('status', 'approved')
        .eq('is_private', false)
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw error;

      const books = hydrateBookList((data || []) as unknown as Book[]);

      const authorTableMap = new Map<string, { avatar_url?: string | null; bio?: string | null }>();
      if (authorsTableAvailable !== false) {
        try {
          const { data: aRows, error: aErr } = await supabase
            .from('authors')
            .select('name, avatar_url, bio')
            .limit(300);
          if (!aErr && Array.isArray(aRows)) {
            authorsTableAvailable = true;
            for (const row of aRows as any[]) {
              const k = normalizeAuthorKey(row.name);
              if (k) authorTableMap.set(k, { avatar_url: row.avatar_url, bio: row.bio });
            }
          } else if (isMissingCapabilityError(aErr)) {
            authorsTableAvailable = false;
          }
        } catch {}
      }

      const localAuthorMeta = readLocalAuthorMeta();
      const grouped = new Map<
        string,
        {
          name: string;
          books: Book[];
          avatar_url: string | null;
          bio: string | null;
          downloads: number;
          views: number;
          ratingSum: number;
          ratingWeight: number;
          earliestYear: number | null;
          latestYear: number | null;
          latestUploadAt: string;
          categories: Set<string>;
        }
      >();

      for (const b of books) {
        const displayAuthor = (b.author || '').trim().replace(/\s+/g, ' ');
        if (!displayAuthor) continue;
        const key = normalizeAuthorKey(displayAuthor);

        let entry = grouped.get(key);
        if (!entry) {
          const tableRec = authorTableMap.get(key);
          const localRec = localAuthorMeta[key];
          entry = {
            name: displayAuthor,
            books: [],
            avatar_url: tableRec?.avatar_url || localRec?.avatar_url || b.author_avatar_url || null,
            bio: tableRec?.bio || localRec?.bio || null,
            downloads: 0,
            views: 0,
            ratingSum: 0,
            ratingWeight: 0,
            earliestYear: null,
            latestYear: null,
            latestUploadAt: b.created_at,
            categories: new Set<string>(),
          };
          grouped.set(key, entry);
        } else if (!entry.avatar_url && b.author_avatar_url) {
          entry.avatar_url = b.author_avatar_url;
        }

        entry.books.push(b);
        entry.downloads += b.download_count || 0;
        entry.views += b.view_count || 0;
        if (b.rating_count > 0 && b.rating_avg > 0) {
          entry.ratingSum += b.rating_avg * b.rating_count;
          entry.ratingWeight += b.rating_count;
        }
        if (typeof b.published_year === 'number' && b.published_year > 0) {
          entry.earliestYear =
            entry.earliestYear == null ? b.published_year : Math.min(entry.earliestYear, b.published_year);
          entry.latestYear =
            entry.latestYear == null ? b.published_year : Math.max(entry.latestYear, b.published_year);
        }
        if (b.created_at > entry.latestUploadAt) {
          entry.latestUploadAt = b.created_at;
        }
        if (b.category) entry.categories.add(b.category);
      }

      return Array.from(grouped.entries()).map(([key, g]): AuthorSummary => ({
        name: g.name,
        slug: encodeURIComponent(g.name),
        avatar_url: g.avatar_url || localAuthorMeta[key]?.avatar_url || null,
        bio: g.bio,
        book_count: g.books.length,
        total_downloads: g.downloads,
        total_views: g.views,
        avg_rating: g.ratingWeight > 0 ? Number((g.ratingSum / g.ratingWeight).toFixed(2)) : 0,
        earliest_year: g.earliestYear,
        latest_year: g.latestYear,
        latest_upload_at: g.latestUploadAt,
        preview_covers: g.books.slice(0, 6).map((bk) => ({
          book_id: bk.id,
          title: bk.title,
          cover_url: bk.cover_url,
        })),
        categories: Array.from(g.categories),
      }));
    },
    { persistL2: true }
  );
}

/**
 * Lightweight featured-authors loader for HomeScreen:
 * Uses pre-aggregated indexed RPC when available; otherwise queries bounded top books.
 */
export async function getHomeAuthorsSummary(limit = 10): Promise<AuthorSummary[]> {
  return cachedSWR(
    `authors:home:${limit}`,
    120_000,
    600_000,
    async () => {
      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('search_authors_directory', {
          p_query: null,
          p_sort: 'downloads',
          p_limit: limit,
          p_offset: 0,
        });
        if (!rpcErr && Array.isArray(rpcRows) && rpcRows.length > 0) {
          const localMeta = readLocalAuthorMeta();
          return (rpcRows as any[]).map((r): AuthorSummary => {
            const k = normalizeAuthorKey(r.name);
            const loc = localMeta[k];
            return {
              name: r.name,
              slug: encodeURIComponent(r.name),
              avatar_url: r.avatar_url || loc?.avatar_url || null,
              bio: r.bio ?? loc?.bio ?? null,
              book_count: Number(r.book_count || 0),
              total_downloads: Number(r.total_downloads || 0),
              total_views: Number(r.total_views || 0),
              avg_rating: 0,
              earliest_year: r.earliest_year ?? null,
              latest_year: r.latest_year ?? null,
              latest_upload_at: r.latest_upload_at || '',
              preview_covers: Array.isArray(r.preview_covers) ? r.preview_covers : [],
              categories: Array.isArray(r.categories) ? r.categories : [],
            };
          });
        }
      } catch {
        // Fallback below
      }

      const [booksRes, authorsRes] = await Promise.all([
        supabase
          .from('books')
          .select('id, title, author, author_avatar_url, cover_url, download_count, view_count, rating_avg, rating_count, category, created_at')
          .eq('status', 'approved')
          .eq('is_private', false)
          .order('download_count', { ascending: false })
          .limit(80),
        authorsTableAvailable !== false
          ? supabase.from('authors').select('name, avatar_url, bio').limit(80)
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (booksRes.error) throw booksRes.error;
      const books = hydrateBookList((booksRes.data || []) as unknown as Book[]);

      const authorTableMap = new Map<string, { avatar_url?: string | null; bio?: string | null }>();
      if (!authorsRes.error && Array.isArray(authorsRes.data)) {
        authorsTableAvailable = true;
        for (const row of authorsRes.data as any[]) {
          const k = normalizeAuthorKey(row.name);
          if (k) authorTableMap.set(k, { avatar_url: row.avatar_url, bio: row.bio });
        }
      } else if (isMissingCapabilityError(authorsRes.error)) {
        authorsTableAvailable = false;
      }

      const localAuthorMeta = readLocalAuthorMeta();
      const grouped = new Map<
        string,
        {
          name: string;
          books: Book[];
          avatar_url: string | null;
          bio: string | null;
          downloads: number;
          views: number;
          latestUploadAt: string;
          categories: Set<string>;
        }
      >();

      for (const b of books) {
        const displayAuthor = (b.author || '').trim().replace(/\s+/g, ' ');
        if (!displayAuthor) continue;
        const key = normalizeAuthorKey(displayAuthor);
        let entry = grouped.get(key);
        if (!entry) {
          const tableRec = authorTableMap.get(key);
          const localRec = localAuthorMeta[key];
          entry = {
            name: displayAuthor,
            books: [],
            avatar_url: tableRec?.avatar_url || localRec?.avatar_url || b.author_avatar_url || null,
            bio: tableRec?.bio || localRec?.bio || null,
            downloads: 0,
            views: 0,
            latestUploadAt: b.created_at,
            categories: new Set<string>(),
          };
          grouped.set(key, entry);
        } else if (!entry.avatar_url && b.author_avatar_url) {
          entry.avatar_url = b.author_avatar_url;
        }
        entry.books.push(b);
        entry.downloads += b.download_count || 0;
        entry.views += b.view_count || 0;
        if (b.category) entry.categories.add(b.category);
      }

      return Array.from(grouped.entries())
        .map(([key, g]): AuthorSummary => ({
          name: g.name,
          slug: encodeURIComponent(g.name),
          avatar_url: g.avatar_url || localAuthorMeta[key]?.avatar_url || null,
          bio: g.bio,
          book_count: g.books.length,
          total_downloads: g.downloads,
          total_views: g.views,
          avg_rating: 0,
          earliest_year: null,
          latest_year: null,
          latest_upload_at: g.latestUploadAt,
          preview_covers: g.books.slice(0, 4).map((bk) => ({
            book_id: bk.id,
            title: bk.title,
            cover_url: bk.cover_url,
          })),
          categories: Array.from(g.categories),
        }))
        .sort((a, b) => b.total_downloads - a.total_downloads || b.book_count - a.book_count)
        .slice(0, limit);
    },
    { persistL2: true }
  );
}

/**
 * Fetch approved public books authored by a specific writer using indexed exact-author lookup
 */
export async function getBooksByAuthor(authorName: string): Promise<{
  books: Book[];
  avatar_url: string | null;
  bio: string | null;
}> {
  const cleanName = authorName.trim().replace(/\s+/g, ' ');
  const targetKey = normalizeAuthorKey(cleanName);
  if (!targetKey) return { books: [], avatar_url: null, bio: null };

  return cachedSWR(
    `authors:books:${targetKey}`,
    45_000,
    180_000,
    async () => {
      const safe = sanitizeFilterQuery(cleanName);
      const { data, error } = await supabase
        .from('books')
        .select(BOOK_LIST_COLUMNS)
        .eq('status', 'approved')
        .eq('is_private', false)
        .ilike('author', safe)
        .order('created_at', { ascending: false })
        .limit(120);

      if (error) throw error;
      const hydrated = hydrateBookList((data || []) as unknown as Book[]).filter(
        (b) => normalizeAuthorKey(b.author) === targetKey
      );

      let avatarUrl: string | null = readLocalAuthorMeta()[targetKey]?.avatar_url || null;
      let bio: string | null = readLocalAuthorMeta()[targetKey]?.bio || null;

      if (authorsTableAvailable !== false) {
        try {
          const { data: aRow, error: aErr } = await supabase
            .from('authors')
            .select('avatar_url, bio')
            .eq('normalized_name', targetKey)
            .maybeSingle();
          if (!aErr && aRow) {
            authorsTableAvailable = true;
            if (aRow.avatar_url) avatarUrl = aRow.avatar_url;
            if (aRow.bio) bio = aRow.bio;
          } else if (isMissingCapabilityError(aErr)) {
            authorsTableAvailable = false;
          }
        } catch {}
      }

      if (!avatarUrl) {
        avatarUrl = hydrated.find((b) => b.author_avatar_url)?.author_avatar_url || null;
      }

      if (!avatarUrl && hydrated.length > 0) {
        const uploaderIds = Array.from(new Set(hydrated.map((b) => b.uploader_id).filter(Boolean))).slice(0, 20);
        if (uploaderIds.length > 0) {
          try {
            const { data: pRows } = await supabase
              .from('profiles')
              .select('display_name, username, avatar_url, preferences')
              .in('id', uploaderIds);
            for (const p of (pRows || []) as any[]) {
              const prefs = p.preferences || {};
              const optPhoto = prefs.author_photo_url || (prefs.use_avatar_as_author ? p.avatar_url : null);
              if (
                optPhoto &&
                (normalizeAuthorKey(p.display_name) === targetKey ||
                  normalizeAuthorKey(p.username) === targetKey)
              ) {
                avatarUrl = optPhoto;
                break;
              }
            }
          } catch {}
        }
      }

      return { books: hydrated, avatar_url: avatarUrl, bio };
    },
    { persistL2: true }
  );
}

/**
 * Fetch all linked / matching editions of a book
 */
export async function getBookEditions(book: Book): Promise<Book[]> {
  if (!book?.id) return [];
  return cachedSWR(
    `editions:${book.id}:${book.work_group_id || ''}:${book.parent_book_id || ''}`,
    45_000,
    180_000,
    async () => {
      const workTitle = normalizeWorkTitleKey(book.title);
      const authorKey = normalizeAuthorKey(book.author);
      const safeTitle = sanitizeFilterQuery(workTitle.split(' ').slice(0, 3).join(' ') || book.title);

      const results = new Map<string, Book>();
      results.set(book.id, hydrateBookRecord(book));

      const orParts: string[] = [];
      if (book.parent_book_id) {
        orParts.push(`id.eq.${book.parent_book_id}`);
      }
      if (safeTitle) {
        orParts.push(`title.ilike.%${safeTitle}%`);
      }

      try {
        let query = supabase
          .from('books')
          .select(BOOK_LIST_COLUMNS)
          .eq('status', 'approved')
          .eq('is_private', false)
          .limit(60);

        if (orParts.length > 0) {
          query = query.or(orParts.join(','));
        } else {
          query = query.eq('author', book.author);
        }

        const { data, error } = await query;
        if (!error && Array.isArray(data)) {
          const hydrated = hydrateBookList(data as unknown as Book[]);
          for (const candidate of hydrated) {
            const sameWorkGroup =
              Boolean(book.work_group_id) &&
              Boolean(candidate.work_group_id) &&
              book.work_group_id === candidate.work_group_id;
            const isDirectLink =
              candidate.parent_book_id === book.id ||
              book.parent_book_id === candidate.id ||
              (book.parent_book_id && candidate.parent_book_id === book.parent_book_id);
            const sameTitleAndAuthor =
              normalizeWorkTitleKey(candidate.title) === workTitle &&
              normalizeAuthorKey(candidate.author) === authorKey;

            if (sameWorkGroup || isDirectLink || sameTitleAndAuthor) {
              results.set(candidate.id, candidate);
            }
          }
        }
      } catch {
        // fallback cleanly to local entries if offline
      }

      const list = Array.from(results.values());
      list.sort((a, b) => {
        const edA = a.edition_number ?? 1;
        const edB = b.edition_number ?? 1;
        if (edA !== edB) return edA - edB;
        const yrA = a.published_year ?? 0;
        const yrB = b.published_year ?? 0;
        if (yrA !== yrB) return yrA - yrB;
        return a.created_at.localeCompare(b.created_at);
      });
      return list;
    },
    { persistL2: true }
  );
}
