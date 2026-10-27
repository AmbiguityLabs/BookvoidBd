/**
 * e-bookBd - Main Application Entry
 * Bengali PDF E-Book Library
 */

import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider } from './context/I18nContext';
import { ThemeProvider } from './context/ThemeContext';
import { Header } from './components/layout/Header';
import { BottomNav } from './components/layout/BottomNav';
import { OfflineBanner } from './components/ui/States';
import { HomeScreen } from './components/screens/HomeScreen';
import { BrowseScreen } from './components/screens/BrowseScreen';
import { BookDetailScreen } from './components/screens/BookDetailScreen';
import { UploadScreen } from './components/screens/UploadScreen';
import { LibraryScreen } from './components/screens/LibraryScreen';
import { DemandScreen } from './components/screens/DemandScreen';
import { ProfileScreen } from './components/screens/ProfileScreen';
import { AdminScreen } from './components/screens/AdminScreen';
import { AuthModal } from './components/auth/AuthModal';
import { getActiveAnnouncement } from './api/supabase';
import type { Book, Announcement } from './types';

function MainApp() {
  const { user } = useAuth();

  const [currentTab, setCurrentTab] = useState<'home' | 'browse' | 'demand' | 'upload' | 'library' | 'profile' | 'admin'>('home');
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [browseCategory, setBrowseCategory] = useState<string>('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  // Monitor hash and network status
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const syncHash = () => {
      const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
      if (['home', 'browse', 'demand', 'upload', 'library', 'profile', 'admin'].includes(hash)) {
        setCurrentTab(hash as any);
        setSelectedBook(null);
      }
    };

    window.addEventListener('hashchange', syncHash);
    syncHash();

    getActiveAnnouncement().then(setAnnouncement).catch(console.warn);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('hashchange', syncHash);
    };
  }, []);

  // Handlers
  const handleSelectBook = (book: Book) => {
    setSelectedBook(book);
  };

  const handleNavigateToCategory = (cat: string) => {
    setBrowseCategory(cat);
    setSelectedBook(null);
    setCurrentTab('browse');
    window.location.hash = '#/browse';
  };

  const handleTabChange = (tab: string) => {
    setSelectedBook(null);
    if (tab === 'browse') {
      setBrowseCategory('');
    }
    if (tab === 'home') {
      window.dispatchEvent(new CustomEvent('ebookbd:books_changed'));
    }
    setCurrentTab(tab as any);
    window.location.hash = `#/${tab === 'home' ? '' : tab}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)] transition-colors">
      {/* Offline Alert if user loses connection */}
      {isOffline && <OfflineBanner />}

      {/* Top Announcement Bar if active */}
      {announcement && (
        <div className="bg-[var(--brand-50)] dark:bg-[var(--brand-950)]/40 border-b border-[var(--brand-200)] dark:border-[var(--brand-800)]/30 px-4 py-2 text-xs sm:text-sm text-center text-[var(--brand)]">
          <span className="font-semibold">{announcement.title}</span> — {announcement.body}
        </div>
      )}

      {/* Top Navigation Bar */}
      <Header
        currentTab={selectedBook ? '' : currentTab}
        onNavigate={handleTabChange}
      />

      {/* Main Content Area */}
      <main className="flex-1 w-full" id="main-content">
        {selectedBook ? (
          <BookDetailScreen
            book={selectedBook}
            onBack={() => setSelectedBook(null)}
            onSelectRelatedBook={handleSelectBook}
          />
        ) : (
          <>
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
          </>
        )}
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
