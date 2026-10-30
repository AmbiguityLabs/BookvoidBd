/**
 * e-bookBd - Main Application Entry
 * Bengali PDF E-Book Library
 */

import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider } from './context/I18nContext';
import { ThemeProvider } from './context/ThemeContext';
import { Header } from './components/layout/Header';
import { BottomNav } from './components/layout/BottomNav';
import { OfflineBanner, CircularLoader } from './components/ui/States';
import { HomeScreen } from './components/screens/HomeScreen';
import { AuthModal } from './components/auth/AuthModal';
import { getActiveAnnouncement, getBookById } from './api/supabase';
import type { Book, Announcement } from './types';

const lz = <T extends Record<string, any>>(f: () => Promise<T>, k: keyof T) =>
  lazy(() => f().then((m) => ({ default: m[k] })));

const BrowseScreen     = lz(() => import('./components/screens/BrowseScreen'), 'BrowseScreen');
const BookDetailScreen = lz(() => import('./components/screens/BookDetailScreen'), 'BookDetailScreen');
const UploadScreen     = lz(() => import('./components/screens/UploadScreen'), 'UploadScreen');
const LibraryScreen    = lz(() => import('./components/screens/LibraryScreen'), 'LibraryScreen');
const DemandScreen     = lz(() => import('./components/screens/DemandScreen'), 'DemandScreen');
const ProfileScreen    = lz(() => import('./components/screens/ProfileScreen'), 'ProfileScreen');
const AdminScreen      = lz(() => import('./components/screens/AdminScreen'), 'AdminScreen');

function MainApp() {
  const { user, isAdminOrMod, openAuthModal, isLoading: authLoading } = useAuth();

  const [currentTab, setCurrentTab] = useState<'home' | 'browse' | 'demand' | 'upload' | 'library' | 'profile' | 'admin'>('home');
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [browseCategory, setBrowseCategory] = useState<string>('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  const selectedBookRef = useRef<Book | null>(null);
  selectedBookRef.current = selectedBook;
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

      // Check if it's a book detail route: book/:id
      if (cleanPath.startsWith('book/')) {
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
    selectedBookRef.current = book;
    setSelectedBook(book);
    document.title = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
    const targetHash = `#/book/${book.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleBackFromBook = () => {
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

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)] transition-colors">
      {/* Offline Alert if user loses connection */}
      {isOffline && <OfflineBanner />}

      {/* Top Announcement Bar if active */}
      {announcement && (
        <div className="bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 border-b border-[var(--brand-200)] dark:border-[var(--brand-800)]/30 px-4 py-2 text-xs sm:text-sm text-center text-[var(--brand)] animate-fade-in">
          <span className="font-semibold">{announcement.title}</span> — {announcement.body}
        </div>
      )}

      {/* Top Navigation Bar */}
      <Header
        currentTab={selectedBook ? '' : currentTab}
        onNavigate={handleTabChange}
      />

      {/* Main Content Area with instant responsive skeleton fallback */}
      <main className="flex-1 w-full" id="main-content">
        <Suspense
          fallback={
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-28 sm:pb-20 flex flex-col gap-6 animate-fade-in">
              {/* Circular standard loader alongside the skeleton */}
              <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs w-fit select-none">
                <CircularLoader size="sm" strokeWidth={2} className="text-[var(--brand)] shrink-0" />
                <span className="text-xs font-medium text-[var(--muted)]">লোড হচ্ছে...</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start">
                <div className="md:col-span-4 max-w-[280px] w-full mx-auto md:mx-0 aspect-[2/3] bg-[var(--surface-subtle)] rounded-2xl border border-[var(--line)] animate-pulse" />
                <div className="md:col-span-8 flex flex-col gap-4">
                  <div className="h-8 w-3/4 bg-[var(--line)]/60 rounded-xl animate-pulse" />
                  <div className="h-5 w-1/2 bg-[var(--line)]/40 rounded-lg animate-pulse" />
                  <div className="h-24 w-full bg-[var(--line)]/30 rounded-xl animate-pulse mt-4" />
                </div>
              </div>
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

      {/* Mobile Bottom Navigation */}
      <BottomNav
        currentTab={selectedBook ? '' : currentTab}
        onNavigate={handleTabChange}
      />

      {/* Supabase Live Auth Modal */}
      <AuthModal />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <ThemeProvider>
          <MainApp />
        </ThemeProvider>
      </I18nProvider>
    </AuthProvider>
  );
}
