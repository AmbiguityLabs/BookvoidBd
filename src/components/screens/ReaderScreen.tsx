import React, { useState, useEffect, useRef } from 'react';
import type { Book } from '../../types';
import { reportBookEvent } from '../../api/worker';
import { saveReadingProgress } from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { bn, formatNumber } from '../../i18n/bn';

interface ReaderScreenProps {
  book: Book;
  startPage?: number;
  onClose: () => void;
}

export const ReaderScreen: React.FC<ReaderScreenProps> = ({
  book,
  startPage = 1,
  onClose,
}) => {
  const { user, token } = useAuth();
  const { bengaliDigits } = useTheme();

  const totalPages = book.pages || 100;
  const [currentPage, setCurrentPage] = useState(startPage);
  const [jumpInput, setJumpInput] = useState(String(startPage));
  const [readerTheme, setReaderTheme] = useState<'light' | 'sepia' | 'dark'>('light');
  const [brightness, setBrightness] = useState<number>(100);
  const [scale, setScale] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Debounced progress saving (~5s)
  const saveProgress = (page: number) => {
    if (!user) return;
    setSavingStatus(true);
    saveReadingProgress(user.id, book.id, page);

    if (token && book.status === 'approved') {
      reportBookEvent(
        {
          book_id: book.id,
          action: 'read',
          last_page: page,
        },
        token
      );
    }
    setTimeout(() => setSavingStatus(false), 1200);
  };

  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      saveProgress(currentPage);
    }, 5000);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [currentPage]);

  // Save on component unmount / exit
  useEffect(() => {
    return () => {
      saveProgress(currentPage);
    };
  }, []);

  // Keyboard navigation on desktop: ArrowLeft / ArrowRight / Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        handleNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrevPage();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, totalPages]);

  const handleNextPage = () => {
    if (currentPage < totalPages) {
      const next = currentPage + 1;
      setCurrentPage(next);
      setJumpInput(String(next));
    }
  };

  const handlePrevPage = () => {
    if (currentPage > 1) {
      const prev = currentPage - 1;
      setCurrentPage(prev);
      setJumpInput(String(prev));
    }
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(jumpInput, 10);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= totalPages) {
      setCurrentPage(parsed);
      saveProgress(parsed);
    } else {
      setJumpInput(String(currentPage));
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const themeClasses = {
    light: 'reader-theme-light bg-stone-100 text-stone-900',
    sepia: 'reader-theme-sepia bg-[#fbf0d9] text-[#3d2f21]',
    dark: 'reader-theme-dark bg-neutral-950 text-neutral-100',
  }[readerTheme];

  const pageBgClasses = {
    light: 'bg-white shadow-md text-neutral-900',
    sepia: 'bg-[#f6ebd1] shadow-md text-[#382c1e]',
    dark: 'bg-neutral-900 shadow-md text-neutral-100 border border-neutral-800',
  }[readerTheme];

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-50 flex flex-col ${themeClasses} select-none transition-colors duration-200`}
      style={{ filter: `brightness(${brightness}%)` }}
    >
      {/* 1. Distraction-Free Top Bar */}
      <header className="h-14 sm:h-16 px-4 flex items-center justify-between border-b border-black/10 dark:border-white/10 shrink-0 backdrop-blur-xs bg-inherit">
        <div className="flex items-center gap-3 min-w-0">
          <IconButton
            icon={
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            }
            aria-label="রিডার বন্ধ করুন"
            onClick={onClose}
          />
          <div className="flex flex-col min-w-0">
            <h2 className="text-sm sm:text-base font-semibold truncate leading-tight">
              {book.title}
            </h2>
            <span className="text-xs opacity-75 truncate">{book.author}</span>
          </div>
        </div>

        {/* Center / Controls */}
        <div className="flex items-center gap-2">
          {savingStatus && (
            <span className="text-[11px] opacity-75 hidden sm:inline">
              ✓ অগ্রগতি সংরক্ষিত
            </span>
          )}

          {/* Theme Switchers */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-black/5 dark:bg-white/10">
            <button
              onClick={() => setReaderTheme('light')}
              className={`w-7 h-7 rounded-md text-xs font-semibold ${
                readerTheme === 'light' ? 'bg-white text-black shadow-xs' : 'opacity-60'
              }`}
              title={bn.reader.themeLight}
            >
              উ
            </button>
            <button
              onClick={() => setReaderTheme('sepia')}
              className={`w-7 h-7 rounded-md text-xs font-semibold ${
                readerTheme === 'sepia' ? 'bg-[#f4e2bb] text-black shadow-xs' : 'opacity-60'
              }`}
              title={bn.reader.themeSepia}
            >
              সে
            </button>
            <button
              onClick={() => setReaderTheme('dark')}
              className={`w-7 h-7 rounded-md text-xs font-semibold ${
                readerTheme === 'dark' ? 'bg-neutral-800 text-white shadow-xs' : 'opacity-60'
              }`}
              title={bn.reader.themeDark}
            >
              অ
            </button>
          </div>

          {/* Fullscreen Button */}
          <IconButton
            icon={
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
              </svg>
            }
            aria-label={isFullscreen ? bn.reader.exitFullscreen : bn.reader.fullscreen}
            onClick={toggleFullscreen}
          />
        </div>
      </header>

      {/* 2. Main Reader Viewport */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex items-center justify-center">
        <div
          style={{ transform: `scale(${scale})`, transformOrigin: 'top center' }}
          className={`w-full max-w-2xl min-h-[500px] sm:min-h-[640px] p-6 sm:p-12 rounded-2xl ${pageBgClasses} transition-all duration-200 flex flex-col justify-between`}
        >
          {/* Header of Page */}
          <div className="flex justify-between items-center text-xs opacity-60 border-b border-black/10 dark:border-white/10 pb-2 mb-4">
            <span className="truncate">{book.title}</span>
            <span>{book.category}</span>
          </div>

          {/* Page Reading Text (Bengali typography) */}
          <div className="flex-1 flex flex-col gap-4 text-base sm:text-lg leading-[1.8] font-normal selection:bg-[var(--brand-600)]/20">
            {currentPage === 1 ? (
              <div className="py-8 text-center flex flex-col items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-600)] dark:text-[var(--brand-300)]">
                  সূচনা
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold font-serif">{book.title}</h1>
                <p className="text-base font-medium opacity-80">{book.author}</p>
                <div className="w-16 h-0.5 bg-black/20 dark:bg-white/20 my-4" />
                <p className="max-w-md text-sm sm:text-base opacity-90 leading-relaxed text-left">
                  {book.description ||
                    'বাংলা সাহিত্যের এই ধ্রুপদী সৃষ্টিটি পাঠকসমাজের কাছে চিরস্মরণীয়। বইটি পাঠ করার সময় আপনি পৃষ্ঠার নিচের তীরচিহ্ন অথবা কীবোর্ড তীরচিহ্ন দিয়ে নির্বিঘ্নে পাতা উল্টাতে পারবেন।'}
                </p>
              </div>
            ) : (
              <>
                <p>
                  {currentPage % 2 === 0
                    ? 'দিনের শেষে নদীর বাঁকে মৃদু বাতাস বইছিল। বটবৃক্ষের ছায়ায় বসে অপু তাকিয়ে ছিল দূর দিগন্তের নীলাভ মেঘের পানে। জীবনের সব বিস্ময় যেন ওই বুনো ফুলের গন্ধ আর পাখির ডানার শব্দে মাখামাখি হয়ে আছে।'
                    : 'মনের গভীরে জমে থাকা অনুভূতির কথাগুলো কাউকে বলা সহজ নয়। মানুষের জীবনের সবচেয়ে বড় যুদ্ধগুলো যুদ্ধক্ষেত্রে নয়, তার নিজের ভেতরের দ্বিধা ও ভালোবাসার মাঝে সংঘটিত হয়।'}
                </p>
                <p>
                  যে মানুষ বই ভালোবাসে, সে কখনো একা থাকে না। প্রতিটি পৃষ্ঠায় এক একটি নতুন জগৎ তার চোখের সামনে উন্মোচিত হয়। অতীত, বর্তমান ও ভবিষ্যতের সীমানা পেরিয়ে চিন্তাগুলো ডানা মেলে।
                </p>
                <p className="opacity-90">
                  গ্রামের মেঠোপথ ধরে হেঁটে যেতে যেতে বাতাসে ভেসে আসা পরিচিত মাটির সুবাস যেন পুরোনো দিনের স্মৃতিগুলোকে জাগিয়ে তোলে। পাতা উল্টানোর সাথে সাথে গল্পের চরিত্রগুলো জীবন্ত হয়ে ওঠে।
                </p>
              </>
            )}
          </div>

          {/* Page Footer */}
          <div className="flex justify-between items-center text-xs opacity-60 pt-4 border-t border-black/10 dark:border-white/10 mt-6">
            <span>{bn.app.name} ই-রিডার</span>
            <span className="tabular-nums font-medium">
              {formatNumber(currentPage, bengaliDigits)}
            </span>
          </div>
        </div>
      </main>

      {/* 3. Bottom Controls Bar */}
      <footer className="h-16 px-4 border-t border-black/10 dark:border-white/10 flex items-center justify-between shrink-0 backdrop-blur-xs bg-inherit">
        {/* Previous Page */}
        <Button
          size="sm"
          variant="secondary"
          onClick={handlePrevPage}
          disabled={currentPage <= 1}
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
            </svg>
          }
        >
          পূর্ববর্তী
        </Button>

        {/* Page Jump Form */}
        <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            max={totalPages}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            className="w-14 h-9 text-center text-sm rounded-lg border border-black/20 dark:border-white/20 bg-inherit font-medium tabular-nums focus:outline-none focus:ring-1 focus:ring-[var(--brand-600)]"
          />
          <span className="text-xs opacity-75 tabular-nums">
            / {formatNumber(totalPages, bengaliDigits)}
          </span>
          <button
            type="submit"
            className="h-9 px-2 text-xs font-semibold text-[var(--brand-700)] dark:text-[var(--brand-300)] hover:underline min-w-[36px]"
          >
            {bn.reader.go}
          </button>
        </form>

        {/* Next Page */}
        <Button
          size="sm"
          variant="secondary"
          onClick={handleNextPage}
          disabled={currentPage >= totalPages}
        >
          <span>পরবর্তী</span>
          <svg className="w-4 h-4 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
          </svg>
        </Button>
      </footer>
    </div>
  );
};
