/**
 * e-bookBd - Main Application Entry
 * Bengali PDF E-Book Library
 */

import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider, useI18n } from './context/I18nContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppConfigProvider } from './context/AppConfigContext';
import { Header } from './components/layout/Header';
import { BottomNav } from './components/layout/BottomNav';
import { OfflineBanner } from './components/ui/States';
import { BookOpeningLoader } from './components/ui/BookOpeningLoader';
import { HomeScreen } from './components/screens/HomeScreen';
import { AuthModal } from './components/auth/AuthModal';
import { getActiveAnnouncement, getBookById } from './api/supabase';
import type { Book, Announcement } from './types';

const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(() => f().then((m) => ({ default: m[k] })));

const BrowseScreen     = lz(() => import('./components/screens/BrowseScreen'), 'BrowseScreen');
const BookDetailScreen = lz(() => import('./components/screens/BookDetailScreen'), 'BookDetailScreen');
const PdfReaderScreen  = lz(() => import('./components/screens/PdfReaderScreen'), 'PdfReaderScreen');
const UploadScreen     = lz(() => import('./components/screens/UploadScreen'), 'UploadScreen');
const LibraryScreen    = lz(() => import('./components/screens/LibraryScreen'), 'LibraryScreen');
const DemandScreen     = lz(() => import('./components/screens/DemandScreen'), 'DemandScreen');
const ProfileScreen    = lz(() => import('./components/screens/ProfileScreen'), 'ProfileScreen');
const AdminScreen      = lz(() => import('./components/screens/AdminScreen'), 'AdminScreen');

function MainApp() {
  const { user, isAdminOrMod, openAuthModal, isLoading: authLoading } = useAuth();

  const [currentTab, setCurrentTab] = useState<'home' | 'browse' | 'demand' | 'upload' | 'library' | 'profile' | 'admin'>('home');
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [browseCategory, setBrowseCategory] = useState<string>('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  const selectedBookRef = useRef<Book | null>(null);
  selectedBookRef.current = selectedBook;
  const readingBookRef = useRef<Book | null>(null);
  readingBookRef.current = readingBook;
  const authRef = useRef({ user, isAdminOrMod, authLoading });
  authRef.current = { user, isAdminOrMod, authLoading };

  const getTabTitle = (tab: string): string => {
    switch (tab) {
      case 'browse':
        return 'বই খুঁজুন ও ক্যাটালগ - e-bookBd';
      case 'demand':
        return 'বইয়ের চাহিদা ও ভোটিং - e-bookBd';
      case 'upload':
        return 'নতুন বই আপলোড - e-bookBd';
      case 'library':
        return 'আমার লাইব্রেরি ও বুকমার্ক - e-bookBd';
      case 'profile':
        return 'আমার প্রোফাইল - e-bookBd';
      case 'admin':
        return 'অ্যাডমিন প্যানেল - e-bookBd';
      case 'home':
      default:
        return 'e-bookBd - বাংলা ই-বুক লাইব্রেরি';
    }
  };

  // Idle warm-up of the two most visited dynamic routes
  useEffect(() => {
    const warm = () => {
      import('./components/screens/BrowseScreen');
      import('./components/screens/BookDetailScreen');
    };
    const id = 'requestIdleCallback' in window
      ? (window as any).requestIdleCallback(warm, { timeout: 4000 })
      : setTimeout(warm, 2500);
    return () => ('cancelIdleCallback' in window ? (window as any).cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  // Fetch active announcement once
  useEffect(() => {
    getActiveAnnouncement().then(setAnnouncement).catch(console.warn);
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

  // Monitor hash, browser history and network status
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const syncHash = async () => {
      const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
      const [path] = rawHash.split('?');
      const cleanPath = path.toLowerCase();

      // Check if it's an in-app PDF reader route: read/:id
      if (cleanPath.startsWith('read/')) {
        const bookId = rawHash.split('/')[1]?.split('?')[0];
        if (bookId) {
          const cached =
            (readingBookRef.current && String(readingBookRef.current.id) === String(bookId)
              ? readingBookRef.current
              : null) ||
            (selectedBookRef.current && String(selectedBookRef.current.id) === String(bookId)
              ? selectedBookRef.current
              : null);

          if (cached) {
            selectedBookRef.current = cached;
            setSelectedBook(cached);
            readingBookRef.current = cached;
            setReadingBook(cached);
            document.title = `পড়ুন: ${cached.title} | e-bookBd`;
            return;
          }

          try {
            const fetched = await getBookById(bookId);
            if (fetched) {
              selectedBookRef.current = fetched;
              setSelectedBook(fetched);
              readingBookRef.current = fetched;
              setReadingBook(fetched);
              document.title = `পড়ুন: ${fetched.title} | e-bookBd`;
              return;
            }
          } catch (e) {
            console.warn('Failed to load book for reader route:', e);
          }
        }
      }

      // Check if it's a book detail route: book/:id
      if (cleanPath.startsWith('book/')) {
        readingBookRef.current = null;
        setReadingBook(null);
        const bookId = rawHash.split('/')[1]?.split('?')[0];
        if (bookId) {
          if (selectedBookRef.current && String(selectedBookRef.current.id) === String(bookId)) {
            if (!selectedBook || String(selectedBook.id) !== String(bookId)) {
              setSelectedBook(selectedBookRef.current);
            }
            document.title = `${selectedBookRef.current.title}${selectedBookRef.current.author ? ` — ${selectedBookRef.current.author}` : ''} | e-bookBd`;
            return;
          }

          try {
            const fetched = await getBookById(bookId);
            if (fetched) {
              selectedBookRef.current = fetched;
              setSelectedBook(fetched);
              document.title = `${fetched.title}${fetched.author ? ` — ${fetched.author}` : ''} | e-bookBd`;
              return;
            }
          } catch (e) {
            console.warn('Failed to load book from route:', e);
          }
        }
      }

      // Check for standard tabs
      if (['home', 'browse', 'demand', 'upload', 'library', 'profile', 'admin'].includes(cleanPath) || cleanPath === '') {
        const targetTab = (cleanPath === '' ? 'home' : cleanPath) as any;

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

        setCurrentTab(targetTab);
        selectedBookRef.current = null;
        setSelectedBook(null);
        readingBookRef.current = null;
        setReadingBook(null);
        document.title = getTabTitle(targetTab);
      }
    };

    window.addEventListener('hashchange', syncHash);
    window.addEventListener('popstate', syncHash);
    syncHash();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('hashchange', syncHash);
      window.removeEventListener('popstate', syncHash);
    };
  }, [openAuthModal]);

  // Handlers
  const handleSelectBook = useCallback((book: Book) => {
    readingBookRef.current = null;
    setReadingBook(null);
    selectedBookRef.current = book;
    setSelectedBook(book);
    document.title = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
    const targetHash = `#/book/${book.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenReader = useCallback((book: Book) => {
    selectedBookRef.current = book;
    setSelectedBook(book);
    readingBookRef.current = book;
    setReadingBook(book);
    document.title = `পড়ুন: ${book.title} | e-bookBd`;
    const targetHash = `#/read/${book.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  const handleCloseReader = useCallback(() => {
    const book = readingBookRef.current || selectedBookRef.current;
    readingBookRef.current = null;
    setReadingBook(null);
    if (book) {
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
    window.location.hash = '#/browse';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTabChange = (tab: string) => {
    if (tab === 'admin' && !isAdminOrMod) {
      if (!user) openAuthModal('signin');
      return;
    }

    selectedBookRef.current = null;
    setSelectedBook(null);
    if (tab === 'browse') {
      setBrowseCategory('');
    }
    if (tab === 'home' && currentTab === 'home') {
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    }
    setCurrentTab(tab as any);
    document.title = getTabTitle(tab);
    window.location.hash = `#/${tab === 'home' ? '' : tab}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const { lang, toggleLang } = useI18n();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)] transition-colors">
      {/* Offline Alert if user loses connection */}
      {isOffline && <OfflineBanner />}

      {/* Top Announcement Bar if active */}
      {announcement && (
        <div className="bg-gradient-to-r from-[var(--brand-50)]/70 via-[var(--brand-50)] to-[var(--brand-50)]/70 border-b border-[var(--line)]/60 px-4 py-2 text-xs sm:text-sm text-center text-[var(--brand)] animate-fade-in">
          <span className="font-semibold">{announcement.title}</span> — {announcement.body}
        </div>
      )}

      {/* Top Navigation Bar */}
      <Header
        currentTab={selectedBook ? '' : currentTab}
        onNavigate={handleTabChange}
      />

      {/* Main Content Area with responsive skeleton fallback */}
      <main className="flex-1 w-full" id="main-content">
        <Suspense
          fallback={
            <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-[55vh] flex items-center justify-center animate-fade-in">
              <BookOpeningLoader size="lg" />
            </div>
          }
        >
          {selectedBook ? (
            <div className="animate-fade-in" key={selectedBook.id}>
              <BookDetailScreen
                key={selectedBook.id}
                book={selectedBook}
                onBack={handleBackFromBook}
                onSelectRelatedBook={handleSelectBook}
                onReadBook={handleOpenReader}
              />
            </div>
          ) : (
            <div className="animate-fade-in" key={currentTab}>
              {currentTab === 'home' && (
                <HomeScreen
                  onSelectBook={handleSelectBook}
                  onNavigateToCategory={handleNavigateToCategory}
                  onNavigateToBrowse={() => handleTabChange('browse')}
                />
              )}
              {currentTab === 'browse' && (
                <BrowseScreen
                  initialCategory={browseCategory}
                  onSelectBook={handleSelectBook}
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

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[var(--line)]/65 bg-[var(--surface)]/70 pb-20 md:pb-8 pt-8 px-4 sm:px-6 text-xs text-[var(--muted)]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="font-display font-bold text-sm text-[var(--ink)]">
              e-bookBd
            </span>
            <p className="text-xs text-[var(--text-muted)]">
              {lang === 'bn'
                ? 'বাংলা ও বিশ্বসাহিত্যের উন্মুক্ত পিডিএফ সংগ্রহশালা'
                : 'Open-access Bengali & literary PDF archive'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs">
            <button
              type="button"
              onClick={() => handleTabChange('browse')}
              className="hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              {lang === 'bn' ? 'ক্যাটালগ' : 'Catalog'}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('demand')}
              className="hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              {lang === 'bn' ? 'বইয়ের চাহিদা' : 'Requests'}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('upload')}
              className="hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              {lang === 'bn' ? 'বই আপলোড' : 'Contribute'}
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="hover:text-[var(--ink)] transition-colors font-medium cursor-pointer"
            >
              {lang === 'bn' ? 'English' : 'বাংলা'}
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
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-[var(--bg)] flex items-center justify-center">
              <BookOpeningLoader size="lg" />
            </div>
          }
        >
          <PdfReaderScreen
            book={readingBook}
            onClose={handleCloseReader}
          />
        </Suspense>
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
