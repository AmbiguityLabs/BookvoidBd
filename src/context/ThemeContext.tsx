/**
 * Theme & Localization Display Context
 * Manages light/dark mode, Bengali digits setting, and brand color palette
 */

import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import type { PaletteTheme } from '../types';

interface ThemeContextType {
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
  
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (user?.preferences?.theme) {
      return user.preferences.theme === 'dark';
    }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [palette, setPaletteState] = useState<PaletteTheme>(() => {
    return user?.preferences?.palette || 'indigo';
  });

  const bengaliDigits = user?.preferences?.bengali_digits ?? true;

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  useEffect(() => {
    if (palette === 'indigo') {
      document.documentElement.removeAttribute('data-palette');
    } else {
      document.documentElement.setAttribute('data-palette', palette);
    }
  }, [palette]);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    updatePreferences({ theme: next ? 'dark' : 'light' });
  };

  const setPalette = (newPalette: PaletteTheme) => {
    setPaletteState(newPalette);
    updatePreferences({ palette: newPalette });
  };

  const toggleBengaliDigits = () => {
    updatePreferences({ bengali_digits: !bengaliDigits });
  };

  return (
    <ThemeContext.Provider
      value={{
        isDark,
        toggleTheme,
        bengaliDigits,
        toggleBengaliDigits,
        palette,
        setPalette,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
