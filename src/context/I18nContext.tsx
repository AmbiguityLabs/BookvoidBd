/**
 * Internationalization (i18n) Context
 * Default language: English ('en') with seamless Bengali ('bn') toggle
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { en } from '../i18n/en';
import { bn } from '../i18n/bn';

export type Language = 'en' | 'bn';
export type TranslationDict = typeof en;

interface I18nContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: TranslationDict;
  formatNumber: (value: number | string, forceBengali?: boolean) => string;
  formatDate: (dateString: string) => string;
  formatFileSize: (bytes: number) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

const STORAGE_KEY = 'ebookbd_language_v1';

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // English is the default as requested
  const [lang, setLangState] = useState<Language>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'bn' || stored === 'en') {
        return stored;
      }
    }
    return 'en';
  });

  const setLang = useCallback((newLang: Language) => {
    setLangState(newLang);
    try {
      localStorage.setItem(STORAGE_KEY, newLang);
      document.documentElement.lang = newLang;
    } catch {}
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'bn' : 'en');
  }, [lang, setLang]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = lang === 'bn' ? (bn as unknown as TranslationDict) : en;

  const formatNumber = useCallback(
    (value: number | string, forceBengali = false): string => {
      const num = typeof value === 'string' ? parseFloat(value) : value;
      if (isNaN(num)) return String(value);

      const useBengali = forceBengali || lang === 'bn';
      if (useBengali) {
        return new Intl.NumberFormat('bn-BD').format(num);
      }
      return new Intl.NumberFormat('en-US').format(num);
    },
    [lang]
  );

  const formatDate = useCallback(
    (dateString: string): string => {
      try {
        const date = new Date(dateString);
        return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }).format(date);
      } catch {
        return dateString;
      }
    },
    [lang]
  );

  const formatFileSize = useCallback(
    (bytes: number): string => {
      if (bytes <= 0) return lang === 'bn' ? '০ বাইট' : '0 B';
      const mb = bytes / (1024 * 1024);
      if (mb < 1000) {
        const formatted = mb.toFixed(1);
        return lang === 'bn'
          ? `${formatNumber(formatted, true)} মেগাবাইট`
          : `${formatNumber(formatted)} MB`;
      }
      const gb = (mb / 1024).toFixed(2);
      return lang === 'bn'
        ? `${formatNumber(gb, true)} গিগাবাইট`
        : `${formatNumber(gb)} GB`;
    },
    [lang, formatNumber]
  );

  const value = useMemo(
    () => ({ lang, setLang, toggleLang, t, formatNumber, formatDate, formatFileSize }),
    [lang, setLang, toggleLang, t, formatNumber, formatDate, formatFileSize]
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return context;
}
