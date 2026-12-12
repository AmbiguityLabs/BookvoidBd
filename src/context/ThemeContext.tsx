/**
 * Theme & Localization Display Context
 * Manages light/dark/system mode, Bengali digits setting, and brand color palette
 */

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import type { PaletteTheme } from '../types';

export type ThemeMode = 'system' | 'light' | 'dark';

interface ThemeContextType {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  isDark: boolean;
  toggleTheme: () => void;
  bengaliDigits: boolean;
  toggleBengaliDigits: () => void;
  palette: PaletteTheme;
  setPalette: (p: PaletteTheme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updatePreferences } = useAuth();

  // Selected mode: 'system' | 'light' | 'dark'
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('ebookbd_theme');
      if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
    }
    return (user?.preferences?.theme as ThemeMode) || 'system';
  });

  // Track system preference dynamically
  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Default palette to OpenShelf master brand ('teal')
  const [palette, setPaletteState] = useState<PaletteTheme>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('ebookbd_palette');
      if (saved === 'teal' || saved === 'indigo' || saved === 'crimson' || saved === 'amber') return saved as PaletteTheme;
    }
    return user?.preferences?.palette || 'teal';
  });

  const bengaliDigits = user?.preferences?.bengali_digits ?? true;

  // Sync state with user profile preferences when loaded
  useEffect(() => {
    if (user?.preferences?.theme) {
      setThemeModeState(user.preferences.theme as ThemeMode);
      try { localStorage.setItem('ebookbd_theme', user.preferences.theme); } catch {}
    }
    if (user?.preferences?.palette) {
      setPaletteState(user.preferences.palette);
      try { localStorage.setItem('ebookbd_palette', user.preferences.palette); } catch {}
    }
  }, [user?.preferences?.theme, user?.preferences?.palette]);

  // Listen to OS dark mode changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => {
      setSystemIsDark(e.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handler);
      return () => mediaQuery.removeEventListener('change', handler);
    } else if ((mediaQuery as any).addListener) {
      (mediaQuery as any).addListener(handler);
      return () => (mediaQuery as any).removeListener(handler);
    }
  }, []);

  // Compute active dark state
  const isDark = themeMode === 'system' ? systemIsDark : themeMode === 'dark';

  // Apply .dark and .light classes to documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
  }, [isDark]);

  // Apply palette attribute
  useEffect(() => {
    const root = document.documentElement;
    if (palette === 'teal') {
      root.removeAttribute('data-palette');
    } else {
      root.setAttribute('data-palette', palette);
    }
  }, [palette]);

  const setThemeMode = useCallback((newMode: ThemeMode) => {
    setThemeModeState(newMode);
    try { localStorage.setItem('ebookbd_theme', newMode); } catch {}
    updatePreferences({ theme: newMode });
  }, [updatePreferences]);

  const toggleTheme = useCallback(() => {
    const nextMode: ThemeMode = isDark ? 'light' : 'dark';
    setThemeMode(nextMode);
  }, [isDark, setThemeMode]);

  const setPalette = useCallback((newPalette: PaletteTheme) => {
    setPaletteState(newPalette);
    try { localStorage.setItem('ebookbd_palette', newPalette); } catch {}
    const root = document.documentElement;
    if (newPalette === 'teal') {
      root.removeAttribute('data-palette');
    } else {
      root.setAttribute('data-palette', newPalette);
    }
    updatePreferences({ palette: newPalette });
  }, [updatePreferences]);

  const toggleBengaliDigits = useCallback(() => {
    updatePreferences({ bengali_digits: !bengaliDigits });
  }, [bengaliDigits, updatePreferences]);

  const value = useMemo(
    () => ({ themeMode, setThemeMode, isDark, toggleTheme, bengaliDigits, toggleBengaliDigits, palette, setPalette }),
    [themeMode, setThemeMode, isDark, toggleTheme, bengaliDigits, toggleBengaliDigits, palette, setPalette]
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
