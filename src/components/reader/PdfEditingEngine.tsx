/**
 * Modular PDF Editing & Annotation Engine layered cleanly on top of the Core Reader Engine.
 *
 * Responsibilities:
 *  - Isolated Editing Toolbar (Select vs Highlight Draw tool, ink color swatches, page bookmark trigger).
 *  - Single Non-Overlapping Inspector Sheet for both Page Bookmarks and Area Highlights.
 *  - Instant 1-tap Save and Delete actions (zero double-click traps or pop-up warning modals).
 */

import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Highlighter,
  List,
  MousePointer,
  Trash2,
  X,
} from 'lucide-react';
import type { PageMark, PageMarkColor } from '../../types';
import {
  PAGE_MARK_COLORS,
  PAGE_MARK_COLOR_TOKENS,
  type EditingTool,
  type ThemePalette,
} from './types';

export interface PdfEditingToolbarProps {
  visible: boolean;
  tool: EditingTool;
  activeColor: PageMarkColor;
  currentPageBookmark: PageMark | null;
  totalMarksCount: number;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  formatNumber: (n: number) => string;
  onSetTool: (tool: EditingTool) => void;
  onSetColor: (color: PageMarkColor) => void;
  onTogglePageBookmark: () => void;
  onOpenMarksList: () => void;
  onClose: () => void;
}

export const PdfEditingToolbar: React.FC<PdfEditingToolbarProps> = ({
  visible,
  tool,
  activeColor,
  currentPageBookmark,
  totalMarksCount,
  lang,
  palette,
  formatNumber,
  onSetTool,
  onSetColor,
  onTogglePageBookmark,
  onOpenMarksList,
  onClose,
}) => {
  if (!visible) return null;

  return (
    <div
      className={`pointer-events-auto max-w-[calc(100vw-16px)] rounded-2xl border shadow-lg px-2 py-1.5 flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar animate-fade-in ${palette.panelBg} ${palette.border}`}
    >
      <div className={`flex items-center gap-0.5 p-0.5 rounded-xl border ${palette.border}`}>
        <button
          type="button"
          onClick={() => onSetTool('select')}
          aria-pressed={tool === 'select'}
          title={lang === 'bn' ? 'স্ক্রল ও নির্বাচন' : 'Scroll & Select'}
          aria-label={lang === 'bn' ? 'স্ক্রল ও নির্বাচন' : 'Scroll & Select'}
          className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
            tool === 'select'
              ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
              : `${palette.muted} ${palette.hoverBg}`
          }`}
        >
          <MousePointer className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{lang === 'bn' ? 'স্ক্রল' : 'Select'}</span>
        </button>
        <button
          type="button"
          onClick={() => onSetTool('highlight')}
          aria-pressed={tool === 'highlight'}
          title={lang === 'bn' ? 'হাইলাইট আঁকুন' : 'Draw highlight'}
          aria-label={lang === 'bn' ? 'হাইলাইট আঁকুন' : 'Draw highlight'}
          className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
            tool === 'highlight'
              ? 'bg-amber-500 text-white'
              : `${palette.muted} ${palette.hoverBg}`
          }`}
        >
          <Highlighter className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{lang === 'bn' ? 'হাইলাইট' : 'Draw'}</span>
        </button>
      </div>

      <div className={`h-5 w-px shrink-0 ${palette.border} border-l`} aria-hidden="true" />

      {/* Ink Palette */}
      <div className="flex items-center gap-1.5 shrink-0 px-0.5">
        {PAGE_MARK_COLORS.map((c) => {
          const tok = PAGE_MARK_COLOR_TOKENS[c];
          const active = activeColor === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => onSetColor(c)}
              aria-label={lang === 'bn' ? tok.labelBn : tok.labelEn}
              title={lang === 'bn' ? tok.labelBn : tok.labelEn}
              className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${tok.swatchClass} ${
                active
                  ? 'ring-2 ring-offset-1 ring-[var(--brand)] scale-110'
                  : 'opacity-75 hover:opacity-100'
              }`}
            />
          );
        })}
      </div>

      <div className={`h-5 w-px shrink-0 ${palette.border} border-l`} aria-hidden="true" />

      {/* Current Page Bookmark Toggle */}
      <button
        type="button"
        onClick={onTogglePageBookmark}
        aria-pressed={Boolean(currentPageBookmark)}
        title={lang === 'bn' ? 'পৃষ্ঠা বুকমার্ক' : 'Bookmark page'}
        aria-label={lang === 'bn' ? 'পৃষ্ঠা বুকমার্ক' : 'Bookmark page'}
        className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer shrink-0 transition-colors ${
          currentPageBookmark
            ? 'bg-[var(--brand)]/14 text-[var(--brand)]'
            : palette.hoverBg
        }`}
      >
        <Bookmark className={`w-3.5 h-3.5 ${currentPageBookmark ? 'fill-current' : ''}`} />
      </button>

      {/* Marks List */}
      <button
        type="button"
        onClick={onOpenMarksList}
        title={lang === 'bn' ? 'সংরক্ষিত চিহ্ন' : 'Saved marks'}
        aria-label={lang === 'bn' ? 'সংরক্ষিত চিহ্ন' : 'Saved marks'}
        className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-mono tabular-nums cursor-pointer shrink-0 ${palette.hoverBg}`}
      >
        <List className="w-3.5 h-3.5" />
        <span>{formatNumber(totalMarksCount)}</span>
      </button>

      {/* Exit Edit Layer */}
      <button
        type="button"
        onClick={onClose}
        aria-label={lang === 'bn' ? 'সম্পাদনা বন্ধ' : 'Done editing'}
        title={lang === 'bn' ? 'সম্পাদনা বন্ধ' : 'Done'}
        className="w-8 h-8 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] inline-flex items-center justify-center shrink-0 cursor-pointer"
      >
        <Check className="w-4 h-4" />
      </button>
    </div>
  );
};

export interface PdfEditingInspectorProps {
  mode: 'highlight' | 'bookmark';
  pageNum: number;
  mark: PageMark | null;
  defaultColor: PageMarkColor;
  saving: boolean;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  formatNumber: (n: number) => string;
  placeholderText: string;
  onSave: (color: PageMarkColor, note: string) => void;
  onDelete: (mark: PageMark) => void;
  onClose: () => void;
}

export const PdfEditingInspector: React.FC<PdfEditingInspectorProps> = ({
  mode,
  pageNum,
  mark,
  defaultColor,
  saving,
  lang,
  palette,
  formatNumber,
  placeholderText,
  onSave,
  onDelete,
  onClose,
}) => {
  const [draftColor, setDraftColor] = useState<PageMarkColor>(mark?.color || defaultColor);
  const [draftNote, setDraftNote] = useState<string>(mark?.note || '');

  useEffect(() => {
    setDraftColor(mark?.color || defaultColor);
    setDraftNote(mark?.note || '');
  }, [mark?.id, pageNum, defaultColor, mark?.color, mark?.note]);

  return (
    <div
      role="dialog"
      aria-label={
        mode === 'bookmark'
          ? lang === 'bn'
            ? `পৃষ্ঠা ${formatNumber(pageNum)} নোট`
            : `Page ${formatNumber(pageNum)} note`
          : lang === 'bn'
            ? `হাইলাইট · পৃষ্ঠা ${formatNumber(pageNum)}`
            : `Highlight · Page ${formatNumber(pageNum)}`
      }
      className={`pointer-events-auto w-full max-w-md mx-auto rounded-2xl border shadow-xl p-3.5 sm:p-4 flex flex-col gap-3 animate-fade-in ${palette.panelBg} ${palette.border}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'bookmark' ? (
            <Bookmark className="w-4 h-4 text-[var(--brand)] fill-current shrink-0" />
          ) : (
            <Highlighter className="w-4 h-4 text-[var(--brand)] shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-display font-bold truncate tabular-nums">
            {mode === 'bookmark'
              ? lang === 'bn'
                ? `পৃষ্ঠা ${formatNumber(pageNum)} বুকমার্ক`
                : `Bookmark · Page ${formatNumber(pageNum)}`
              : lang === 'bn'
                ? `হাইলাইট · পৃষ্ঠা ${formatNumber(pageNum)}`
                : `Highlight · Page ${formatNumber(pageNum)}`}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
          className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Color Swatches */}
      <div className="flex items-center gap-2">
        {PAGE_MARK_COLORS.map((c) => {
          const tok = PAGE_MARK_COLOR_TOKENS[c];
          return (
            <button
              key={c}
              type="button"
              onClick={() => setDraftColor(c)}
              aria-label={lang === 'bn' ? tok.labelBn : tok.labelEn}
              className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${tok.swatchClass} ${
                draftColor === c
                  ? 'ring-2 ring-offset-2 ring-[var(--brand)] scale-110'
                  : 'opacity-75 hover:opacity-100'
              }`}
            />
          );
        })}
      </div>

      <textarea
        value={draftNote}
        onChange={(e) => setDraftNote(e.target.value)}
        maxLength={500}
        rows={2}
        placeholder={placeholderText}
        className={`w-full px-3 py-2 rounded-lg border bg-transparent text-xs focus:outline-hidden focus:border-[var(--brand)] resize-none ${palette.border}`}
      />

      <div className="flex items-center justify-between gap-2">
        {mark ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => onDelete(mark)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'মুছুন' : 'Delete'}</span>
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(draftColor, draftNote)}
          className="px-4 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          {saving ? '...' : lang === 'bn' ? 'সংরক্ষণ' : 'Save'}
        </button>
      </div>
    </div>
  );
};
