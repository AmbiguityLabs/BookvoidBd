/**
 * Shared types, theme tokens, and adaptive performance limits for the PDF reader.
 */

import type {
  NormalizedPoint,
  NormalizedRect,
  PageMark,
  PageMarkColor,
  PenStyle,
  ShapeKind,
} from '../../types';

export type ReaderTheme = 'paper' | 'sepia' | 'slate' | 'night';
export type ViewMode = 'scroll' | 'single' | 'spread';
export type FitMode = 'width' | 'page';
export type PageRotation = 0 | 90 | 180 | 270;

export type NotebookPaperStyle = 'blank' | 'ruled' | 'grid' | 'dot';

export type EditingTool =
  | 'select'
  | 'laser'
  | 'lasso'
  | 'pen'
  | 'fountain'
  | 'pencil'
  | 'marker'
  | 'crayon'
  | 'highlight'
  | 'eraser'
  | 'shape'
  | 'text'
  | 'sticky'
  | 'signature'
  | 'eyedropper';

export const PAGE_MARK_COLORS: PageMarkColor[] = ['amber', 'emerald', 'sky', 'rose'];

/** Curated 30-swatch Apple Notes & Markup Grid Palette */
export const APPLE_GRID_COLORS: string[] = [
  '#1C1C1E', '#48484A', '#8E8E93', '#C7C7CC', '#FFFFFF', '#FF3B30',
  '#FF6B6B', '#FF9500', '#FFCC00', '#FFD60A', '#34C759', '#30D158',
  '#00C7BE', '#32ADE6', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55',
  '#A2845E', '#AC8E68', '#8B5E3C', '#0F5E54', '#1E3A8A', '#7C2D12',
  '#FDE68A', '#A7F3D0', '#BAE6FD', '#FECDD3', '#DDD6FE', '#FED7AA',
];

export interface PageMarkColorToken {
  labelBn: string;
  labelEn: string;
  swatchClass: string;
  ribbonClass: string;
  tickClass: string;
  fillLight: string;
  fillDark: string;
  ringClass: string;
  defaultHex: string;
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
    defaultHex: '#FFCC00',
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
    defaultHex: '#34C759',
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
    defaultHex: '#007AFF',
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
    defaultHex: '#FF3B30',
  },
};

export function hexToMarkBucket(hex: string): PageMarkColor {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 'amber';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return 'amber';
  if (g >= r && g >= b) return g - b > 35 && r > 150 ? 'amber' : 'emerald';
  if (b >= r && b >= g) return 'sky';
  if (r > g + 55 && r > b + 45) return g > 140 ? 'amber' : 'rose';
  if (r >= b && g >= b) return 'amber';
  return 'rose';
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255, 204, 0, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0.05, Math.min(1, alpha)).toFixed(2)})`;
}

export function resolveMarkHex(mark: Pick<PageMark, 'color' | 'rect'> | null | undefined): string {
  const hex = mark?.rect?.hex;
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    return hex.toUpperCase();
  }
  const token = mark?.color ? PAGE_MARK_COLOR_TOKENS[mark.color] : PAGE_MARK_COLOR_TOKENS.amber;
  return token?.defaultHex || '#FFCC00';
}

export function isFreehandPenTool(tool: EditingTool): tool is PenStyle {
  return (
    tool === 'pen' ||
    tool === 'fountain' ||
    tool === 'pencil' ||
    tool === 'marker' ||
    tool === 'crayon'
  );
}

export function isDrawableTool(tool: EditingTool): boolean {
  return (
    isFreehandPenTool(tool) ||
    tool === 'highlight' ||
    tool === 'shape' ||
    tool === 'eraser' ||
    tool === 'lasso'
  );
}

export function isTeachingPointerTool(tool: EditingTool): boolean {
  return tool === 'laser';
}

export const TEACHER_INK_PRESETS: Array<{ hex: string; labelEn: string; labelBn: string }> = [
  { hex: '#1C1C1E', labelEn: 'Ink Black', labelBn: 'কালো কালি' },
  { hex: '#007AFF', labelEn: 'Classroom Blue', labelBn: 'নীল কালি' },
  { hex: '#FF3B30', labelEn: 'Correction Red', labelBn: 'লাল কালি' },
  { hex: '#34C759', labelEn: 'Formula Green', labelBn: 'সবুজ কালি' },
  { hex: '#FFCC00', labelEn: 'Highlight Gold', labelBn: 'সোনালি' },
];

export function fromBasePoint(pt: NormalizedPoint, rotation: PageRotation): NormalizedPoint {
  const [x, y] = pt;
  if (rotation === 90) return [Math.max(0, 1 - y), x];
  if (rotation === 180) return [Math.max(0, 1 - x), Math.max(0, 1 - y)];
  if (rotation === 270) return [y, Math.max(0, 1 - x)];
  return pt;
}

export function toBasePoint(pt: NormalizedPoint, rotation: PageRotation): NormalizedPoint {
  const [x, y] = pt;
  if (rotation === 90) return [y, Math.max(0, 1 - x)];
  if (rotation === 180) return [Math.max(0, 1 - x), Math.max(0, 1 - y)];
  if (rotation === 270) return [Math.max(0, 1 - y), x];
  return pt;
}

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

/** Ramer-Douglas-Peucker simplification keeps strokes crisp and JSONB lightweight */
export function simplifyPoints(
  pts: NormalizedPoint[],
  epsilon = 0.0018
): NormalizedPoint[] {
  if (pts.length <= 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const lenSq = dx * dx + dy * dy;

  let maxDist = 0;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    let dist: number;
    if (lenSq < 1e-10) {
      dist = Math.hypot(p[0] - first[0], p[1] - first[1]);
    } else {
      const t = Math.max(0, Math.min(1, ((p[0] - first[0]) * dx + (p[1] - first[1]) * dy) / lenSq));
      dist = Math.hypot(p[0] - (first[0] + t * dx), p[1] - (first[1] + t * dy));
    }
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPoints(pts.slice(0, index + 1), epsilon);
    const right = simplifyPoints(pts.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/** Convert normalized points (0..1) into a smooth quadratic-bezier SVG path in 0..1000 viewBox space */
export function pointsToSmoothSvgPath(pts: NormalizedPoint[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    const x = (pts[0][0] * 1000).toFixed(1);
    const y = (pts[0][1] * 1000).toFixed(1);
    return `M ${x} ${y} L ${x} ${y}`;
  }
  const scaled = pts.map(([px, py]) => [px * 1000, py * 1000] as const);
  let d = `M ${scaled[0][0].toFixed(1)} ${scaled[0][1].toFixed(1)}`;
  for (let i = 1; i < scaled.length - 1; i++) {
    const mx = ((scaled[i][0] + scaled[i + 1][0]) * 0.5).toFixed(1);
    const my = ((scaled[i][1] + scaled[i + 1][1]) * 0.5).toFixed(1);
    d += ` Q ${scaled[i][0].toFixed(1)} ${scaled[i][1].toFixed(1)} ${mx} ${my}`;
  }
  const last = scaled[scaled.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

export interface SmartShapeResult {
  shape: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

/**
 * Apple PencilKit "Draw & Hold" shape recognizer:
 * Converts rough hand-drawn lines, circles/ovals, rectangles, and triangles into clean vector geometry.
 */
export function detectSmartShape(pts: NormalizedPoint[]): SmartShapeResult | null {
  if (pts.length < 5) return null;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let pathLen = 0;

  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (i > 0) {
      pathLen += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    }
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 0.03) return null;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const endToEnd = Math.hypot(last[0] - first[0], last[1] - first[1]);

  // 1. Straight line (start-to-end distance accounts for >88% of total stroke length)
  if (endToEnd / Math.max(0.001, pathLen) > 0.88) {
    return {
      shape: 'line',
      x: minX,
      y: minY,
      w: Math.max(0.004, w),
      h: Math.max(0.004, h),
      x1: first[0],
      y1: first[1],
      x2: last[0],
      y2: last[1],
    };
  }

  // Must be roughly closed for closed shapes
  if (endToEnd > diag * 0.42 || w < 0.02 || h < 0.02) return null;

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const rx = w * 0.5;
  const ry = h * 0.5;

  // Test circularity/ellipticity via normalized radial variance
  let radErrSum = 0;
  for (const [px, py] of pts) {
    const normR = Math.hypot((px - cx) / rx, (py - cy) / ry);
    radErrSum += Math.abs(normR - 1);
  }
  const avgRadErr = radErrSum / pts.length;
  if (avgRadErr < 0.2) {
    return { shape: 'circle', x: minX, y: minY, w, h };
  }

  // Test simplified polygon vertex count for triangle vs rectangle
  const corners = simplifyPoints(pts, diag * 0.09);
  const cornerCount = corners.length;
  if (cornerCount === 4) {
    return { shape: 'triangle', x: minX, y: minY, w, h };
  }
  return { shape: 'rect', x: minX, y: minY, w, h };
}

export interface OutlineItem {
  title: string;
  pageNumber: number | null;
  level: number;
}

export interface ZoomAnchor {
  contentX: number;
  contentY: number;
  viewportX: number;
  viewportY: number;
}

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 8.0;
export const ZOOM_STEP = 0.25;
export const DOUBLE_TAP_ZOOM = 2.0;

export function getSteppedZoom(currentZoom: number, dir: 1 | -1): number {
  const step =
    currentZoom >= 4.0 || (dir === -1 && currentZoom > 4.0)
      ? 1.0
      : currentZoom >= 2.0 || (dir === -1 && currentZoom > 2.0)
        ? 0.5
        : ZOOM_STEP;
  const next = currentZoom + dir * step;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(next.toFixed(2))));
}

export const PAGE_GAP_PX = 16;
export const PROGRESS_DEBOUNCE_MS = 25000;
export const MAX_DESKTOP_PAGE_WIDTH = 880;

export interface ReaderPerfProfile {
  isLowEnd: boolean;
  maxCanvasPixels: number;
  maxCanvasSide: number;
  maxDpr: number;
  virtualOverscanPages: number;
  renderWindowPages: number;
}

let cachedPerfProfile: ReaderPerfProfile | null = null;

export function getReaderPerfProfile(): ReaderPerfProfile {
  if (cachedPerfProfile) return cachedPerfProfile;

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const mem = nav?.deviceMemory;
  const cores = nav?.hardwareConcurrency;
  const isTouch =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  const isUltraLowEnd =
    (typeof mem === 'number' && mem <= 2) ||
    (typeof cores === 'number' && cores <= 2);

  const isLowEnd =
    isUltraLowEnd ||
    (typeof mem === 'number' && mem <= 4) ||
    (typeof cores === 'number' && cores <= 4) ||
    (isTouch && (typeof mem !== 'number' || mem <= 6));

  cachedPerfProfile = isUltraLowEnd
    ? {
        isLowEnd: true,
        maxCanvasPixels: 4_200_000,
        maxCanvasSide: 2240,
        maxDpr: 1.5,
        virtualOverscanPages: 1,
        renderWindowPages: 1,
      }
    : isLowEnd
      ? {
          isLowEnd: true,
          maxCanvasPixels: 6_400_000,
          maxCanvasSide: 3072,
          maxDpr: 2,
          virtualOverscanPages: 2,
          renderWindowPages: 1,
        }
      : {
          isLowEnd: false,
          maxCanvasPixels: 14_000_000,
          maxCanvasSide: 4096,
          maxDpr: 2.5,
          virtualOverscanPages: 3,
          renderWindowPages: 2,
        };

  return cachedPerfProfile;
}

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
    barBg: 'bg-[#f8f7f4]/[0.97] text-[#1b1a17]',
    panelBg: 'bg-[#fcfbf9] text-[#1b1a17]',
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
    barBg: 'bg-[#f3ead8]/[0.97] text-[#2f2417]',
    panelBg: 'bg-[#f8f1e3] text-[#2f2417]',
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
    barBg: 'bg-[#1f242b]/[0.97] text-[#e8ecf2]',
    panelBg: 'bg-[#242a33] text-[#e8ecf2]',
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
    barBg: 'bg-[#111113]/[0.97] text-[#ececef]',
    panelBg: 'bg-[#17171a] text-[#ececef]',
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

export function buildPageFilter(theme: ReaderTheme, invertInDark: boolean): string | undefined {
  const palette = READER_THEMES[theme];
  if (palette.isDark && invertInDark) {
    return theme === 'night'
      ? 'invert(0.9) hue-rotate(180deg) contrast(0.94)'
      : 'invert(0.84) hue-rotate(180deg) contrast(0.92)';
  }
  if (theme === 'sepia') {
    return 'sepia(0.22) contrast(0.97)';
  }
  return undefined;
}

export function buildNotebookPaperCss(
  style: NotebookPaperStyle,
  isDark: boolean,
  forOverlay = false
): Record<string, string | number> {
  if (style === 'blank') return {};
  const lineColor = isDark
    ? forOverlay
      ? 'rgba(148, 163, 184, 0.22)'
      : 'rgba(148, 163, 184, 0.16)'
    : forOverlay
      ? 'rgba(59, 130, 246, 0.18)'
      : 'rgba(37, 99, 235, 0.15)';
  const marginColor = isDark ? 'rgba(248, 113, 113, 0.28)' : 'rgba(239, 68, 68, 0.26)';
  const dotColor = isDark ? 'rgba(148, 163, 184, 0.34)' : 'rgba(71, 85, 105, 0.28)';

  if (style === 'ruled') {
    return {
      backgroundImage: `linear-gradient(to right, transparent 35px, ${marginColor} 35px, ${marginColor} 36.5px, transparent 36.5px), repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, ${lineColor} 27px, ${lineColor} 28px)`,
      backgroundSize: '100% 100%, 100% 28px',
      backgroundPosition: '0 0, 0 12px',
    };
  }
  if (style === 'grid') {
    return {
      backgroundImage: `linear-gradient(to right, ${lineColor} 1px, transparent 1px), linear-gradient(to bottom, ${lineColor} 1px, transparent 1px)`,
      backgroundSize: '24px 24px',
    };
  }
  return {
    backgroundImage: `radial-gradient(circle, ${dotColor} 1.15px, transparent 1.15px)`,
    backgroundSize: '20px 20px',
  };
}

