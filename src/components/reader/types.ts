/**
 * Shared types, theme tokens, and rendering constants for the native-grade PDF reader.
 */

import type { NormalizedRect, PageMarkColor } from '../../types';

export type ReaderTheme = 'paper' | 'sepia' | 'slate' | 'night';
export type ViewMode = 'scroll' | 'single' | 'spread';
export type FitMode = 'width' | 'page';
export type PageRotation = 0 | 90 | 180 | 270;

export const PAGE_MARK_COLORS: PageMarkColor[] = ['amber', 'emerald', 'sky', 'rose'];

export interface PageMarkColorToken {
  labelBn: string;
  labelEn: string;
  swatchClass: string;
  ribbonClass: string;
  tickClass: string;
  fillLight: string;
  fillDark: string;
  ringClass: string;
}

export const PAGE_MARK_COLOR_TOKENS: Record<PageMarkColor, PageMarkColorToken> = {
  amber: {
    labelBn: 'সোনালি',
    labelEn: 'Amber',
    swatchClass: 'bg-amber-400',
    ribbonClass: 'bg-amber-500 text-white border-amber-600/40',
    tickClass: 'bg-amber-500',
    fillLight: 'rgba(251, 191, 36, 0.34)',
    fillDark: 'rgba(251, 191, 36, 0.26)',
    ringClass: 'ring-amber-500 border-amber-500',
  },
  emerald: {
    labelBn: 'সবুজ',
    labelEn: 'Emerald',
    swatchClass: 'bg-emerald-500',
    ribbonClass: 'bg-emerald-600 text-white border-emerald-700/40',
    tickClass: 'bg-emerald-500',
    fillLight: 'rgba(52, 211, 153, 0.30)',
    fillDark: 'rgba(52, 211, 153, 0.24)',
    ringClass: 'ring-emerald-500 border-emerald-500',
  },
  sky: {
    labelBn: 'আকাশি',
    labelEn: 'Sky',
    swatchClass: 'bg-sky-500',
    ribbonClass: 'bg-sky-600 text-white border-sky-700/40',
    tickClass: 'bg-sky-500',
    fillLight: 'rgba(56, 189, 248, 0.30)',
    fillDark: 'rgba(56, 189, 248, 0.24)',
    ringClass: 'ring-sky-500 border-sky-500',
  },
  rose: {
    labelBn: 'গোলাপি',
    labelEn: 'Rose',
    swatchClass: 'bg-rose-500',
    ribbonClass: 'bg-rose-600 text-white border-rose-700/40',
    tickClass: 'bg-rose-500',
    fillLight: 'rgba(251, 113, 133, 0.30)',
    fillDark: 'rgba(251, 113, 133, 0.24)',
    ringClass: 'ring-rose-500 border-rose-500',
  },
};

/** Transform an unrotated (rotation=0) normalized rect into rotated page display coords */
export function fromBaseRect(rect: NormalizedRect, rotation: PageRotation): NormalizedRect {
  const { x, y, w, h } = rect;
  if (rotation === 90) {
    return { x: Math.max(0, 1 - (y + h)), y: x, w: h, h: w };
  }
  if (rotation === 180) {
    return { x: Math.max(0, 1 - (x + w)), y: Math.max(0, 1 - (y + h)), w, h };
  }
  if (rotation === 270) {
    return { x: y, y: Math.max(0, 1 - (x + w)), w: h, h: w };
  }
  return rect;
}

/** Transform a rotated display normalized rect back into unrotated (rotation=0) base page coords */
export function toBaseRect(viewRect: NormalizedRect, rotation: PageRotation): NormalizedRect {
  const { x, y, w, h } = viewRect;
  if (rotation === 90) {
    return { x: y, y: Math.max(0, 1 - (x + w)), w: h, h: w };
  }
  if (rotation === 180) {
    return { x: Math.max(0, 1 - (x + w)), y: Math.max(0, 1 - (y + h)), w, h };
  }
  if (rotation === 270) {
    return { x: Math.max(0, 1 - (y + h)), y: x, w: h, h: w };
  }
  return viewRect;
}

export interface OutlineItem {
  title: string;
  pageNumber: number | null;
  level: number;
}

export interface ZoomAnchor {
  /** Horizontal coordinate inside the unscaled stage content at zoom start */
  contentX: number;
  /** Vertical coordinate inside the unscaled stage content at zoom start */
  contentY: number;
  /** Target horizontal coordinate inside the scroll container viewport after zoom */
  viewportX: number;
  /** Target vertical coordinate inside the scroll container viewport after zoom */
  viewportY: number;
}

export const MIN_ZOOM = 0.75;
export const MAX_ZOOM = 3.0;
export const ZOOM_STEP = 0.25;
export const DOUBLE_TAP_ZOOM = 2.0;

export const PAGE_GAP_PX = 16;
export const VIRTUAL_OVERSCAN_PAGES = 3; // DOM slots mounted above/below viewport
export const RENDER_WINDOW_PAGES = 2;    // Canvases kept rasterized around visible range
export const PROGRESS_DEBOUNCE_MS = 25000;

/**
 * Mobile GPU safety limits:
 * Android/iOS browsers silently corrupt or drop canvases above ~16.7M pixels (4096×4096).
 * 12M px / 3600px side preserves full native 3x DPR on phones at 100%–200% while never crashing at 300%.
 */
export const MAX_CANVAS_PIXELS = 12_000_000;
export const MAX_CANVAS_SIDE = 3600;
export const MAX_DESKTOP_PAGE_WIDTH = 880;

export interface ThemePalette {
  bg: string;
  pageBg: string;
  barBg: string;
  panelBg: string;
  ink: string;
  muted: string;
  border: string;
  hoverBg: string;
  swatch: string;
  swatchRing: string;
  isDark: boolean;
  labelBn: string;
  labelEn: string;
}

export const READER_THEMES: Record<ReaderTheme, ThemePalette> = {
  paper: {
    bg: 'bg-[#ebe9e4]',
    pageBg: 'bg-white border-black/10',
    barBg: 'bg-[#f8f7f4]/92 text-[#1b1a17]',
    panelBg: 'bg-[#fcfbf9]/96 text-[#1b1a17]',
    ink: 'text-[#1b1a17]',
    muted: 'text-[#625e56]',
    border: 'border-black/10',
    hoverBg: 'hover:bg-black/6 active:bg-black/10',
    swatch: 'bg-[#ffffff]',
    swatchRing: 'border-black/20',
    isDark: false,
    labelBn: 'কাগজ',
    labelEn: 'Paper',
  },
  sepia: {
    bg: 'bg-[#e8decb]',
    pageBg: 'bg-[#f7f0e2] border-[#6b5335]/15',
    barBg: 'bg-[#f3ead8]/94 text-[#2f2417]',
    panelBg: 'bg-[#f8f1e3]/96 text-[#2f2417]',
    ink: 'text-[#2f2417]',
    muted: 'text-[#6d583e]',
    border: 'border-[#5c4529]/15',
    hoverBg: 'hover:bg-[#5c4529]/8 active:bg-[#5c4529]/14',
    swatch: 'bg-[#f4e8d1]',
    swatchRing: 'border-[#7a5d3b]/30',
    isDark: false,
    labelBn: 'সেপিয়া',
    labelEn: 'Sepia',
  },
  slate: {
    bg: 'bg-[#1c2026]',
    pageBg: 'bg-[#252a32] border-white/10',
    barBg: 'bg-[#1f242b]/92 text-[#e8ecf2]',
    panelBg: 'bg-[#242a33]/96 text-[#e8ecf2]',
    ink: 'text-[#e8ecf2]',
    muted: 'text-[#9aa4b2]',
    border: 'border-white/10',
    hoverBg: 'hover:bg-white/8 active:bg-white/14',
    swatch: 'bg-[#252a32]',
    swatchRing: 'border-white/25',
    isDark: true,
    labelBn: 'স্লেট',
    labelEn: 'Slate',
  },
  night: {
    bg: 'bg-[#0b0b0c]',
    pageBg: 'bg-[#141416] border-white/10',
    barBg: 'bg-[#111113]/92 text-[#ececef]',
    panelBg: 'bg-[#17171a]/96 text-[#ececef]',
    ink: 'text-[#ececef]',
    muted: 'text-[#8e8e98]',
    border: 'border-white/10',
    hoverBg: 'hover:bg-white/8 active:bg-white/14',
    swatch: 'bg-[#111113]',
    swatchRing: 'border-white/25',
    isDark: true,
    labelBn: 'রাত',
    labelEn: 'Night',
  },
};

export function readSavedReaderTheme(): ReaderTheme {
  try {
    const saved = localStorage.getItem('ebookbd_reader_theme');
    if (saved === 'paper' || saved === 'sepia' || saved === 'slate' || saved === 'night') {
      return saved;
    }
    return document.documentElement.classList.contains('dark') ? 'night' : 'paper';
  } catch {
    return 'paper';
  }
}

export function buildPageFilter(
  theme: ReaderTheme,
  invertInDark: boolean,
  brightness: number
): string | undefined {
  const palette = READER_THEMES[theme];
  const parts: string[] = [];
  if (palette.isDark && invertInDark) {
    parts.push(
      theme === 'night'
        ? 'invert(0.9) hue-rotate(180deg) contrast(0.94)'
        : 'invert(0.84) hue-rotate(180deg) contrast(0.92)'
    );
  } else if (theme === 'sepia') {
    parts.push('sepia(0.22) contrast(0.97)');
  }
  if (brightness < 0.995) {
    parts.push(`brightness(${brightness.toFixed(2)})`);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}
