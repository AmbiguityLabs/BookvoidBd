/**
 * Theme & Customizable Appearance Context
 * Manages light/dark/system mode, brand palettes, navigation labels, scroll-hide,
 * surface glass style, typography scale, corner roundness, motion, and Bengali digits.
 */

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import type {
  CornerStyleMode,
  FontScaleMode,
  PaletteTheme,
  SurfaceStyleMode,
} from '../types';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEYS = {
  theme: 'ebookbd_theme',
  palette: 'ebookbd_palette',
  showNavLabels: 'openshelf_show_nav_labels',
  autoHideNav: 'openshelf_auto_hide_nav',
  fontScale: 'openshelf_font_scale',
  cornerStyle: 'openshelf_corner_style',
  surfaceStyle: 'openshelf_surface_style',
  reduceMotion: 'openshelf_reduce_motion',
  bengaliDigits: 'openshelf_bengali_digits',
} as const;

const VALID_PALETTES: ReadonlySet<string> = new Set([
  'teal',
  'cobalt',
  'indigo',
  'plum',
  'crimson',
  'amber',
]);

function readLocalString(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeLocalString(key: string, value: string) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {}
}

interface ThemeContextType {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  isDark: boolean;
  toggleTheme: () => void;
  bengaliDigits: boolean;
  toggleBengaliDigits: () => void;
  palette: PaletteTheme;
  setPalette: (p: PaletteTheme) => void;
  showNavLabels: boolean;
  setShowNavLabels: (show: boolean) => void;
  autoHideNav: boolean;
  setAutoHideNav: (autoHide: boolean) => void;
  fontScale: FontScaleMode;
  setFontScale: (scale: FontScaleMode) => void;
  cornerStyle: CornerStyleMode;
  setCornerStyle: (style: CornerStyleMode) => void;
  surfaceStyle: SurfaceStyleMode;
  setSurfaceStyle: (style: SurfaceStyleMode) => void;
  reduceMotion: boolean;
  setReduceMotion: (reduce: boolean) => void;
  resetAppearance: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updatePreferences } = useAuth();

  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    const saved = readLocalString(STORAGE_KEYS.theme);
    if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
    return (user?.preferences?.theme as ThemeMode) || 'system';
  });

  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => {
    return (
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia) &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  });

  const [palette, setPaletteState] = useState<PaletteTheme>(() => {
    const saved = readLocalString(STORAGE_KEYS.palette);
    if (saved && VALID_PALETTES.has(saved)) return saved as PaletteTheme;
    const pref = user?.preferences?.palette;
    return pref && VALID_PALETTES.has(pref) ? pref : 'teal';
  });

  const [showNavLabels, setShowNavLabelsState] = useState<boolean>(() => {
    const saved = readLocalString(STORAGE_KEYS.showNavLabels);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return user?.preferences?.show_nav_labels ?? true;
  });

  const [autoHideNav, setAutoHideNavState] = useState<boolean>(() => {
    const saved = readLocalString(STORAGE_KEYS.autoHideNav);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return user?.preferences?.auto_hide_nav ?? true;
  });

  const [fontScale, setFontScaleState] = useState<FontScaleMode>(() => {
    const saved = readLocalString(STORAGE_KEYS.fontScale);
    if (saved === 'compact' || saved === 'default' || saved === 'comfortable') return saved;
    return user?.preferences?.font_scale || 'default';
  });

  const [cornerStyle, setCornerStyleState] = useState<CornerStyleMode>(() => {
    const saved = readLocalString(STORAGE_KEYS.cornerStyle);
    if (saved === 'sharp' || saved === 'balanced' || saved === 'rounded') return saved;
    return user?.preferences?.corner_style || 'balanced';
  });

  const [surfaceStyle, setSurfaceStyleState] = useState<SurfaceStyleMode>(() => {
    const saved = readLocalString(STORAGE_KEYS.surfaceStyle);
    if (saved === 'glass' || saved === 'solid') return saved;
    return user?.preferences?.surface_style || 'glass';
  });

  const [reduceMotion, setReduceMotionState] = useState<boolean>(() => {
    const saved = readLocalString(STORAGE_KEYS.reduceMotion);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return user?.preferences?.reduce_motion ?? false;
  });

  const [localBengaliDigits, setLocalBengaliDigits] = useState<boolean>(() => {
    const saved = readLocalString(STORAGE_KEYS.bengaliDigits);
    if (saved === 'false') return false;
    return true;
  });

  const bengaliDigits = user?.preferences?.bengali_digits ?? localBengaliDigits;

  // Sync user profile preferences when account loads
  useEffect(() => {
    const prefs = user?.preferences;
    if (!prefs) return;
    if (prefs.theme === 'system' || prefs.theme === 'light' || prefs.theme === 'dark') {
      setThemeModeState(prefs.theme);
      writeLocalString(STORAGE_KEYS.theme, prefs.theme);
    }
    if (prefs.palette && VALID_PALETTES.has(prefs.palette)) {
      setPaletteState(prefs.palette);
      writeLocalString(STORAGE_KEYS.palette, prefs.palette);
    }
    if (typeof prefs.show_nav_labels === 'boolean') {
      setShowNavLabelsState(prefs.show_nav_labels);
      writeLocalString(STORAGE_KEYS.showNavLabels, String(prefs.show_nav_labels));
    }
    if (typeof prefs.auto_hide_nav === 'boolean') {
      setAutoHideNavState(prefs.auto_hide_nav);
      writeLocalString(STORAGE_KEYS.autoHideNav, String(prefs.auto_hide_nav));
    }
    if (prefs.font_scale) {
      setFontScaleState(prefs.font_scale);
      writeLocalString(STORAGE_KEYS.fontScale, prefs.font_scale);
    }
    if (prefs.corner_style) {
      setCornerStyleState(prefs.corner_style);
      writeLocalString(STORAGE_KEYS.cornerStyle, prefs.corner_style);
    }
    if (prefs.surface_style) {
      setSurfaceStyleState(prefs.surface_style);
      writeLocalString(STORAGE_KEYS.surfaceStyle, prefs.surface_style);
    }
    if (typeof prefs.reduce_motion === 'boolean') {
      setReduceMotionState(prefs.reduce_motion);
      writeLocalString(STORAGE_KEYS.reduceMotion, String(prefs.reduce_motion));
    }
  }, [user?.preferences]);

  // Listen to OS dark mode changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemIsDark(e.matches);

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handler);
      return () => mediaQuery.removeEventListener('change', handler);
    } else if ((mediaQuery as any).addListener) {
      (mediaQuery as any).addListener(handler);
      return () => (mediaQuery as any).removeListener(handler);
    }
  }, []);

  const isDark = themeMode === 'system' ? systemIsDark : themeMode === 'dark';

  // Apply .dark and .light classes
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

  // Apply customizable appearance attributes cleanly on documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (palette === 'teal') root.removeAttribute('data-palette');
    else root.setAttribute('data-palette', palette);

    if (fontScale === 'default') root.removeAttribute('data-scale');
    else root.setAttribute('data-scale', fontScale);

    if (cornerStyle === 'balanced') root.removeAttribute('data-radius');
    else root.setAttribute('data-radius', cornerStyle);

    if (surfaceStyle === 'glass') root.removeAttribute('data-surface');
    else root.setAttribute('data-surface', surfaceStyle);

    if (reduceMotion) root.setAttribute('data-motion', 'reduced');
    else root.removeAttribute('data-motion');
  }, [palette, fontScale, cornerStyle, surfaceStyle, reduceMotion]);

  const setThemeMode = useCallback(
    (newMode: ThemeMode) => {
      setThemeModeState(newMode);
      writeLocalString(STORAGE_KEYS.theme, newMode);
      updatePreferences({ theme: newMode });
    },
    [updatePreferences]
  );

  const toggleTheme = useCallback(() => {
    setThemeMode(isDark ? 'light' : 'dark');
  }, [isDark, setThemeMode]);

  const setPalette = useCallback(
    (newPalette: PaletteTheme) => {
      setPaletteState(newPalette);
      writeLocalString(STORAGE_KEYS.palette, newPalette);
      updatePreferences({ palette: newPalette });
    },
    [updatePreferences]
  );

  const setShowNavLabels = useCallback(
    (show: boolean) => {
      setShowNavLabelsState(show);
      writeLocalString(STORAGE_KEYS.showNavLabels, String(show));
      updatePreferences({ show_nav_labels: show });
    },
    [updatePreferences]
  );

  const setAutoHideNav = useCallback(
    (autoHide: boolean) => {
      setAutoHideNavState(autoHide);
      writeLocalString(STORAGE_KEYS.autoHideNav, String(autoHide));
      updatePreferences({ auto_hide_nav: autoHide });
    },
    [updatePreferences]
  );

  const setFontScale = useCallback(
    (scale: FontScaleMode) => {
      setFontScaleState(scale);
      writeLocalString(STORAGE_KEYS.fontScale, scale);
      updatePreferences({ font_scale: scale });
    },
    [updatePreferences]
  );

  const setCornerStyle = useCallback(
    (style: CornerStyleMode) => {
      setCornerStyleState(style);
      writeLocalString(STORAGE_KEYS.cornerStyle, style);
      updatePreferences({ corner_style: style });
    },
    [updatePreferences]
  );

  const setSurfaceStyle = useCallback(
    (style: SurfaceStyleMode) => {
      setSurfaceStyleState(style);
      writeLocalString(STORAGE_KEYS.surfaceStyle, style);
      updatePreferences({ surface_style: style });
    },
    [updatePreferences]
  );

  const setReduceMotion = useCallback(
    (reduce: boolean) => {
      setReduceMotionState(reduce);
      writeLocalString(STORAGE_KEYS.reduceMotion, String(reduce));
      updatePreferences({ reduce_motion: reduce });
    },
    [updatePreferences]
  );

  const toggleBengaliDigits = useCallback(() => {
    const next = !bengaliDigits;
    setLocalBengaliDigits(next);
    writeLocalString(STORAGE_KEYS.bengaliDigits, String(next));
    updatePreferences({ bengali_digits: next });
  }, [bengaliDigits, updatePreferences]);

  const resetAppearance = useCallback(() => {
    setThemeModeState('system');
    setPaletteState('teal');
    setShowNavLabelsState(true);
    setAutoHideNavState(true);
    setFontScaleState('default');
    setCornerStyleState('balanced');
    setSurfaceStyleState('glass');
    setReduceMotionState(false);

    writeLocalString(STORAGE_KEYS.theme, 'system');
    writeLocalString(STORAGE_KEYS.palette, 'teal');
    writeLocalString(STORAGE_KEYS.showNavLabels, 'true');
    writeLocalString(STORAGE_KEYS.autoHideNav, 'true');
    writeLocalString(STORAGE_KEYS.fontScale, 'default');
    writeLocalString(STORAGE_KEYS.cornerStyle, 'balanced');
    writeLocalString(STORAGE_KEYS.surfaceStyle, 'glass');
    writeLocalString(STORAGE_KEYS.reduceMotion, 'false');

    updatePreferences({
      theme: 'system',
      palette: 'teal',
      show_nav_labels: true,
      auto_hide_nav: true,
      font_scale: 'default',
      corner_style: 'balanced',
      surface_style: 'glass',
      reduce_motion: false,
    });
  }, [updatePreferences]);

  const value = useMemo(
    () => ({
      themeMode,
      setThemeMode,
      isDark,
      toggleTheme,
      bengaliDigits,
      toggleBengaliDigits,
      palette,
      setPalette,
      showNavLabels,
      setShowNavLabels,
      autoHideNav,
      setAutoHideNav,
      fontScale,
      setFontScale,
      cornerStyle,
      setCornerStyle,
      surfaceStyle,
      setSurfaceStyle,
      reduceMotion,
      setReduceMotion,
      resetAppearance,
    }),
    [
      themeMode,
      setThemeMode,
      isDark,
      toggleTheme,
      bengaliDigits,
      toggleBengaliDigits,
      palette,
      setPalette,
      showNavLabels,
      setShowNavLabels,
      autoHideNav,
      setAutoHideNav,
      fontScale,
      setFontScale,
      cornerStyle,
      setCornerStyle,
      surfaceStyle,
      setSurfaceStyle,
      reduceMotion,
      setReduceMotion,
      resetAppearance,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
