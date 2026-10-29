/**
 * Supabase 100% Real Live Data Layer
 * Directly interfaces with https://msuetondmaoivismldpy.supabase.co
 * Implements real queries for books, categories, tags, reviews, bookmarks, likes, reports, and RPCs.
 */

import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config';
import { cached, invalidate } from './cache';
import type {
  Book,
  Category,
  Tag,
  BookReview,
  ContinueReadingItem,
  Bookmark,
  Report,
  AdminStats,
  Announcement,
  SiteSettings,
  ReportTargetType,
  ReportReason,
  Profile,
  BookRequest,
  HistoryItem,
} from '../types';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export interface SearchOptions {
  q?: string;
  category?: string;
  categoryId?: number;
  language?: string;
  tag?: string;
  sort?: 'newest' | 'popular' | 'downloads' | 'rating' | 'relevance';
  limit?: number;
  offset?: number;
}

/**
 * RPC: search_books(p_q, p_category, p_language, p_tag, p_sort, p_limit, p_offset, p_category_id)
 */
async function searchBooksUncached(options: SearchOptions = {}): Promise<Book[]> {
  const {
    q = '',
    category = '',
    categoryId,
    language = 'bn',
    tag,
    sort = 'newest',
    limit = 20,
    offset = 0,
  } = options;

  try {
    // Attempt RPC search_books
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

    const { data, error } = await supabase.rpc('search_books', rpcParams);
    if (!error && data) {
      return data as Book[];
    }

    // Direct table query fallback
    let query = supabase
      .from('books')
      .select('*')
      .eq('status', 'approved');

    if (categoryId) {
      query = query.eq('category_id', categoryId);
    } else if (category) {
      query = query.eq('category', category);
    }

    const safe = q.trim().replace(/[%,()\\*]/g, ' ').trim();
    if (safe) {
      query = query.or(`title.ilike.%${safe}%,author.ilike.%${safe}%`);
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
    return (tableData || []) as Book[];
  } catch (err) {
    console.warn('searchBooks query error:', err);
    throw err;
  }
}

export function searchBooks(options: SearchOptions = {}): Promise<Book[]> {
  return cached('search:' + JSON.stringify(options), 60_000, () => searchBooksUncached(options));
}

/**
 * Master contract Section B.1 / B.3 §4:
 * RPC: rpc('search_books', { p_sort: 'newest', p_limit: 6 })
 * Fetches newest approved books without querying the books table directly.
 */
export async function getRecentlyAddedBooks(limit = 6): Promise<Book[]> {
  const res = await supabase.rpc('search_books', {
    p_sort: 'newest',
    p_limit: limit,
  });

  if (res.error) {
    console.error('getRecentlyAddedBooks RPC search_books error:', res.error, res);
    throw res.error;
  }

  return (res.data || []) as Book[];
}

/**
 * RPC: trending_books(p_days, p_limit)
 */
export async function getTrendingBooks(days = 7, limit = 8): Promise<Book[]> {
  try {
    const { data, error } = await supabase.rpc('trending_books', {
      p_days: days,
      p_limit: limit,
    });
    if (!error && data && data.length > 0) {
      return data as Book[];
    }

    // Direct fallback from books table
    const { data: books, error: bErr } = await supabase
      .from('books')
      .select('*')
      .eq('status', 'approved')
      .order('view_count', { ascending: false })
      .limit(limit);

    if (bErr) throw bErr;
    return (books || []) as Book[];
  } catch (err) {
    console.warn('getTrendingBooks error:', err);
    return [];
  }
}

/**
 * Get featured books for home highlights
 */
export async function getFeaturedBooks(): Promise<Book[]> {
  try {
    const { data, error } = await supabase
      .from('books')
      .select('*')
      .eq('status', 'approved')
      .eq('is_featured', true)
      .order('featured_order', { ascending: true })
      .limit(6);

    if (error) throw error;
    if (data && data.length > 0) return data as Book[];

    // If none marked featured yet, return newest approved books
    const { data: newest } = await supabase
      .from('books')
      .select('*')
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(4);

    return (newest || []) as Book[];
  } catch (err) {
    console.warn('getFeaturedBooks error:', err);
    return [];
  }
}

/**
 * View: category_tree or category_counts or table: categories
 */
export function getCategories(): Promise<Category[]> {
  return cached('categories', 10 * 60_000, async () => {
    try {
      // 1. Try category_tree view
      const { data: tree, error: treeErr } = await supabase
        .from('category_tree')
        .select('*')
        .order('sort_order', { ascending: true });

      if (!treeErr && tree && tree.length > 0) {
        return tree as Category[];
      }

      // 2. Try categories table
      const { data: cats, error: catsErr } = await supabase
        .from('categories')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });

      if (!catsErr && cats) {
        return cats as Category[];
      }

      return [];
    } catch (err) {
      console.warn('getCategories error:', err);
      return [];
    }
  });
}

/**
 * Table: tags
 */
export function getTags(): Promise<Tag[]> {
  return cached('tags', 10 * 60_000, async () => {
    try {
      const { data, error } = await supabase
        .from('tags')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      return (data || []) as Tag[];
    } catch (err) {
      console.warn('getTags error:', err);
      return [];
    }
  });
}

/**
 * Single book details
 */
export async function getBookById(id: string): Promise<Book | null> {
  try {
    return await cached(`book:${id}`, 60_000, async () => {
      const { data, error } = await supabase
        .from('books')
        .select('*')
        .eq('id', id)
        .single();

      if (error) throw error;
      return data as Book;
    });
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
    return await cached(`related:${bookId}:${limit}`, 120_000, async () => {
      const { data, error } = await supabase.rpc('related_books', {
        p_book: bookId,
        p_limit: limit,
      });
      if (!error && data) return data as Book[];

      // Fallback: match by category
      const book = await getBookById(bookId);
      if (!book) return [];

      const { data: related, error: rErr } = await supabase
        .from('books')
        .select('*')
        .eq('status', 'approved')
        .neq('id', bookId)
        .eq('category', book.category)
        .limit(limit);

      if (rErr) throw rErr;
      return (related || []) as Book[];
    });
  } catch (err) {
    console.warn('getRelatedBooks error:', err);
    return [];
  }
}

/**
 * View: my_continue_reading (requires user session)
 */
export async function getContinueReading(userId: string): Promise<ContinueReadingItem[]> {
  try {
    // Try view
    const { data, error } = await supabase
      .from('my_continue_reading')
      .select('*')
      .order('updated_at', { ascending: false });

    if (!error && data) {
      return data as ContinueReadingItem[];
    }

    // Direct table join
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
      .order('updated_at', { ascending: false });

    if (pErr) throw pErr;

    return (progress || []).map((row: any) => ({
      book_id: row.book_id,
      last_page: row.last_page,
      updated_at: row.updated_at,
      title: row.book?.title || 'বই',
      author: row.book?.author || '',
      pages: row.book?.pages || null,
      cover_url: row.book?.cover_url || null,
      file_url: row.book?.file_url || '',
      category: row.book?.category || '',
    }));
  } catch (err) {
    console.warn('getContinueReading error:', err);
    return [];
  }
}

/**
 * Save Reading Progress to Supabase
 */
export async function saveReadingProgress(userId: string, bookId: string, lastPage: number): Promise<void> {
  try {
    await supabase.from('reading_progress').upsert(
      {
        user_id: userId,
        book_id: bookId,
        last_page: lastPage,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,book_id' }
    );
  } catch (err) {
    console.warn('saveReadingProgress error:', err);
  }
}

/**
 * Bookmarks: list & toggle
 */
export async function getBookmarks(userId: string): Promise<Bookmark[]> {
  try {
    const { data, error } = await supabase
      .from('bookmarks')
      .select(`
        user_id,
        book_id,
        note,
        created_at,
        book:books(*)
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []).map((b: any) => ({
      ...b,
      book: b.book,
    })) as Bookmark[];
  } catch (err) {
    console.warn('getBookmarks error:', err);
    return [];
  }
}

export async function toggleBookmark(userId: string, bookId: string, note?: string): Promise<boolean> {
  try {
    // Check if exists
    const { data: existing } = await supabase
      .from('bookmarks')
      .select('book_id')
      .eq('user_id', userId)
      .eq('book_id', bookId)
      .maybeSingle();

    if (existing) {
      await supabase
        .from('bookmarks')
        .delete()
        .eq('user_id', userId)
        .eq('book_id', bookId);
      return false;
    } else {
      await supabase.from('bookmarks').insert({
        user_id: userId,
        book_id: bookId,
        note: note || null,
      });
      return true;
    }
  } catch (err) {
    console.warn('toggleBookmark error:', err);
    return false;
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
}

/**
 * Fetch all books uploaded by the current user (all statuses: pending, approved, rejected)
 */
export async function getMyUploads(userId: string): Promise<Book[]> {
  const res = await supabase
    .from('books')
    .select('*')
    .eq('uploader_id', userId)
    .order('created_at', { ascending: false });

  if (res.error) {
    console.error('getMyUploads error:', res.error, res);
    throw res.error;
  }

  return (res.data || []) as Book[];
}

/**
 * Fetch download/view history for user (Master update: ignore read progress, track download & view)
 */
export async function getUserHistory(userId: string): Promise<HistoryItem[]> {
  try {
    const { data, error } = await supabase
      .from('history')
      .select(`
        id,
        user_id,
        book_id,
        action,
        created_at,
        book:books(*)
      `)
      .eq('user_id', userId)
      .in('action', ['download', 'view'])
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return (data || []).map((row: any) => ({
      ...row,
      book: Array.isArray(row.book) ? row.book[0] : row.book,
    })) as HistoryItem[];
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
  } catch (err) {
    console.warn('clearUserHistory error:', err);
  }
}

export async function isBookmarked(userId: string, bookId: string): Promise<boolean> {
  try {
    const { data } = await supabase
      .from('bookmarks')
      .select('book_id')
      .eq('user_id', userId)
      .eq('book_id', bookId)
      .maybeSingle();
    return Boolean(data);
  } catch {
    return false;
  }
}

/**
 * Likes: toggle & status
 */
export async function toggleLike(userId: string, bookId: string): Promise<{ liked: boolean; count: number }> {
  try {
    const { data: existing } = await supabase
      .from('book_likes')
      .select('book_id')
      .eq('user_id', userId)
      .eq('book_id', bookId)
      .maybeSingle();

    let isLikedNow = false;
    if (existing) {
      await supabase
        .from('book_likes')
        .delete()
        .eq('user_id', userId)
        .eq('book_id', bookId);
      isLikedNow = false;
    } else {
      await supabase.from('book_likes').insert({
        user_id: userId,
        book_id: bookId,
      });
      isLikedNow = true;
    }

    // Read updated book like_count
    const { data: updatedBook } = await supabase
      .from('books')
      .select('like_count')
      .eq('id', bookId)
      .single();

    return {
      liked: isLikedNow,
      count: updatedBook?.like_count ?? (isLikedNow ? 1 : 0),
    };
  } catch (err) {
    console.warn('toggleLike error:', err);
    return { liked: false, count: 0 };
  }
}

export async function setLike(userId: string, bookId: string, on: boolean): Promise<void> {
  if (on) {
    const { error } = await supabase.from('book_likes').insert({ user_id: userId, book_id: bookId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await supabase.from('book_likes').delete().eq('user_id', userId).eq('book_id', bookId);
    if (error) throw error;
  }
}

export async function isLiked(userId: string, bookId: string): Promise<boolean> {
  try {
    const { data } = await supabase
      .from('book_likes')
      .select('book_id')
      .eq('user_id', userId)
      .eq('book_id', bookId)
      .maybeSingle();
    return Boolean(data);
  } catch {
    return false;
  }
}

/**
 * Reviews: list & submit (cached 30s + limit 50)
 */
export async function getReviews(bookId: string): Promise<BookReview[]> {
  try {
    return await cached(`reviews:${bookId}`, 30_000, async () => {
      // Try view review_feed first
      const { data: feed, error: fErr } = await supabase
        .from('review_feed')
        .select('*')
        .eq('book_id', bookId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!fErr && feed) {
        return feed.map((r: any) => ({
          id: r.id,
          book_id: r.book_id,
          user_id: r.user_id,
          rating: r.rating,
          body: r.body,
          status: r.status || 'visible',
          created_at: r.created_at,
          author_name: r.reviewer_name || r.display_name || 'পাঠক',
          author_avatar: r.reviewer_avatar || null,
        }));
      }

      // Direct book_reviews query with profiles join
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
        .limit(50);

      if (rErr) throw rErr;

      return (reviews || []).map((r: any) => ({
        id: r.id,
        book_id: r.book_id,
        user_id: r.user_id,
        rating: r.rating,
        body: r.body,
        status: r.status,
        created_at: r.created_at,
        author_name: r.profiles?.display_name || 'পাঠক',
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
 * Moderation: Pending books (capped at 100)
 */
export async function getPendingBooks(): Promise<Book[]> {
  try {
    const { data, error } = await supabase
      .from('books')
      .select('*')
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw error;
    return (data || []) as Book[];
  } catch (err) {
    console.warn('getPendingBooks error:', err);
    return [];
  }
}

/**
 * Reports (capped at 200)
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
}

export async function getReports(): Promise<Report[]> {
  try {
    const { data, error } = await supabase
      .from('reports')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) throw error;
    return (data || []) as Report[];
  } catch (err) {
    console.warn('getReports error:', err);
    return [];
  }
}

/**
 * RPC: admin_stats
 */
export async function getAdminStats(): Promise<AdminStats> {
  try {
    const { data, error } = await supabase.rpc('admin_stats');
    if (!error && data) {
      return data as AdminStats;
    }

    // Direct counts fallback
    const [booksRes, approvedRes, pendingRes, reportsRes, usersRes] = await Promise.all([
      supabase.from('books').select('*', { count: 'exact', head: true }),
      supabase.from('books').select('*', { count: 'exact', head: true }).eq('status', 'approved'),
      supabase.from('books').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('reports').select('*', { count: 'exact', head: true }),
      supabase.from('profiles').select('*', { count: 'exact', head: true }),
    ]);

    return {
      total_books: booksRes.count || 0,
      approved_books: approvedRes.count || 0,
      pending_books: pendingRes.count || 0,
      total_users: usersRes.count || 0,
      total_views: 0,
      total_downloads: 0,
      total_reports: reportsRes.count || 0,
    };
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
 * Announcements & Settings
 */
export function getActiveAnnouncement(): Promise<Announcement | null> {
  return cached('announcement', 5 * 60_000, async () => {
    try {
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('announcements')
        .select('*')
        .lte('starts_at', now)
        .or(`ends_at.is.null,ends_at.gte.${now}`)
        .limit(1)
        .maybeSingle();

      if (error || !data) return null;
      return data as Announcement;
    } catch {
      return null;
    }
  });
}

export function getSiteSettings(): Promise<SiteSettings> {
  return cached('site_settings', 5 * 60_000, async () => {
    const defaultSettings: SiteSettings = {
      site_name: 'e-bookBd',
      maintenance_mode: false,
      registration_open: true,
      uploads_enabled: true,
      reviews_enabled: true,
      max_upload_mb: 600,
      daily_jobs_per_user: 10,
    };

    try {
      const { data, error } = await supabase.from('site_settings').select('*');
      if (error || !data) return defaultSettings;

      const mapped: any = { ...defaultSettings };
      for (const item of data) {
        if (item.key in mapped) {
          mapped[item.key] = item.value;
        }
      }
      return mapped as SiteSettings;
    } catch {
      return defaultSettings;
    }
  });
}

/**
 * Fetch profile for authenticated user
 */
export async function getProfile(userId: string): Promise<Profile | null> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) return null;
    return data as Profile;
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

export async function getTopRequests(options: GetTopRequestsOptions = {}): Promise<BookRequest[]> {
  const {
    status = 'open',
    sort = 'votes',
    categoryId,
    limit = 20,
    offset = 0,
  } = options;

  try {
    // 1. Attempt top_requests RPC
    const rpcParams: Record<string, any> = {
      p_status: status,
      p_sort: sort,
      p_limit: limit,
      p_offset: offset,
    };
    if (categoryId !== undefined) {
      rpcParams.p_category_id = categoryId;
    }

    const { data: rpcData, error: rpcErr } = await supabase.rpc('top_requests', rpcParams);
    if (!rpcErr && rpcData && Array.isArray(rpcData)) {
      return rpcData as BookRequest[];
    }

    // 2. Fallback direct table query
    let query = supabase
      .from('book_requests')
      .select(`
        id,
        requester_id,
        title,
        author,
        category_id,
        note,
        status,
        fulfilled_book_id,
        reject_reason,
        vote_count,
        created_at,
        categories(name)
      `);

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
    const { data: rows, error: qErr } = await query;
    if (qErr) throw qErr;

    // Check current user votes if logged in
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

    return (rows || []).map((r: any) => ({
      id: r.id,
      user_id: r.requester_id,
      title: r.title,
      author: r.author,
      category_id: r.category_id,
      category_name: r.categories?.name || null,
      note: r.note,
      status: r.status,
      fulfilled_book_id: r.fulfilled_book_id,
      reject_reason: r.reject_reason,
      vote_count: r.vote_count || 0,
      i_voted: myVotedSet.has(r.id),
      created_at: r.created_at,
    }));
  } catch (err) {
    console.warn('getTopRequests error:', err);
    return [];
  }
}

export async function voteRequest(requestId: string, userId: string): Promise<void> {
  const { error } = await supabase.from('request_votes').insert({
    request_id: requestId,
    user_id: userId,
  });
  if (error) throw error;
}

export async function unvoteRequest(requestId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('request_votes')
    .delete()
    .eq('request_id', requestId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function createBookRequest(payload: {
  title: string;
  author: string;
  categoryId?: number | null;
  note?: string | null;
}): Promise<BookRequest> {
  const { data, error } = await supabase
    .from('book_requests')
    .insert({
      title: payload.title.trim(),
      author: payload.author.trim(),
      category_id: payload.categoryId || null,
      note: payload.note?.trim() || null,
    })
    .select()
    .single();

  if (error) throw error;
  return data as BookRequest;
}

export async function fulfillBookRequest(requestId: string, bookId: string): Promise<void> {
  try {
    const { error: rpcErr } = await supabase.rpc('fulfill_request', {
      p_request: requestId,
      p_book: bookId,
    });
    if (!rpcErr) return;
  } catch {}

  const { error } = await supabase
    .from('book_requests')
    .update({
      status: 'fulfilled',
      fulfilled_book_id: bookId,
    })
    .eq('id', requestId);

  if (error) throw error;
}

export async function rejectBookRequest(requestId: string, reason: string): Promise<void> {
  try {
    const { error: rpcErr } = await supabase.rpc('reject_request', {
      p_request: requestId,
      p_reason: reason,
    });
    if (!rpcErr) return;
  } catch {}

  const { error } = await supabase
    .from('book_requests')
    .update({
      status: 'rejected',
      reject_reason: reason,
    })
    .eq('id', requestId);

  if (error) throw error;
}

/**
 * ============================================================================
 * Admin Management API
 * Categories, Users, Settings
 * ============================================================================
 */

export async function adminGetAllCategories(): Promise<Category[]> {
  try {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) throw error;
    return (data || []) as Category[];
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
}

export async function adminGetAllUsers(): Promise<Profile[]> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []) as Profile[];
  } catch (err) {
    console.warn('adminGetAllUsers error:', err);
    return [];
  }
}

export async function adminBanUser(targetUserId: string, reason: string): Promise<void> {
  try {
    const { error: rpcErr } = await supabase.rpc('ban_user', {
      target: targetUserId,
      reason,
    });
    if (!rpcErr) return;
  } catch {}

  const { error } = await supabase
    .from('profiles')
    .update({
      banned: true,
      banned_reason: reason,
      banned_at: new Date().toISOString(),
    })
    .eq('id', targetUserId);

  if (error) throw error;
}

export async function adminUnbanUser(targetUserId: string): Promise<void> {
  try {
    const { error: rpcErr } = await supabase.rpc('unban_user', {
      target: targetUserId,
    });
    if (!rpcErr) return;
  } catch {}

  const { error } = await supabase
    .from('profiles')
    .update({
      banned: false,
      banned_reason: null,
      banned_at: null,
    })
    .eq('id', targetUserId);

  if (error) throw error;
}

export async function adminSetUserRole(targetUserId: string, newRole: string): Promise<void> {
  try {
    const { error: rpcErr } = await supabase.rpc('set_user_role', {
      target: targetUserId,
      new_role: newRole,
    });
    if (!rpcErr) return;
  } catch {}

  const { error } = await supabase
    .from('profiles')
    .update({ role: newRole })
    .eq('id', targetUserId);

  if (error) throw error;
}

export async function adminUpdateSiteSetting(key: string, value: any): Promise<void> {
  const { error } = await supabase
    .from('site_settings')
    .upsert({ key, value });

  if (error) throw error;
}

/**
 * Fetch all books uploaded by a specific user (approved, pending, rejected)
 * RLS allows users to see their own submissions regardless of status
 */
export async function getUserUploadedBooks(userId: string): Promise<Book[]> {
  const { data, error } = await supabase
    .from('books')
    .select('*')
    .eq('uploader_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('Error fetching user uploaded books:', error);
    throw error;
  }
  return (data || []) as Book[];
}

/**
 * Fetch public profile information for any uploader
 */
export async function getPublicProfile(userId: string): Promise<{
  id: string;
  display_name: string | null;
  username?: string | null;
  avatar_url: string | null;
  bio?: string | null;
  created_at: string;
} | null> {
  try {
    return await cached(`profile:${userId}`, 300_000, async () => {
      // First attempt public_profiles view
      const { data, error } = await supabase
        .from('public_profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!error && data) {
        return data;
      }

      // Fallback to profiles table
      const { data: pData, error: pError } = await supabase
        .from('profiles')
        .select('id, display_name, username, avatar_url, banner_url, preferences, bio, created_at')
        .eq('id', userId)
        .maybeSingle();

      if (!pError && pData) {
        return pData;
      }

      return null;
    });
  } catch (err) {
    console.warn('getPublicProfile error:', err);
    return null;
  }
}

/**
 * Fetch approved books contributed by a specific uploader for public profile view
 */
export async function getPublicUploaderBooks(userId: string): Promise<Book[]> {
  const { data, error } = await supabase
    .from('books')
    .select('*')
    .eq('uploader_id', userId)
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('Error fetching public uploader books:', error);
    return [];
  }
  return (data || []) as Book[];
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


