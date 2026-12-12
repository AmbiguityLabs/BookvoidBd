/**
 * OpenShelf - Main Application Entry
 * Global Open Digital PDF E-Book Library
 */

import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider, useI18n } from './context/I18nContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { AppConfigProvider } from './context/AppConfigContext';
import { Header } from './components/layout/Header';
import { BottomNav } from './components/layout/BottomNav';
import { OfflineBanner, BookOpeningLoader } from './components/ui/States';
import { PullToRefresh } from './components/ui/PullToRefresh';
import { useScrollNavVisibility } from './hooks/useScrollNavVisibility';
import { READER_THEMES, readSavedReaderTheme } from './components/reader/types';
import { HomeScreen } from './components/screens/HomeScreen';
import { getActiveAnnouncement, getBookById } from './api/supabase';
import {
  clearAllClientCaches,
  emitBooksChanged,
  emitCategoriesChanged,
  emitCollectionsChanged,
  emitRequestsChanged,
  emitSiteSettingsChanged,
  peekCached,
} from './api/cache';
import type { Book, Announcement, ReaderPlaylistContext } from './types';

const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(async () => {
    try {
      const m = await f();
      return { default: m[k] };
    } catch {
      await new Promise((r) => setTimeout(r, 350));
      const m = await f();
      return { default: m[k] };
    }
  });

class ReaderErrorBoundary extends React.Component<
  { onRetry: () => void; onClose: () => void; lang: 'bn' | 'en'; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="text-base font-display font-bold">
            {this.props.lang === 'bn'
              ? 'পিডিএফ রিডার লোড করতে সমস্যা হয়েছে।'
              : 'Could not load PDF reader.'}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onRetry();
              }}
              className="px-4 py-2 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer"
            >
              {this.props.lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
            <button
              type="button"
              onClick={this.props.onClose}
              className="px-4 py-2 rounded-lg border border-[var(--line)] text-xs font-medium cursor-pointer"
            >
              {this.props.lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AuthModal           = lz(() => import('./components/auth/AuthModal'), 'AuthModal');
const BookReadOpeningStage = lz(() => import('./components/ui/BookReadOpeningStage'), 'BookReadOpeningStage');
const BrowseScreen        = lz(() => import('./components/screens/BrowseScreen'), 'BrowseScreen');
const AuthorsScreen       = lz(() => import('./components/screens/AuthorsScreen'), 'AuthorsScreen');
const CollectionsScreen   = lz(() => import('./components/screens/CollectionsScreen'), 'CollectionsScreen');
const BookDetailScreen    = lz(() => import('./components/screens/BookDetailScreen'), 'BookDetailScreen');
const PdfReaderScreen     = lz(() => import('./components/screens/PdfReaderScreen'), 'PdfReaderScreen');
const UploadScreen        = lz(() => import('./components/screens/UploadScreen'), 'UploadScreen');
const LibraryScreen       = lz(() => import('./components/screens/LibraryScreen'), 'LibraryScreen');
const DemandScreen        = lz(() => import('./components/screens/DemandScreen'), 'DemandScreen');
const ProfileScreen       = lz(() => import('./components/screens/ProfileScreen'), 'ProfileScreen');
const PublicProfileScreen = lz(() => import('./components/screens/PublicProfileScreen'), 'PublicProfileScreen');
const AdminScreen         = lz(() => import('./components/screens/AdminScreen'), 'AdminScreen');

type AppTab = 'home' | 'browse' | 'authors' | 'collections' | 'demand' | 'upload' | 'library' | 'profile' | 'public_profile' | 'admin';

const VALID_TABS: ReadonlySet<string> = new Set([
  'home',
  'browse',
  'authors',
  'collections',
  'demand',
  'upload',
  'library',
  'profile',
  'admin',
]);

function parseInitialRoute(): {
  tab: AppTab;
  browseCategory: string;
  collectionKey: string | null;
  authorName: string | null;
  publicProfileKey: string | null;
  uploadEditionOf: string | null;
  uploadAuthor: string | null;
  uploadTitle: string | null;
  resolvingBookRoute: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      tab: 'home',
      browseCategory: '',
      collectionKey: null,
      authorName: null,
      publicProfileKey: null,
      uploadEditionOf: null,
      uploadAuthor: null,
      uploadTitle: null,
      resolvingBookRoute: false,
    };
  }
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
  const pathnameFallback = window.location.pathname.replace(/^\/+|\/+$/g, '').trim();
  const searchFallback = window.location.search.replace(/^\?/, '').trim();
  const effectiveRoute =
    rawHash ||
    (pathnameFallback && pathnameFallback.toLowerCase() !== 'index.html'
      ? `${pathnameFallback}${searchFallback ? `?${searchFallback}` : ''}`
      : '');
  const [path, queryStr] = effectiveRoute.split('?');
  const cleanPath = (path || '').toLowerCase();

  if (cleanPath.startsWith('read/') || cleanPath.startsWith('book/')) {
    const id = effectiveRoute.split('/')[1]?.split('?')[0];
    if (id) {
      return {
        tab: 'home',
        browseCategory: '',
        collectionKey: null,
        authorName: null,
        publicProfileKey: null,
        uploadEditionOf: null,
        uploadAuthor: null,
        uploadTitle: null,
        resolvingBookRoute: true,
      };
    }
  }

  if (cleanPath.startsWith('collection/')) {
    const key = decodeURIComponent(effectiveRoute.split('/').slice(1).join('/').split('?')[0] || '');
    if (key) {
      return {
        tab: 'collections',
        browseCategory: '',
        collectionKey: key,
        authorName: null,
        publicProfileKey: null,
        uploadEditionOf: null,
        uploadAuthor: null,
        uploadTitle: null,
        resolvingBookRoute: false,
      };
    }
  }

  if (cleanPath.startsWith('author/')) {
    const author = decodeURIComponent(effectiveRoute.split('/').slice(1).join('/').split('?')[0] || '');
    if (author) {
      return {
        tab: 'authors',
        browseCategory: '',
        collectionKey: null,
        authorName: author,
        publicProfileKey: null,
        uploadEditionOf: null,
        uploadAuthor: null,
        uploadTitle: null,
        resolvingBookRoute: false,
      };
    }
  }

  if (cleanPath.startsWith('u/') || cleanPath.startsWith('user/')) {
    const key = decodeURIComponent(effectiveRoute.split('/').slice(1).join('/').split('?')[0] || '');
    if (key) {
      return {
        tab: 'public_profile',
        browseCategory: '',
        collectionKey: null,
        authorName: null,
        publicProfileKey: key,
        uploadEditionOf: null,
        uploadAuthor: null,
        uploadTitle: null,
        resolvingBookRoute: false,
      };
    }
  }

  if (cleanPath === 'browse') {
    let cat = '';
    if (queryStr) {
      try {
        cat = new URLSearchParams(queryStr).get('cat') || '';
      } catch {}
    }
    return {
      tab: 'browse',
      browseCategory: cat,
      collectionKey: null,
      authorName: null,
      publicProfileKey: null,
      uploadEditionOf: null,
      uploadAuthor: null,
      uploadTitle: null,
      resolvingBookRoute: false,
    };
  }

  if (cleanPath === 'upload') {
    let editionOf: string | null = null;
    let prefillAuthor: string | null = null;
    let prefillTitle: string | null = null;
    if (queryStr) {
      try {
        const sp = new URLSearchParams(queryStr);
        editionOf = sp.get('editionOf');
        prefillAuthor = sp.get('author');
        prefillTitle = sp.get('title');
      } catch {}
    }
    return {
      tab: 'upload',
      browseCategory: '',
      collectionKey: null,
      authorName: null,
      publicProfileKey: null,
      uploadEditionOf: editionOf,
      uploadAuthor: prefillAuthor,
      uploadTitle: prefillTitle,
      resolvingBookRoute: false,
    };
  }

  const tab = (cleanPath === '' ? 'home' : VALID_TABS.has(cleanPath) ? cleanPath : 'home') as AppTab;
  return {
    tab,
    browseCategory: '',
    collectionKey: null,
    authorName: null,
    publicProfileKey: null,
    uploadEditionOf: null,
    uploadAuthor: null,
    uploadTitle: null,
    resolvingBookRoute: false,
  };
}

function MainApp() {
  const { user, isAdminOrMod, openAuthModal, isAuthModalOpen, isLoading: authLoading } = useAuth();
  const { t, lang } = useI18n();
  const { autoHideNav } = useTheme();

  const initialRoute = useRef(parseInitialRoute()).current;

  const [currentTab, setCurrentTab] = useState<AppTab>(initialRoute.tab);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [readerPlaylist, setReaderPlaylist] = useState<ReaderPlaylistContext | null>(null);
  const [resolvingRoute, setResolvingRoute] = useState<boolean>(initialRoute.resolvingBookRoute);
  const [browseCategory, setBrowseCategory] = useState<string>(initialRoute.browseCategory);
  const [activeCollectionKey, setActiveCollectionKey] = useState<string | null>(initialRoute.collectionKey);
  const [activeAuthorName, setActiveAuthorName] = useState<string | null>(initialRoute.authorName);
  const [activePublicProfileKey, setActivePublicProfileKey] = useState<string | null>(initialRoute.publicProfileKey);
  const [uploadEditionOf, setUploadEditionOf] = useState<string | null>(initialRoute.uploadEditionOf);
  const [uploadAuthor, setUploadAuthor] = useState<string | null>(initialRoute.uploadAuthor);
  const [uploadTitle, setUploadTitle] = useState<string | null>(initialRoute.uploadTitle);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [refreshEpoch, setRefreshEpoch] = useState<number>(0);
  const navHidden = useScrollNavVisibility({
    disabled: !autoHideNav || Boolean(readingBook) || isAuthModalOpen,
    resetKey: `${currentTab}:${selectedBook?.id || ''}:${refreshEpoch}`,
  });
  const [announcement, setAnnouncement] = useState<Announcement | null>(
    () => peekCached<Announcement | null>('announcement') ?? null
  );

  const selectedBookRef = useRef<Book | null>(null);
  selectedBookRef.current = selectedBook;
  const readingBookRef = useRef<Book | null>(null);
  readingBookRef.current = readingBook;
  const readerPlaylistRef = useRef<ReaderPlaylistContext | null>(null);
  readerPlaylistRef.current = readerPlaylist;
  const authRef = useRef({ user, isAdminOrMod, authLoading });
  authRef.current = { user, isAdminOrMod, authLoading };
  const titlesRef = useRef(t.titles);
  titlesRef.current = t.titles;
  const syncSeqRef = useRef(0);
  const initialHashNorm = typeof window !== 'undefined' && window.location.hash ? window.location.hash : '#/';
  const initialPathLower = initialHashNorm.replace(/^#\/?/, '').trim().split('?')[0].toLowerCase();
  const lastSafeHashRef = useRef<string>(
    initialPathLower.startsWith('book/') || initialPathLower.startsWith('read/') ? '#/' : initialHashNorm
  );
  const lastBeforePublicProfileHashRef = useRef<string>(
    initialPathLower.startsWith('u/') || initialPathLower.startsWith('user/') || initialPathLower.startsWith('read/')
      ? '#/'
      : initialHashNorm
  );
  const pendingBookRouteRef = useRef<{ type: 'book' | 'read'; id: string } | null>(null);

  const metaNodesRef = useRef<{
    canonical?: HTMLLinkElement | null;
    ogUrl?: Element | null;
    ogTitle?: Element | null;
    ogDesc?: Element | null;
    desc?: Element | null;
  } | null>(null);

  // Keep browser tab title, canonical URL, and OpenGraph meta strictly synced with active route
  useEffect(() => {
    let nextTitle =
      currentTab === 'public_profile' ? t.titles.home : (t.titles[currentTab] || t.titles.home);
    let nextDescription =
      lang === 'bn'
        ? 'OpenShelf: বিশ্বজুড়ে উন্মুক্ত পিডিএফ ও বিশ্বসাহিত্যের ডিজিটাল ই-বুক লাইব্রেরি। বই খুঁজুন, অনলাইনে পড়ুন, ডাউনলোড ও সংরক্ষণ করুন।'
        : 'OpenShelf: Free worldwide digital PDF e-book library. Discover books, read online, explore booklists, and download.';
    let canonicalPath = '/';

    if (readingBook) {
      nextTitle = `${t.titles.readPrefix}: ${readingBook.title} | ${t.app.name}`;
      if (readingBook.description) nextDescription = readingBook.description.slice(0, 200);
      canonicalPath = `/book/${encodeURIComponent(readingBook.id)}`;
    } else if (selectedBook) {
      nextTitle = `${selectedBook.title}${selectedBook.author ? ` — ${selectedBook.author}` : ''} | ${t.app.name}`;
      if (selectedBook.description) nextDescription = selectedBook.description.slice(0, 200);
      canonicalPath = `/book/${encodeURIComponent(selectedBook.id)}`;
    } else if (currentTab === 'authors' && activeAuthorName) {
      nextTitle = `${activeAuthorName} | ${t.titles.authors}`;
      canonicalPath = `/author/${encodeURIComponent(activeAuthorName)}`;
    } else if (currentTab === 'collections' && activeCollectionKey) {
      nextTitle = `${activeCollectionKey} | ${t.titles.collections}`;
      canonicalPath = `/collection/${encodeURIComponent(activeCollectionKey)}`;
    } else if (currentTab === 'public_profile') {
      nextTitle = `${activePublicProfileKey ? `@${activePublicProfileKey.replace(/^@/, '')} | ` : ''}${t.app.name}`;
      canonicalPath = activePublicProfileKey ? `/u/${encodeURIComponent(activePublicProfileKey)}` : '/';
    } else if (currentTab !== 'home') {
      canonicalPath = `/${currentTab}`;
    }

    document.title = nextTitle;
    const canonicalHref = `${window.location.origin}${canonicalPath}`;
    if (!metaNodesRef.current) {
      let canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!canonicalEl) {
        canonicalEl = document.createElement('link');
        canonicalEl.rel = 'canonical';
        document.head.appendChild(canonicalEl);
      }
      metaNodesRef.current = {
        canonical: canonicalEl,
        ogUrl: document.querySelector('meta[property="og:url"]'),
        ogTitle: document.querySelector('meta[property="og:title"]'),
        ogDesc: document.querySelector('meta[property="og:description"]'),
        desc: document.querySelector('meta[name="description"]'),
      };
    }
    const m = metaNodesRef.current;
    if (m.canonical) m.canonical.href = canonicalHref;
    m.ogUrl?.setAttribute('content', canonicalHref);
    m.ogTitle?.setAttribute('content', nextTitle);
    m.ogDesc?.setAttribute('content', nextDescription);
    m.desc?.setAttribute('content', nextDescription);
  }, [readingBook, selectedBook, currentTab, activeAuthorName, activeCollectionKey, activePublicProfileKey, t, lang]);

  // Idle warm-up of primary light screens (keep pdfjs-dist deferred until user opens or hovers a book)
  useEffect(() => {
    const warm = () => {
      import('./components/screens/BrowseScreen').catch(() => {});
      import('./components/screens/BookDetailScreen').catch(() => {});
    };
    const id = 'requestIdleCallback' in window
      ? (window as any).requestIdleCallback(warm, { timeout: 3500 })
      : setTimeout(warm, 1800);
    return () => ('cancelIdleCallback' in window ? (window as any).cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  // Fetch active announcement once
  useEffect(() => {
    let active = true;
    getActiveAnnouncement()
      .then((a) => {
        if (active) setAnnouncement(a);
      })
      .catch(console.warn);
    return () => {
      active = false;
    };
  }, []);

  // Admin route guard effect
  useEffect(() => {
    if (currentTab !== 'admin' || authLoading) return;
    if (!user) openAuthModal('signin');
    if (!user || !isAdminOrMod) {
      setCurrentTab('home');
      window.location.hash = '#/';
    }
  }, [currentTab, authLoading, user?.id, isAdminOrMod, openAuthModal]);

  // Monitor hash and network status cleanly (single listener, serialized async resolution)
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const syncHash = async () => {
      const seq = ++syncSeqRef.current;
      const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
      const pathnameFallback = window.location.pathname.replace(/^\/+|\/+$/g, '').trim();
      const searchFallback = window.location.search.replace(/^\?/, '').trim();
      const effectiveRoute =
        rawHash ||
        (pathnameFallback && pathnameFallback.toLowerCase() !== 'index.html'
          ? `${pathnameFallback}${searchFallback ? `?${searchFallback}` : ''}`
          : '');
      const [path, queryStr] = effectiveRoute.split('?');
      const cleanPath = (path || '').toLowerCase();
      const normalizedFullHash = window.location.hash || '#/';

      if (!cleanPath.startsWith('book/') && !cleanPath.startsWith('read/')) {
        lastSafeHashRef.current = normalizedFullHash;
      }
      if (!cleanPath.startsWith('u/') && !cleanPath.startsWith('user/') && !cleanPath.startsWith('read/')) {
        lastBeforePublicProfileHashRef.current = normalizedFullHash;
      }

      // Check if it's an in-app PDF reader route: read/:id
      if (cleanPath.startsWith('read/')) {
        const bookId = effectiveRoute.split('/')[1]?.split('?')[0];
        if (bookId) {
          const cachedBook =
            (readingBookRef.current && String(readingBookRef.current.id) === String(bookId)
              ? readingBookRef.current
              : null) ||
            (selectedBookRef.current && String(selectedBookRef.current.id) === String(bookId)
              ? selectedBookRef.current
              : null);

          if (cachedBook) {
            pendingBookRouteRef.current = null;
            readingBookRef.current = cachedBook;
            setReadingBook(cachedBook);
            setResolvingRoute(false);
            return;
          }

          setResolvingRoute(true);
          try {
            const fetched = await getBookById(bookId);
            if (seq !== syncSeqRef.current) return;
            if (fetched) {
              pendingBookRouteRef.current = null;
              readingBookRef.current = fetched;
              setReadingBook(fetched);
              setResolvingRoute(false);
              return;
            }
            if (authRef.current.authLoading) {
              pendingBookRouteRef.current = { type: 'read', id: bookId };
              return;
            }
          } catch (e) {
            console.warn('Failed to load book for reader route:', e);
          } finally {
            if (seq === syncSeqRef.current && !pendingBookRouteRef.current) {
              setResolvingRoute(false);
            }
          }
          // Book could not be resolved after auth settled -> normalize to home cleanly
          if (seq === syncSeqRef.current) {
            pendingBookRouteRef.current = null;
            readingBookRef.current = null;
            setReadingBook(null);
            setCurrentTab('home');
            window.history.replaceState(null, '', '#/');
            document.title = titlesRef.current.home;
          }
          return;
        }
      }

      // Check if it's a book detail route: book/:id
      if (cleanPath.startsWith('book/')) {
        readingBookRef.current = null;
        setReadingBook(null);
        readerPlaylistRef.current = null;
        setReaderPlaylist(null);
        const bookId = effectiveRoute.split('/')[1]?.split('?')[0];
        if (bookId) {
          if (selectedBookRef.current && String(selectedBookRef.current.id) === String(bookId)) {
            pendingBookRouteRef.current = null;
            setSelectedBook(selectedBookRef.current);
            setResolvingRoute(false);
            document.title = `${selectedBookRef.current.title}${selectedBookRef.current.author ? ` — ${selectedBookRef.current.author}` : ''} | OpenShelf`;
            return;
          }

          setResolvingRoute(true);
          try {
            const fetched = await getBookById(bookId);
            if (seq !== syncSeqRef.current) return;
            if (fetched) {
              pendingBookRouteRef.current = null;
              selectedBookRef.current = fetched;
              setSelectedBook(fetched);
              setResolvingRoute(false);
              document.title = `${fetched.title}${fetched.author ? ` — ${fetched.author}` : ''} | OpenShelf`;
              return;
            }
            if (authRef.current.authLoading) {
              pendingBookRouteRef.current = { type: 'book', id: bookId };
              return;
            }
          } catch (e) {
            console.warn('Failed to load book from route:', e);
          } finally {
            if (seq === syncSeqRef.current && !pendingBookRouteRef.current) {
              setResolvingRoute(false);
            }
          }
          // Book not found/accessible after auth settled -> return cleanly to lastSafeHash or home
          if (seq === syncSeqRef.current) {
            pendingBookRouteRef.current = null;
            selectedBookRef.current = null;
            setSelectedBook(null);
            setCurrentTab('home');
            window.history.replaceState(null, '', '#/');
            document.title = titlesRef.current.home;
          }
          return;
        }
      }

      pendingBookRouteRef.current = null;
      if (seq !== syncSeqRef.current) return;
      setResolvingRoute(false);

      // Check if it's a collection detail route: collection/:idOrSlug
      if (cleanPath.startsWith('collection/')) {
        const key = decodeURIComponent(effectiveRoute.split('/').slice(1).join('/').split('?')[0] || '');
        if (key) {
          selectedBookRef.current = null;
          setSelectedBook(null);
          readingBookRef.current = null;
          setReadingBook(null);
          readerPlaylistRef.current = null;
          setReaderPlaylist(null);
          setActiveAuthorName(null);
          setActivePublicProfileKey(null);
          setActiveCollectionKey(key);
          setCurrentTab('collections');
          document.title = titlesRef.current.collections;
          return;
        }
      }

      // Check if it's an author detail route: author/:name
      if (cleanPath.startsWith('author/')) {
        const author = decodeURIComponent(effectiveRoute.split('/').slice(1).join('/').split('?')[0] || '');
        if (author) {
          selectedBookRef.current = null;
          setSelectedBook(null);
          readingBookRef.current = null;
          setReadingBook(null);
          readerPlaylistRef.current = null;
          setReaderPlaylist(null);
          setActiveCollectionKey(null);
          setActivePublicProfileKey(null);
          setActiveAuthorName(author);
          setCurrentTab('authors');
          document.title = `${author} | ${titlesRef.current.authors}`;
          return;
        }
      }

      // Check if it's a public creator profile route: u/:idOrUsername or user/:idOrUsername
      if (cleanPath.startsWith('u/') || cleanPath.startsWith('user/')) {
        const key = decodeURIComponent(effectiveRoute.split('/').slice(1).join('/').split('?')[0] || '');
        if (key) {
          selectedBookRef.current = null;
          setSelectedBook(null);
          readingBookRef.current = null;
          setReadingBook(null);
          readerPlaylistRef.current = null;
          setReaderPlaylist(null);
          setActiveCollectionKey(null);
          setActiveAuthorName(null);
          setActivePublicProfileKey(key);
          setCurrentTab('public_profile');
          return;
        }
      }

      // Check for standard tabs
      if (VALID_TABS.has(cleanPath) || cleanPath === '') {
        const targetTab = (cleanPath === '' ? 'home' : cleanPath) as AppTab;

        // Security check for admin route
        if (targetTab === 'admin') {
          const { user: curUser, isAdminOrMod: curAdmin, authLoading: curLoading } = authRef.current;
          if (!curLoading && !curUser) {
            openAuthModal('signin');
            setCurrentTab('home');
            window.history.replaceState(null, '', '#/');
            return;
          }
          if (!curLoading && curUser && !curAdmin) {
            setCurrentTab('home');
            window.history.replaceState(null, '', '#/');
            return;
          }
        }

        if (targetTab !== 'browse') {
          setBrowseCategory('');
        } else if (queryStr) {
          try {
            const cat = new URLSearchParams(queryStr).get('cat') || '';
            setBrowseCategory(cat);
          } catch {}
        } else {
          setBrowseCategory('');
        }
        if (targetTab === 'upload') {
          if (queryStr) {
            try {
              const sp = new URLSearchParams(queryStr);
              setUploadEditionOf(sp.get('editionOf'));
              setUploadAuthor(sp.get('author'));
              setUploadTitle(sp.get('title'));
            } catch {}
          } else {
            setUploadEditionOf(null);
            setUploadAuthor(null);
            setUploadTitle(null);
          }
        } else {
          setUploadEditionOf(null);
          setUploadAuthor(null);
          setUploadTitle(null);
        }
        setActiveAuthorName(null);
        setActiveCollectionKey(null);
        setActivePublicProfileKey(null);
        setCurrentTab(targetTab);
        selectedBookRef.current = null;
        setSelectedBook(null);
        readingBookRef.current = null;
        setReadingBook(null);
        readerPlaylistRef.current = null;
        setReaderPlaylist(null);
        document.title =
          targetTab === 'public_profile'
            ? titlesRef.current.home
            : titlesRef.current[targetTab] || titlesRef.current.home;
        return;
      }

      // Fallback for unknown hash routes: normalize cleanly to Home
      setBrowseCategory('');
      setActiveAuthorName(null);
      setActiveCollectionKey(null);
      setActivePublicProfileKey(null);
      setUploadEditionOf(null);
      setUploadAuthor(null);
      setUploadTitle(null);
      selectedBookRef.current = null;
      setSelectedBook(null);
      readingBookRef.current = null;
      setReadingBook(null);
      readerPlaylistRef.current = null;
      setReaderPlaylist(null);
      setCurrentTab('home');
      lastSafeHashRef.current = '#/';
      lastBeforePublicProfileHashRef.current = '#/';
      window.history.replaceState(null, '', '#/');
      document.title = titlesRef.current.home;
    };

    window.addEventListener('hashchange', syncHash);
    if (initialRoute.resolvingBookRoute) {
      void syncHash();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('hashchange', syncHash);
    };
  }, [openAuthModal, initialRoute.resolvingBookRoute]);

  // Retry initial book/reader deep link once auth settles (handles private or pending books)
  useEffect(() => {
    if (authLoading || !pendingBookRouteRef.current) return;
    const pending = pendingBookRouteRef.current;
    pendingBookRouteRef.current = null;
    const seq = ++syncSeqRef.current;
    setResolvingRoute(true);
    getBookById(pending.id)
      .then((fetched) => {
        if (seq !== syncSeqRef.current) return;
        if (fetched) {
          if (pending.type === 'read') {
            readingBookRef.current = fetched;
            setReadingBook(fetched);
          } else {
            selectedBookRef.current = fetched;
            setSelectedBook(fetched);
          }
          setResolvingRoute(false);
          return;
        }
        selectedBookRef.current = null;
        setSelectedBook(null);
        readingBookRef.current = null;
        setReadingBook(null);
        setResolvingRoute(false);
        setCurrentTab('home');
        window.history.replaceState(null, '', '#/');
        document.title = titlesRef.current.home;
      })
      .catch(() => {
        if (seq !== syncSeqRef.current) return;
        setResolvingRoute(false);
        setCurrentTab('home');
        window.history.replaceState(null, '', '#/');
      });
  }, [authLoading, user?.id]);

  // Handlers
  const handleSelectBook = useCallback((book: Book) => {
    setBrowseCategory('');
    readingBookRef.current = null;
    setReadingBook(null);
    setResolvingRoute(false);
    selectedBookRef.current = book;
    setSelectedBook(book);
    document.title = `${book.title}${book.author ? ` — ${book.author}` : ''} | OpenShelf`;
    const targetHash = `#/book/${book.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleOpenReader = useCallback((book: Book, playlist?: ReaderPlaylistContext) => {
    setResolvingRoute(false);
    readingBookRef.current = book;
    setReadingBook(book);
    if (playlist) {
      readerPlaylistRef.current = playlist;
      setReaderPlaylist(playlist);
    } else {
      readerPlaylistRef.current = null;
      setReaderPlaylist(null);
    }
    const targetHash = `#/read/${book.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const handleSwitchPlaylistBook = useCallback((nextIndex: number) => {
    const curPlaylist = readerPlaylistRef.current;
    if (!curPlaylist || !curPlaylist.items[nextIndex]?.book) return;
    const nextBook = curPlaylist.items[nextIndex].book;
    const updatedPlaylist: ReaderPlaylistContext = {
      ...curPlaylist,
      currentIndex: nextIndex,
    };
    readerPlaylistRef.current = updatedPlaylist;
    setReaderPlaylist(updatedPlaylist);
    readingBookRef.current = nextBook;
    setReadingBook(nextBook);
    const targetHash = `#/read/${nextBook.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const handleCloseReader = useCallback(() => {
    const book = readingBookRef.current || selectedBookRef.current;
    const pl = readerPlaylistRef.current;
    readingBookRef.current = null;
    setReadingBook(null);
    readerPlaylistRef.current = null;
    setReaderPlaylist(null);
    if (!selectedBookRef.current && pl?.collection) {
      const colKey = pl.collection.slug || pl.collection.id;
      const target = `#/collection/${encodeURIComponent(colKey)}`;
      window.location.hash = target;
    } else if (book) {
      if (!selectedBookRef.current) {
        selectedBookRef.current = book;
        setSelectedBook(book);
      }
      window.history.replaceState(null, '', `#/book/${book.id}`);
    } else {
      window.location.hash = lastSafeHashRef.current || '#/';
    }
  }, []);

  const currentTabRef = useRef(currentTab);
  currentTabRef.current = currentTab;

  const handleBackFromBook = useCallback(() => {
    readingBookRef.current = null;
    setReadingBook(null);
    readerPlaylistRef.current = null;
    setReaderPlaylist(null);
    selectedBookRef.current = null;
    setSelectedBook(null);
    const safeTarget = lastSafeHashRef.current;
    const isUnsafeTarget =
      !safeTarget ||
      safeTarget.toLowerCase().startsWith('#/book/') ||
      safeTarget.toLowerCase().startsWith('#/read/');
    const curTab = currentTabRef.current;
    const fallbackTabHash = `#/${curTab === 'home' ? '' : curTab}`;
    const targetHash = isUnsafeTarget ? fallbackTabHash : safeTarget;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const handleNavigateToCategory = useCallback((cat: string) => {
    setBrowseCategory(cat);
    selectedBookRef.current = null;
    setSelectedBook(null);
    setCurrentTab('browse');
    window.location.hash = cat ? `#/browse?cat=${encodeURIComponent(cat)}` : '#/browse';
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleTabChange = useCallback((tab: string) => {
    const { user: curUser, isAdminOrMod: curAdmin } = authRef.current;
    if (tab === 'admin' && !curAdmin) {
      if (!curUser) openAuthModal('signin');
      return;
    }

    readingBookRef.current = null;
    setReadingBook(null);
    readerPlaylistRef.current = null;
    setReaderPlaylist(null);
    selectedBookRef.current = null;
    setSelectedBook(null);
    setResolvingRoute(false);
    if (tab === 'browse') {
      setBrowseCategory('');
    }
    if (tab === 'authors') {
      setActiveAuthorName(null);
    }
    if (tab === 'collections') {
      setActiveCollectionKey(null);
    }
    setActivePublicProfileKey(null);
    if (tab === 'upload') {
      setUploadEditionOf(null);
      setUploadAuthor(null);
      setUploadTitle(null);
    }
    if (tab === 'home' && currentTabRef.current === 'home') {
      emitBooksChanged();
    }
    setCurrentTab(tab as AppTab);
    window.location.hash = `#/${tab === 'home' ? '' : tab}`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [openAuthModal]);

  const handleNavigateToBrowse = useCallback(() => handleTabChange('browse'), [handleTabChange]);
  const handleNavigateToAuthors = useCallback(() => handleTabChange('authors'), [handleTabChange]);
  const handleNavigateToLibrary = useCallback(() => handleTabChange('library'), [handleTabChange]);
  const handleSelectAuthorHash = useCallback((authorName: string) => {
    window.location.hash = `#/author/${encodeURIComponent(authorName)}`;
  }, []);
  const handleUploadNewEdition = useCallback((parent: Book) => {
    window.location.hash = `#/upload?editionOf=${encodeURIComponent(parent.id)}`;
  }, []);
  const handleSelectAuthorPage = useCallback((authorName: string) => {
    setActiveAuthorName(authorName);
    window.location.hash = `#/author/${encodeURIComponent(authorName)}`;
  }, []);
  const handleBackToAuthorsDirectory = useCallback(() => {
    setActiveAuthorName(null);
    window.location.hash = '#/authors';
  }, []);
  const handleUploadForAuthor = useCallback((authorName: string) => {
    window.location.hash = `#/upload?author=${encodeURIComponent(authorName)}`;
  }, []);
  const handleOpenCollectionRoute = useCallback((key: string | null) => {
    setActiveCollectionKey(key);
    window.location.hash = key ? `#/collection/${encodeURIComponent(key)}` : '#/collections';
  }, []);
  const handleFulfillUpload = useCallback((req: { title?: string | null; author?: string | null }) => {
    const params = new URLSearchParams();
    if (req.title) params.set('title', req.title);
    if (req.author) params.set('author', req.author);
    const q = params.toString();
    window.location.hash = q ? `#/upload?${q}` : '#/upload';
  }, []);
  const handleBackFromPublicProfile = useCallback(() => {
    setActivePublicProfileKey(null);
    const target = lastBeforePublicProfileHashRef.current || '#/';
    const lower = target.toLowerCase();
    if (lower.startsWith('#/u/') || lower.startsWith('#/user/') || lower.startsWith('#/read/')) {
      handleTabChange('home');
    } else {
      window.location.hash = target;
    }
  }, [handleTabChange]);

  const handleAppRefresh = useCallback(async () => {
    clearAllClientCaches();
    emitBooksChanged();
    emitCollectionsChanged();
    emitRequestsChanged();
    emitCategoriesChanged();
    emitSiteSettingsChanged();

    try {
      const a = await getActiveAnnouncement();
      setAnnouncement(a);
    } catch {}

    if (selectedBookRef.current?.id) {
      try {
        const freshBook = await getBookById(selectedBookRef.current.id);
        if (freshBook) {
          selectedBookRef.current = freshBook;
          setSelectedBook(freshBook);
        }
      } catch {}
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.onLine) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      } catch {}
    }

    setRefreshEpoch((e) => e + 1);
  }, []);

  return (
    <div className="min-h-screen w-full min-w-0 overflow-x-clip flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Pull-to-Refresh gesture for standalone PWA & touch viewports */}
      <PullToRefresh disabled={Boolean(readingBook) || isAuthModalOpen} onRefresh={handleAppRefresh} />

      {/* Offline Alert if user loses connection */}
      {isOffline && <OfflineBanner />}

      {/* Top Announcement Bar if active */}
      {announcement && (
        <div className="backdrop-blur-md bg-[var(--surface-subtle)]/85 border-b border-[var(--line)] px-4 py-2 text-xs sm:text-sm text-center text-[var(--ink)]">
          <span className="font-semibold">{announcement.title}</span> — {announcement.body}
        </div>
      )}

      {/* Top Navigation Bar */}
      <Header
        currentTab={selectedBook ? '' : currentTab}
        hidden={autoHideNav && navHidden}
        onNavigate={handleTabChange}
        onSelectBook={handleSelectBook}
        onQuickRead={handleOpenReader}
        onRefreshApp={handleAppRefresh}
      />

      {/* Main Content Area with responsive skeleton fallback */}
      <main className="flex-1 w-full min-w-0 pt-2 sm:pt-3 pb-24" id="main-content">
        <Suspense
          fallback={
            <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-[55vh] flex items-center justify-center">
              <BookOpeningLoader size="md" />
            </div>
          }
        >
          {resolvingRoute && !selectedBook ? (
            <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-[55vh] flex items-center justify-center">
              <BookOpeningLoader size="md" />
            </div>
          ) : selectedBook ? (
            <div className="min-w-0 animate-screen-in" key={`${selectedBook.id}:${refreshEpoch}`}>
              <BookDetailScreen
                key={selectedBook.id}
                book={selectedBook}
                onBack={handleBackFromBook}
                onSelectRelatedBook={handleSelectBook}
                onReadBook={handleOpenReader}
                onSelectAuthor={handleSelectAuthorHash}
                onUploadNewEdition={handleUploadNewEdition}
              />
            </div>
          ) : (
            <div className="min-w-0 animate-screen-in" key={`${currentTab}:${refreshEpoch}`}>
              {currentTab === 'home' && (
                <HomeScreen
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onNavigateToCategory={handleNavigateToCategory}
                  onNavigateToBrowse={handleNavigateToBrowse}
                  onSelectAuthor={handleSelectAuthorHash}
                  onNavigateToAuthors={handleNavigateToAuthors}
                />
              )}
              {currentTab === 'browse' && (
                <BrowseScreen
                  initialCategory={browseCategory}
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onNavigateAuthors={handleNavigateToAuthors}
                />
              )}
              {currentTab === 'authors' && (
                <AuthorsScreen
                  authorName={activeAuthorName}
                  onSelectAuthor={handleSelectAuthorPage}
                  onBackToDirectory={handleBackToAuthorsDirectory}
                  onBackToBrowse={handleNavigateToBrowse}
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onUploadForAuthor={handleUploadForAuthor}
                />
              )}
              {currentTab === 'collections' && (
                <CollectionsScreen
                  initialCollectionIdOrSlug={activeCollectionKey}
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onOpenCollectionRoute={handleOpenCollectionRoute}
                />
              )}
              {currentTab === 'demand' && (
                <DemandScreen
                  onSelectBook={handleSelectBook}
                  onFulfillUpload={handleFulfillUpload}
                />
              )}
              {currentTab === 'upload' && (
                <UploadScreen
                  key={`${uploadEditionOf || ''}:${uploadAuthor || ''}:${uploadTitle || ''}`}
                  editionOfBookId={uploadEditionOf}
                  prefillAuthor={uploadAuthor}
                  prefillTitle={uploadTitle}
                  onUploadSuccess={handleNavigateToLibrary}
                  onViewBook={handleSelectBook}
                />
              )}
              {currentTab === 'library' && (
                <LibraryScreen
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onNavigateToBrowse={handleNavigateToBrowse}
                />
              )}
              {currentTab === 'profile' && (
                <ProfileScreen onSelectBook={handleSelectBook} />
              )}
              {currentTab === 'public_profile' && activePublicProfileKey && (
                <PublicProfileScreen
                  profileKey={activePublicProfileKey}
                  onSelectBook={handleSelectBook}
                  onBack={handleBackFromPublicProfile}
                />
              )}
              {currentTab === 'admin' && <AdminScreen />}
            </div>
          )}
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation */}
      <BottomNav
        currentTab={selectedBook ? '' : currentTab}
        hidden={autoHideNav && navHidden}
        onNavigate={handleTabChange}
      />

      {/* Fullscreen Strict-Range PDF Reader Overlay */}
      {readingBook && (
        <ReaderErrorBoundary
          lang={lang}
          onRetry={() => {
            const cur = readingBookRef.current;
            if (cur) setReadingBook({ ...cur });
          }}
          onClose={handleCloseReader}
        >
          <Suspense
            fallback={(() => {
              const th = READER_THEMES[readSavedReaderTheme()];
              return (
                <div className={`fixed inset-0 z-50 h-dvh w-full ${th.bg} ${th.ink}`}>
                  <Suspense fallback={null}>
                    <BookReadOpeningStage
                      title={readingBook.title}
                      author={readingBook.author}
                      coverUrl={readingBook.cover_url}
                      sizeBytes={readingBook.size_bytes}
                      pages={readingBook.pages}
                      progress={0.08}
                      isDocumentReady={false}
                      palette={th}
                    />
                  </Suspense>
                </div>
              );
            })()}
          >
            <PdfReaderScreen
              key={readingBook.id}
              book={readingBook}
              playlist={readerPlaylist}
              onSwitchPlaylistBook={handleSwitchPlaylistBook}
              onClose={handleCloseReader}
            />
          </Suspense>
        </ReaderErrorBoundary>
      )}

      {/* Supabase Live Auth Modal (loaded only when opened) */}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppConfigProvider>
      <AuthProvider>
        <I18nProvider>
          <ThemeProvider>
            <MainApp />
          </ThemeProvider>
        </I18nProvider>
      </AuthProvider>
    </AppConfigProvider>
  );
}
