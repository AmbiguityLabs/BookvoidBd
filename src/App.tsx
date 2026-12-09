/**
 * e-bookBd - Main Application Entry
 * Bengali PDF E-Book Library
 */

import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { BookOpen, Search, Flame, Upload, Globe } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider, useI18n } from './context/I18nContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppConfigProvider } from './context/AppConfigContext';
import { Header } from './components/layout/Header';
import { BottomNav } from './components/layout/BottomNav';
import { OfflineBanner, BookOpeningLoader } from './components/ui/States';
import { BookReadOpeningStage } from './components/ui/BookReadOpeningStage';
import { READER_THEMES, readSavedReaderTheme } from './components/reader/types';
import { HomeScreen } from './components/screens/HomeScreen';
import { AuthModal } from './components/auth/AuthModal';
import { getActiveAnnouncement, getBookById } from './api/supabase';
import { emitBooksChanged } from './api/cache';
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

const BrowseScreen      = lz(() => import('./components/screens/BrowseScreen'), 'BrowseScreen');
const CollectionsScreen = lz(() => import('./components/screens/CollectionsScreen'), 'CollectionsScreen');
const BookDetailScreen  = lz(() => import('./components/screens/BookDetailScreen'), 'BookDetailScreen');
const PdfReaderScreen   = lz(() => import('./components/screens/PdfReaderScreen'), 'PdfReaderScreen');
const UploadScreen      = lz(() => import('./components/screens/UploadScreen'), 'UploadScreen');
const LibraryScreen     = lz(() => import('./components/screens/LibraryScreen'), 'LibraryScreen');
const DemandScreen      = lz(() => import('./components/screens/DemandScreen'), 'DemandScreen');
const ProfileScreen     = lz(() => import('./components/screens/ProfileScreen'), 'ProfileScreen');
const AdminScreen       = lz(() => import('./components/screens/AdminScreen'), 'AdminScreen');

type AppTab = 'home' | 'browse' | 'collections' | 'demand' | 'upload' | 'library' | 'profile' | 'admin';

const VALID_TABS: ReadonlySet<string> = new Set([
  'home',
  'browse',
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
  resolvingBookRoute: boolean;
} {
  if (typeof window === 'undefined') {
    return { tab: 'home', browseCategory: '', collectionKey: null, resolvingBookRoute: false };
  }
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
  const [path, queryStr] = rawHash.split('?');
  const cleanPath = (path || '').toLowerCase();

  if (cleanPath.startsWith('read/') || cleanPath.startsWith('book/')) {
    const id = rawHash.split('/')[1]?.split('?')[0];
    if (id) {
      return { tab: 'home', browseCategory: '', collectionKey: null, resolvingBookRoute: true };
    }
  }

  if (cleanPath.startsWith('collection/')) {
    const key = decodeURIComponent(rawHash.split('/').slice(1).join('/').split('?')[0] || '');
    if (key) {
      return { tab: 'collections', browseCategory: '', collectionKey: key, resolvingBookRoute: false };
    }
  }

  if (cleanPath === 'browse') {
    let cat = '';
    if (queryStr) {
      try {
        cat = new URLSearchParams(queryStr).get('cat') || '';
      } catch {}
    }
    return { tab: 'browse', browseCategory: cat, collectionKey: null, resolvingBookRoute: false };
  }

  const tab = (cleanPath === '' ? 'home' : VALID_TABS.has(cleanPath) ? cleanPath : 'home') as AppTab;
  return { tab, browseCategory: '', collectionKey: null, resolvingBookRoute: false };
}

function MainApp() {
  const { user, isAdminOrMod, openAuthModal, isLoading: authLoading } = useAuth();
  const { t, lang, toggleLang } = useI18n();

  const initialRoute = useRef(parseInitialRoute()).current;

  const [currentTab, setCurrentTab] = useState<AppTab>(initialRoute.tab);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [readerPlaylist, setReaderPlaylist] = useState<ReaderPlaylistContext | null>(null);
  const [resolvingRoute, setResolvingRoute] = useState<boolean>(initialRoute.resolvingBookRoute);
  const [browseCategory, setBrowseCategory] = useState<string>(initialRoute.browseCategory);
  const [activeCollectionKey, setActiveCollectionKey] = useState<string | null>(initialRoute.collectionKey);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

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

  // Keep browser tab title strictly synced with active language & route
  useEffect(() => {
    if (readingBook) {
      document.title = `${t.titles.readPrefix}: ${readingBook.title} | ${t.app.name}`;
    } else if (selectedBook) {
      document.title = `${selectedBook.title}${selectedBook.author ? ` — ${selectedBook.author}` : ''} | ${t.app.name}`;
    } else {
      document.title = t.titles[currentTab] || t.titles.home;
    }
  }, [readingBook, selectedBook, currentTab, t]);

  // Idle warm-up of the most visited dynamic routes (including PDF reader)
  useEffect(() => {
    const warm = () => {
      import('./components/screens/BrowseScreen').catch(() => {});
      import('./components/screens/BookDetailScreen').catch(() => {});
      import('./components/screens/PdfReaderScreen').catch(() => {});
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
      const [path, queryStr] = rawHash.split('?');
      const cleanPath = (path || '').toLowerCase();

      // Check if it's an in-app PDF reader route: read/:id
      if (cleanPath.startsWith('read/')) {
        const bookId = rawHash.split('/')[1]?.split('?')[0];
        if (bookId) {
          const cachedBook =
            (readingBookRef.current && String(readingBookRef.current.id) === String(bookId)
              ? readingBookRef.current
              : null) ||
            (selectedBookRef.current && String(selectedBookRef.current.id) === String(bookId)
              ? selectedBookRef.current
              : null);

          if (cachedBook) {
            readingBookRef.current = cachedBook;
            setReadingBook(cachedBook);
            setResolvingRoute(false);
            return;
          }

          setResolvingRoute(true);
          try {
            const fetched = await getBookById(bookId);
            if (seq !== syncSeqRef.current) return;
            const resolvedBook: Book = fetched || {
              id: bookId,
              title: 'e-bookBd',
              author: '',
              category: '',
              description: null,
              language: 'bn',
              pages: null,
              size_bytes: 0,
              sha256: '',
              file_url: '',
              cover_url: null,
              status: 'approved',
              reject_reason: null,
              uploader_id: '',
              is_featured: false,
              featured_order: null,
              view_count: 0,
              download_count: 0,
              like_count: 0,
              bookmark_count: 0,
              rating_count: 0,
              rating_avg: 0,
              created_at: '',
            };
            readingBookRef.current = resolvedBook;
            setReadingBook(resolvedBook);
            setResolvingRoute(false);
            return;
          } catch (e) {
            console.warn('Failed to load book for reader route:', e);
          } finally {
            if (seq === syncSeqRef.current) setResolvingRoute(false);
          }
        }
      }

      // Check if it's a book detail route: book/:id
      if (cleanPath.startsWith('book/')) {
        readingBookRef.current = null;
        setReadingBook(null);
        readerPlaylistRef.current = null;
        setReaderPlaylist(null);
        const bookId = rawHash.split('/')[1]?.split('?')[0];
        if (bookId) {
          if (selectedBookRef.current && String(selectedBookRef.current.id) === String(bookId)) {
            setSelectedBook(selectedBookRef.current);
            setResolvingRoute(false);
            document.title = `${selectedBookRef.current.title}${selectedBookRef.current.author ? ` — ${selectedBookRef.current.author}` : ''} | e-bookBd`;
            return;
          }

          setResolvingRoute(true);
          try {
            const fetched = await getBookById(bookId);
            if (seq !== syncSeqRef.current) return;
            if (fetched) {
              selectedBookRef.current = fetched;
              setSelectedBook(fetched);
              setResolvingRoute(false);
              document.title = `${fetched.title}${fetched.author ? ` — ${fetched.author}` : ''} | e-bookBd`;
              return;
            }
          } catch (e) {
            console.warn('Failed to load book from route:', e);
          } finally {
            if (seq === syncSeqRef.current) setResolvingRoute(false);
          }
        }
      }

      if (seq !== syncSeqRef.current) return;
      setResolvingRoute(false);

      // Check if it's a collection detail route: collection/:idOrSlug
      if (cleanPath.startsWith('collection/')) {
        const key = decodeURIComponent(rawHash.split('/').slice(1).join('/').split('?')[0] || '');
        if (key) {
          selectedBookRef.current = null;
          setSelectedBook(null);
          readingBookRef.current = null;
          setReadingBook(null);
          readerPlaylistRef.current = null;
          setReaderPlaylist(null);
          setActiveCollectionKey(key);
          setCurrentTab('collections');
          document.title = titlesRef.current.collections;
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
            window.location.hash = '#/';
            return;
          }
          if (!curLoading && curUser && !curAdmin) {
            setCurrentTab('home');
            window.location.hash = '#/';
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
        setActiveCollectionKey(null);
        setCurrentTab(targetTab);
        selectedBookRef.current = null;
        setSelectedBook(null);
        readingBookRef.current = null;
        setReadingBook(null);
        readerPlaylistRef.current = null;
        setReaderPlaylist(null);
        document.title = titlesRef.current[targetTab] || titlesRef.current.home;
      }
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

  // Handlers
  const handleSelectBook = useCallback((book: Book) => {
    setBrowseCategory('');
    readingBookRef.current = null;
    setReadingBook(null);
    setResolvingRoute(false);
    selectedBookRef.current = book;
    setSelectedBook(book);
    document.title = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
    const targetHash = `#/book/${book.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
      window.location.hash = `#/collection/${encodeURIComponent(colKey)}`;
    } else if (book) {
      window.location.hash = `#/book/${book.id}`;
    } else if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.hash = '#/';
    }
  }, []);

  const handleBackFromBook = () => {
    readingBookRef.current = null;
    setReadingBook(null);
    selectedBookRef.current = null;
    setSelectedBook(null);
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.hash = `#/${currentTab === 'home' ? '' : currentTab}`;
    }
  };

  const handleNavigateToCategory = (cat: string) => {
    setBrowseCategory(cat);
    selectedBookRef.current = null;
    setSelectedBook(null);
    setCurrentTab('browse');
    window.location.hash = cat ? `#/browse?cat=${encodeURIComponent(cat)}` : '#/browse';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTabChange = (tab: string) => {
    if (tab === 'admin' && !isAdminOrMod) {
      if (!user) openAuthModal('signin');
      return;
    }

    selectedBookRef.current = null;
    setSelectedBook(null);
    setResolvingRoute(false);
    if (tab === 'browse') {
      setBrowseCategory('');
    }
    if (tab === 'collections') {
      setActiveCollectionKey(null);
    }
    if (tab === 'home' && currentTab === 'home') {
      emitBooksChanged();
    }
    setCurrentTab(tab as AppTab);
    window.location.hash = `#/${tab === 'home' ? '' : tab}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen w-full min-w-0 overflow-x-clip flex flex-col bg-[var(--bg)] text-[var(--ink)] transition-colors">
      {/* Offline Alert if user loses connection */}
      {isOffline && <OfflineBanner />}

      {/* Top Announcement Bar if active */}
      {announcement && (
        <div className="bg-[var(--surface-subtle)] border-b border-[var(--line)] px-4 py-2 text-xs sm:text-sm text-center text-[var(--ink)]">
          <span className="font-semibold">{announcement.title}</span> — {announcement.body}
        </div>
      )}

      {/* Top Navigation Bar */}
      <Header
        currentTab={selectedBook ? '' : currentTab}
        onNavigate={handleTabChange}
      />

      {/* Main Content Area with responsive skeleton fallback */}
      <main className="flex-1 w-full min-w-0" id="main-content">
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
            <div className="animate-fade-in min-w-0" key={selectedBook.id}>
              <BookDetailScreen
                key={selectedBook.id}
                book={selectedBook}
                onBack={handleBackFromBook}
                onSelectRelatedBook={handleSelectBook}
                onReadBook={handleOpenReader}
              />
            </div>
          ) : (
            <div className="animate-fade-in min-w-0" key={currentTab}>
              {currentTab === 'home' && (
                <HomeScreen
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onNavigateToCategory={handleNavigateToCategory}
                  onNavigateToBrowse={() => handleTabChange('browse')}
                />
              )}
              {currentTab === 'browse' && (
                <BrowseScreen
                  initialCategory={browseCategory}
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                />
              )}
              {currentTab === 'collections' && (
                <CollectionsScreen
                  initialCollectionIdOrSlug={activeCollectionKey}
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onOpenCollectionRoute={(key) => {
                    setActiveCollectionKey(key);
                    window.location.hash = key
                      ? `#/collection/${encodeURIComponent(key)}`
                      : '#/collections';
                  }}
                />
              )}
              {currentTab === 'demand' && (
                <DemandScreen
                  onSelectBook={handleSelectBook}
                />
              )}
              {currentTab === 'upload' && (
                <UploadScreen
                  onUploadSuccess={() => handleTabChange('library')}
                  onViewBook={handleSelectBook}
                />
              )}
              {currentTab === 'library' && (
                <LibraryScreen
                  onSelectBook={handleSelectBook}
                  onQuickRead={handleOpenReader}
                  onNavigateToBrowse={() => handleTabChange('browse')}
                />
              )}
              {currentTab === 'profile' && (
                <ProfileScreen onSelectBook={handleSelectBook} />
              )}
              {currentTab === 'admin' && <AdminScreen />}
            </div>
          )}
        </Suspense>
      </main>

      {/* Compact Footer */}
      <footer className="border-t border-[var(--line)]/65 bg-[var(--surface)]/70 pb-20 md:pb-6 pt-5 px-4 sm:px-6 text-xs text-[var(--muted)]">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-display font-bold text-sm text-[var(--ink)]">
              <BookOpen className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
              {t.app.name}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-xs text-[var(--text-muted)]">{t.app.tagline}</span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => handleTabChange('browse')}
              className="inline-flex items-center gap-1 hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              {t.nav.browse}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('demand')}
              className="inline-flex items-center gap-1 hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              {t.nav.demand}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('upload')}
              className="inline-flex items-center gap-1 hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {t.nav.upload}
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1 hover:text-[var(--ink)] transition-colors font-medium cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              {lang === 'bn' ? t.profile.languageEn : t.profile.languageBn}
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation */}
      <BottomNav
        currentTab={selectedBook ? '' : currentTab}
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

      {/* Supabase Live Auth Modal */}
      <AuthModal />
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
