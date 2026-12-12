/**
 * Companion Teacher Notebook Board synced to each textbook page.
 * Renders Ruled / Grid / Dot / Blank notebook paper and stores strokes,
 * formulas, and typed lesson notes in `page_marks` with `rect.surface = 'notebook'`.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignJustify,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Feather,
  Grid3x3,
  Highlighter,
  PenTool,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type {
  NormalizedPoint,
  NormalizedRect,
  PageMark,
  PenStyle,
} from '../../types';
import {
  computeEraseStep,
  diffMarksForCommit,
  type EraseBatchDiff,
} from './eraserGeometry';
import {
  TEACHER_INK_PRESETS,
  buildNotebookPaperCss,
  hexToRgba,
  pointsToSmoothSvgPath,
  resolveMarkHex,
  simplifyPoints,
  type NotebookPaperStyle,
  type ThemePalette,
} from './types';

interface TeacherNotebookSheetProps {
  open: boolean;
  currentPage: number;
  numPages: number;
  notebookMarksByPage: Record<number, PageMark[]>;
  paperStyle: NotebookPaperStyle;
  activeHex: string;
  activeStrokeW: number;
  canUndo: boolean;
  canRedo: boolean;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  formatNumber: (n: number) => string;
  onChangePaperStyle: (style: NotebookPaperStyle) => void;
  onChangeHex: (hex: string) => void;
  onGoToPage: (pageNum: number) => void;
  onCreateNotebookMark: (pageNum: number, rect: NormalizedRect) => void;
  onSelectMark: (mark: PageMark) => void;
  onDeleteMark: (mark: PageMark) => void;
  onCommitEraseBatch: (pageNum: number, diff: EraseBatchDiff) => void;
  onClearPageNotebook: (pageNum: number, marks: PageMark[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClose: () => void;
  desktopTopOffsetPx?: number;
}

type NotebookTool = 'pen' | 'fountain' | 'marker' | 'eraser';

function getNotebookStrokeProps(
  pen: PenStyle,
  colorHex: string,
  opacity: number,
  strokeW: number,
  isDark: boolean
) {
  const sw = Math.max(1.8, strokeW * (pen === 'marker' ? 4.4 : 2.15));
  if (pen === 'marker') {
    return {
      stroke: colorHex,
      strokeOpacity: Math.min(0.45, opacity * 0.42),
      strokeWidth: sw,
      strokeLinecap: 'square' as const,
      strokeLinejoin: 'round' as const,
      style: { mixBlendMode: isDark ? ('screen' as const) : ('multiply' as const) },
    };
  }
  return {
    stroke: colorHex,
    strokeOpacity: opacity,
    strokeWidth: pen === 'fountain' ? sw * 1.18 : sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
}

export const TeacherNotebookSheet: React.FC<TeacherNotebookSheetProps> = ({
  open,
  currentPage,
  numPages,
  notebookMarksByPage,
  paperStyle,
  activeHex,
  activeStrokeW,
  canUndo,
  canRedo,
  lang,
  palette,
  formatNumber,
  onChangePaperStyle,
  onChangeHex,
  onGoToPage,
  onCreateNotebookMark,
  onSelectMark,
  onDeleteMark,
  onCommitEraseBatch,
  onClearPageNotebook,
  onUndo,
  onRedo,
  onClose,
  desktopTopOffsetPx = 52,
}) => {
  const [nbTool, setNbTool] = useState<NotebookTool>('pen');
  const [noteInputOpen, setNoteInputOpen] = useState<boolean>(false);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [followBookPage, setFollowBookPage] = useState<boolean>(true);
  const [sheetPage, setSheetPage] = useState<number>(currentPage);

  useEffect(() => {
    if (followBookPage) {
      setSheetPage(currentPage);
    }
  }, [currentPage, followBookPage]);

  const activePage = followBookPage ? currentPage : Math.max(1, Math.min(numPages || 1, sheetPage));
  const pageMarks = notebookMarksByPage[activePage] || [];

  const boardRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const strokePtsRef = useRef<NormalizedPoint[]>([]);
  const [draftPts, setDraftPts] = useState<NormalizedPoint[] | null>(null);
  const [eraserPreview, setEraserPreview] = useState<PageMark[] | null>(null);
  const [eraserCursor, setEraserCursor] = useState<NormalizedPoint | null>(null);

  const eraserSessionRef = useRef<{
    pointerId: number;
    originalMarks: PageMark[];
    workingMarks: PageMark[];
    lastPt: NormalizedPoint;
    changed: boolean;
  } | null>(null);

  useEffect(() => {
    strokePtsRef.current = [];
    setDraftPts(null);
    setEraserPreview(null);
    setEraserCursor(null);
    activePointerRef.current = null;
    eraserSessionRef.current = null;
  }, [activePage, open]);

  const normalizeBoardPoint = useCallback((clientX: number, clientY: number): NormalizedPoint => {
    const el = boardRef.current;
    if (!el) return [0.5, 0.5];
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
    const y = Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height)));
    return [x, y];
  }, []);

  if (!open) return null;

  const effectiveHex =
    palette.isDark && activeHex.toUpperCase() === '#1C1C1E'
      ? '#F4F4F5'
      : !palette.isDark && activeHex.toUpperCase() === '#FFFFFF'
        ? '#1C1C1E'
        : activeHex;

  const visibleMarks = eraserPreview ?? pageMarks;
  const effectivePaper: NotebookPaperStyle = paperStyle === 'blank' ? 'ruled' : paperStyle;
  const paperBgCss = buildNotebookPaperCss(paperStyle === 'blank' ? 'blank' : effectivePaper, palette.isDark);
  const railBg = palette.isDark ? 'bg-white/[0.08]' : 'bg-black/[0.05]';
  const activeSeg = palette.isDark ? 'bg-white/[0.16] text-white shadow-xs' : 'bg-white text-[#1b1a17] shadow-xs';
  const eraserRadiusPx = Math.max(10, activeStrokeW * 3.2);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const pt = normalizeBoardPoint(e.clientX, e.clientY);
    activePointerRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    if (nbTool === 'eraser') {
      const rect = boardRef.current?.getBoundingClientRect();
      const bw = rect?.width || 380;
      const bh = rect?.height || 420;
      const res = computeEraseStep(pageMarks, pt, pt, eraserRadiusPx, bw, bh, 0);
      eraserSessionRef.current = {
        pointerId: e.pointerId,
        originalMarks: pageMarks,
        workingMarks: res.nextMarks,
        lastPt: pt,
        changed: res.changed,
      };
      setEraserCursor(pt);
      if (res.changed) setEraserPreview(res.nextMarks);
      return;
    }

    strokePtsRef.current = [pt];
    setDraftPts([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    const pt = normalizeBoardPoint(e.clientX, e.clientY);

    if (nbTool === 'eraser') {
      setEraserCursor(pt);
      const session = eraserSessionRef.current;
      const rect = boardRef.current?.getBoundingClientRect();
      const bw = rect?.width || 380;
      const bh = rect?.height || 420;
      if (session && session.pointerId === e.pointerId) {
        const res = computeEraseStep(
          session.workingMarks,
          session.lastPt,
          pt,
          eraserRadiusPx,
          bw,
          bh,
          0
        );
        session.lastPt = pt;
        if (res.changed) {
          session.workingMarks = res.nextMarks;
          session.changed = true;
          setEraserPreview(res.nextMarks);
        }
      }
      return;
    }

    const prev = strokePtsRef.current;
    const last = prev[prev.length - 1];
    if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.003) {
      const next = [...prev, pt];
      strokePtsRef.current = next;
      setDraftPts(next);
    }
  };

  const finishStroke = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (activePointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    activePointerRef.current = null;

    if (nbTool === 'eraser') {
      const session = eraserSessionRef.current;
      eraserSessionRef.current = null;
      setEraserCursor(null);
      if (!cancelled && session && session.changed) {
        const diff = diffMarksForCommit(activePage, session.originalMarks, session.workingMarks);
        if (diff.deleted.length > 0 || diff.updated.length > 0 || diff.created.length > 0) {
          onCommitEraseBatch(activePage, diff);
        }
      }
      setEraserPreview(null);
      return;
    }

    if (!cancelled && strokePtsRef.current.length >= 2) {
      const simplified = simplifyPoints(strokePtsRef.current, 0.0018);
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const [bx, by] of simplified) {
        if (bx < minX) minX = bx;
        if (by < minY) minY = by;
        if (bx > maxX) maxX = bx;
        if (by > maxY) maxY = by;
      }
      onCreateNotebookMark(activePage, {
        x: minX,
        y: minY,
        w: Math.max(0.01, maxX - minX),
        h: Math.max(0.01, maxY - minY),
        v: 2,
        kind: 'stroke',
        surface: 'notebook',
        pen: nbTool,
        hex: effectiveHex,
        opacity: nbTool === 'marker' ? 0.45 : 1,
        strokeW: activeStrokeW,
        points: simplified,
      });
    }

    strokePtsRef.current = [];
    setDraftPts(null);
  };

  const handleAddTypedNote = (e: React.FormEvent) => {
    e.preventDefault();
    const text = noteDraft.trim();
    if (!text) return;
    const textCount = pageMarks.filter((m) => m.rect?.kind === 'text').length;
    const yOffset = Math.min(0.8, 0.06 + (textCount % 6) * 0.12);
    onCreateNotebookMark(activePage, {
      x: 0.1,
      y: yOffset,
      w: 0.8,
      h: 0.09,
      v: 2,
      kind: 'text',
      surface: 'notebook',
      hex: effectiveHex,
      opacity: 1,
      fontSize: 15,
      text,
    });
    setNoteDraft('');
    setNoteInputOpen(false);
  };

  const paperOptions: Array<{ id: NotebookPaperStyle; labelEn: string; labelBn: string; Icon: React.FC<{ className?: string }> }> = [
    { id: 'ruled', labelEn: 'Ruled', labelBn: 'রুল', Icon: AlignJustify },
    { id: 'grid', labelEn: 'Grid', labelBn: 'গ্রিড', Icon: Grid3x3 },
    { id: 'dot', labelEn: 'Dots', labelBn: 'ডট', Icon: BookOpen },
    { id: 'blank', labelEn: 'Blank', labelBn: 'সাদা', Icon: Square },
  ];

  return (
    <aside
      data-no-ptr="true"
      aria-label={lang === 'bn' ? 'শিক্ষকের নোটবুক' : "Teacher's Notebook"}
      style={{ '--nb-top': `${desktopTopOffsetPx}px` } as React.CSSProperties}
      className={`w-full h-[46dvh] md:h-full md:w-[375px] lg:w-[420px] md:pt-[var(--nb-top)] shrink-0 border-t md:border-t-0 md:border-l flex flex-col z-20 ${palette.panelBg} ${palette.border}`}
    >
      {/* Notebook Top Header */}
      <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${palette.border}`}>
        <div className="flex items-center gap-1.5 min-w-0">
          <BookOpen className="w-4 h-4 text-[var(--brand)] shrink-0" />
          <span className="text-xs font-display font-bold truncate">
            {lang === 'bn' ? 'শিক্ষকের নোটবুক' : 'Class Notebook'}
          </span>
          <div className={`ml-1 inline-flex items-center rounded-lg p-0.5 text-[11px] font-mono tabular-nums ${railBg}`}>
            <button
              type="button"
              disabled={activePage <= 1}
              onClick={() => {
                const next = Math.max(1, activePage - 1);
                setFollowBookPage(false);
                setSheetPage(next);
                onGoToPage(next);
              }}
              aria-label={lang === 'bn' ? 'আগের পৃষ্ঠা' : 'Prev page'}
              className="w-6 h-6 rounded-md inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFollowBookPage((v) => !v)}
              title={
                followBookPage
                  ? lang === 'bn'
                    ? 'বইয়ের পৃষ্ঠার সাথে যুক্ত'
                    : 'Synced to book page'
                  : lang === 'bn'
                    ? 'স্বাধীন নোটবুক পৃষ্ঠা (সিঙ্ক করতে ট্যাপ)'
                    : 'Tap to sync with book page'
              }
              className={`px-1.5 h-6 rounded-md font-semibold cursor-pointer ${
                followBookPage ? 'text-[var(--brand)]' : ''
              }`}
            >
              {lang === 'bn' ? `পৃ. ${formatNumber(activePage)}` : `P.${formatNumber(activePage)}`}
            </button>
            <button
              type="button"
              disabled={activePage >= numPages}
              onClick={() => {
                const next = Math.min(numPages, activePage + 1);
                setFollowBookPage(false);
                setSheetPage(next);
                onGoToPage(next);
              }}
              aria-label={lang === 'bn' ? 'পরের পৃষ্ঠা' : 'Next page'}
              className="w-6 h-6 rounded-md inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label={lang === 'bn' ? 'পূর্বাবস্থায়' : 'Undo'}
            className={`w-7 h-7 rounded-md inline-flex items-center justify-center disabled:opacity-30 cursor-pointer ${palette.hoverBg}`}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label={lang === 'bn' ? 'পুনরায়' : 'Redo'}
            className={`w-7 h-7 rounded-md inline-flex items-center justify-center disabled:opacity-30 cursor-pointer ${palette.hoverBg}`}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'নোটবুক বন্ধ করুন' : 'Close notebook'}
            className={`w-7 h-7 rounded-md inline-flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Notebook Tool Dock: Pen / Fountain / Marker / Eraser + Quick Teacher Inks + Paper Style */}
      <div className={`px-2.5 py-1.5 border-b flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar ${palette.border}`}>
        <div className={`inline-flex items-center gap-0.5 p-0.5 rounded-lg shrink-0 ${railBg}`}>
          {(
            [
              { id: 'pen', label: lang === 'bn' ? 'কলম' : 'Pen', Icon: PenTool },
              { id: 'fountain', label: lang === 'bn' ? 'ঝর্ণা' : 'Fountain', Icon: Feather },
              { id: 'marker', label: lang === 'bn' ? 'হাইলাইট' : 'Marker', Icon: Highlighter },
              { id: 'eraser', label: lang === 'bn' ? 'ইরেজার' : 'Eraser', Icon: Eraser },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setNbTool(id)}
              title={label}
              aria-label={label}
              aria-pressed={nbTool === id}
              className={`w-7 h-7 rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
                nbTool === id ? activeSeg : `${palette.muted} ${palette.hoverBg}`
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => setNoteInputOpen((v) => !v)}
            title={lang === 'bn' ? 'সূত্র / নোট লিখুন' : 'Type formula or note'}
            aria-label={lang === 'bn' ? 'সূত্র / নোট লিখুন' : 'Type formula or note'}
            aria-pressed={noteInputOpen}
            className={`w-7 h-7 rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
              noteInputOpen ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : `${palette.muted} ${palette.hoverBg}`
            }`}
          >
            <Type className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Teacher Chalk/Ink Quick Swatches */}
        <div className="inline-flex items-center gap-1 shrink-0">
          {TEACHER_INK_PRESETS.slice(0, 4).map((swatch) => {
            const swatchHex =
              palette.isDark && swatch.hex === '#1C1C1E' ? '#F4F4F5' : swatch.hex;
            const active = effectiveHex.toUpperCase() === swatchHex.toUpperCase();
            return (
              <button
                key={swatch.hex}
                type="button"
                onClick={() => {
                  onChangeHex(swatch.hex);
                  if (nbTool === 'eraser') setNbTool('pen');
                }}
                aria-label={lang === 'bn' ? swatch.labelBn : swatch.labelEn}
                title={lang === 'bn' ? swatch.labelBn : swatch.labelEn}
                className="w-6 h-6 rounded-full inline-flex items-center justify-center cursor-pointer"
              >
                <span
                  className={`w-4 h-4 rounded-full border border-black/20 transition-transform ${
                    active ? 'ring-2 ring-[var(--brand)] ring-offset-1 scale-110' : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: swatchHex }}
                />
              </button>
            );
          })}
        </div>

        {/* Paper Ruling Switcher + Clear Page */}
        <div className="inline-flex items-center gap-1 shrink-0">
          <div className={`inline-flex items-center gap-0.5 p-0.5 rounded-lg ${railBg}`}>
            {paperOptions.map(({ id, labelBn, labelEn, Icon }) => {
              const active = (paperStyle === 'blank' ? 'blank' : paperStyle) === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangePaperStyle(id)}
                  title={lang === 'bn' ? labelBn : labelEn}
                  aria-label={lang === 'bn' ? labelBn : labelEn}
                  aria-pressed={active}
                  className={`w-6 h-6 rounded-md inline-flex items-center justify-center cursor-pointer ${
                    active ? activeSeg : `${palette.muted} ${palette.hoverBg}`
                  }`}
                >
                  <Icon className="w-3 h-3" />
                </button>
              );
            })}
          </div>

          {pageMarks.length > 0 && (
            <button
              type="button"
              onClick={() => onClearPageNotebook(activePage, pageMarks)}
              title={lang === 'bn' ? 'এই পৃষ্ঠার নোট মুছুন' : 'Clear page notes'}
              aria-label={lang === 'bn' ? 'এই পৃষ্ঠার নোট মুছুন' : 'Clear page notes'}
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Formula / Definition Text Input */}
      {noteInputOpen && (
        <form
          onSubmit={handleAddTypedNote}
          className={`px-3 py-2 border-b flex items-center gap-1.5 ${palette.border}`}
        >
          <input
            type="text"
            autoFocus
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            maxLength={400}
            placeholder={lang === 'bn' ? 'সূত্র, সংজ্ঞা বা পয়েন্ট লিখুন...' : 'Write formula, key term, or step...'}
            className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border bg-transparent text-xs focus:outline-hidden focus:border-[var(--brand)] ${palette.border}`}
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer shrink-0"
          >
            {lang === 'bn' ? 'যোগ' : 'Add'}
          </button>
        </form>
      )}

      {/* Interactive Ruled / Grid / Dot Scratchpad Canvas */}
      <div
        ref={boardRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishStroke(e, false)}
        onPointerCancel={(e) => finishStroke(e, true)}
        onPointerLeave={() => setEraserCursor(null)}
        className={`relative flex-1 min-h-0 overflow-hidden select-none ${
          nbTool === 'eraser' ? 'cursor-none' : 'cursor-crosshair'
        }`}
        style={{
          ...paperBgCss,
          touchAction: 'none',
        }}
      >
        {visibleMarks.length === 0 && !draftPts && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center px-6 text-center opacity-55">
            <p className="text-xs font-medium">
              {lang === 'bn'
                ? `পৃষ্ঠা ${formatNumber(activePage)}-এর জন্য এখানে লিখুন বা সমাধান করুন`
                : `Write worked steps or formulas for Page ${formatNumber(activePage)}`}
            </p>
          </div>
        )}

        {/* Saved Notebook Vector Ink Layer */}
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
          {visibleMarks.map((mark) => {
            const r = mark.rect;
            if (!r || r.kind !== 'stroke' || !r.points?.length) return null;
            const hex = resolveMarkHex(mark);
            const displayStrokeHex =
              palette.isDark && hex === '#1C1C1E'
                ? '#F4F4F5'
                : !palette.isDark && hex === '#FFFFFF'
                  ? '#1C1C1E'
                  : hex;
            return (
              <path
                key={mark.id}
                d={pointsToSmoothSvgPath(r.points)}
                fill="none"
                {...getNotebookStrokeProps(
                  r.pen || 'pen',
                  displayStrokeHex,
                  r.opacity ?? 1,
                  r.strokeW ?? 4,
                  palette.isDark
                )}
              />
            );
          })}

          {draftPts && draftPts.length > 0 && nbTool !== 'eraser' && (
            <path
              d={pointsToSmoothSvgPath(draftPts)}
              fill="none"
              {...getNotebookStrokeProps(
                nbTool,
                effectiveHex,
                nbTool === 'marker' ? 0.45 : 1,
                activeStrokeW,
                palette.isDark
              )}
            />
          )}
        </svg>

        {/* Saved Typed Notes / Formulas Overlay */}
        {visibleMarks.map((mark) => {
          const r = mark.rect;
          if (!r || (r.kind !== 'text' && r.kind !== 'sticky')) return null;
          const hex = resolveMarkHex(mark);
          const displayTextHex =
            palette.isDark && hex === '#1C1C1E'
              ? '#F4F4F5'
              : !palette.isDark && hex === '#FFFFFF'
                ? '#1C1C1E'
                : hex;
          return (
            <div
              key={mark.id}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (nbTool === 'eraser') onDeleteMark(mark);
                else onSelectMark(mark);
              }}
              className="absolute left-3 right-3 px-2.5 py-1.5 rounded-lg border shadow-xs cursor-pointer flex items-start justify-between gap-2 backdrop-blur-xs"
              style={{
                top: `${Math.max(4, Math.min(86, r.y * 100))}%`,
                backgroundColor: hexToRgba(hex === '#1C1C1E' || hex === '#FFFFFF' ? '#007AFF' : hex, palette.isDark ? 0.16 : 0.1),
                borderColor: hexToRgba(hex === '#1C1C1E' || hex === '#FFFFFF' ? '#007AFF' : hex, 0.35),
                color: displayTextHex,
              }}
            >
              <span
                className="text-xs leading-snug break-words"
                style={{
                  fontWeight: r.bold ? 700 : 500,
                  fontStyle: r.italic ? 'italic' : 'normal',
                }}
              >
                {r.text || mark.note}
              </span>
            </div>
          );
        })}

        {/* Eraser Brush Ring */}
        {nbTool === 'eraser' && eraserCursor && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-rose-500/90 bg-rose-500/15"
            style={{
              left: `${eraserCursor[0] * 100}%`,
              top: `${eraserCursor[1] * 100}%`,
              width: `${eraserRadiusPx * 2}px`,
              height: `${eraserRadiusPx * 2}px`,
            }}
          />
        )}
      </div>
    </aside>
  );
};
