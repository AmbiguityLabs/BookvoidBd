/**
 * Modular PDF Editing & Annotation Engine layered cleanly on top of the Core Reader Engine.
 *
 * Design:
 *  - Docked hairline sub-bar below the header (no floating pill clutter).
 *  - Clean mobile bottom-sheet / desktop compact inspector for page bookmarks & highlights.
 *  - Instant 1-tap Save and Delete actions (zero confirmation traps).
 */

import React, { useEffect, useState } from 'react';
import {
  Bookmark,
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

  const railBg = palette.isDark ? 'bg-white/[0.07]' : 'bg-black/[0.05]';
  const activeSegBg = palette.isDark
    ? 'bg-white/[0.14] text-white shadow-xs'
    : 'bg-white text-[#1b1a17] shadow-xs';
  const dividerBg = palette.isDark ? 'bg-white/12' : 'bg-black/10';

  return (
    <div
      style={{ touchAction: 'manipulation' }}
      className={`pointer-events-auto w-full border-b px-2 sm:px-4 h-11 flex items-center ${palette.barBg} ${palette.border}`}
    >
      <div className="w-full max-w-3xl mx-auto flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 min-w-0">
          {/* Recessed Tool Segmented Switch */}
          <div className={`flex items-center gap-0.5 p-0.5 rounded-lg shrink-0 ${railBg}`}>
            <button
              type="button"
              onClick={() => onSetTool('select')}
              aria-pressed={tool === 'select'}
              title={lang === 'bn' ? 'স্ক্রল ও নির্বাচন' : 'Scroll & Select'}
              aria-label={lang === 'bn' ? 'স্ক্রল ও নির্বাচন' : 'Scroll & Select'}
              className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                tool === 'select' ? activeSegBg : `${palette.muted}`
              }`}
            >
              <MousePointer className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'স্ক্রল' : 'Scroll'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSetTool('highlight')}
              aria-pressed={tool === 'highlight'}
              title={lang === 'bn' ? 'হাইলাইট আঁকুন' : 'Draw highlight'}
              aria-label={lang === 'bn' ? 'হাইলাইট আঁকুন' : 'Draw highlight'}
              className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                tool === 'highlight' ? activeSegBg : `${palette.muted}`
              }`}
            >
              <Highlighter className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'bn' ? 'হাইলাইট' : 'Draw'}</span>
            </button>
          </div>

          <span className={`h-4 w-px shrink-0 ${dividerBg}`} aria-hidden="true" />

          {/* Clean Ink Swatches */}
          <div className="flex items-center gap-0.5 shrink-0">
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
                  className="w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded-full transition-transform ${tok.swatchClass} ${
                      active
                        ? `ring-2 ring-offset-2 ${palette.isDark ? 'ring-white/80 ring-offset-[#141416]' : 'ring-[#1b1a17]/75 ring-offset-white'} scale-110`
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePageBookmark}
            aria-pressed={Boolean(currentPageBookmark)}
            title={lang === 'bn' ? 'পৃষ্ঠা বুকমার্ক' : 'Bookmark page'}
            aria-label={lang === 'bn' ? 'পৃষ্ঠা বুকমার্ক' : 'Bookmark page'}
            className={`h-8 w-8 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
              currentPageBookmark
                ? 'text-[var(--brand)] bg-[var(--brand)]/10'
                : palette.hoverBg
            }`}
          >
            <Bookmark className={`w-4 h-4 ${currentPageBookmark ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenMarksList}
            title={lang === 'bn' ? 'সংরক্ষিত চিহ্ন' : 'Saved marks'}
            aria-label={lang === 'bn' ? 'সংরক্ষিত চিহ্ন' : 'Saved marks'}
            className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-mono tabular-nums cursor-pointer transition-colors ${palette.hoverBg}`}
          >
            <List className="w-3.5 h-3.5" />
            <span>{formatNumber(totalMarksCount)}</span>
          </button>

          <span className={`h-4 w-px mx-0.5 shrink-0 ${dividerBg}`} aria-hidden="true" />

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'সম্পাদনা বন্ধ' : 'Done editing'}
            className={`h-7 px-2.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${palette.hoverBg} text-[var(--brand)]`}
          >
            {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
          </button>
        </div>
      </div>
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
      style={{ touchAction: 'manipulation' }}
      aria-label={
        mode === 'bookmark'
          ? lang === 'bn'
            ? `পৃষ্ঠা ${formatNumber(pageNum)} নোট`
            : `Page ${formatNumber(pageNum)} note`
          : lang === 'bn'
            ? `হাইলাইট · পৃষ্ঠা ${formatNumber(pageNum)}`
            : `Highlight · Page ${formatNumber(pageNum)}`
      }
      className={`pointer-events-auto w-full sm:max-w-md sm:mx-auto rounded-t-2xl sm:rounded-xl border-t sm:border shadow-2xl px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4 flex flex-col gap-3 ${palette.panelBg} ${palette.border}`}
    >
      <div
        className={`sm:hidden w-9 h-1 rounded-full mx-auto mb-0.5 ${
          palette.isDark ? 'bg-white/20' : 'bg-black/15'
        }`}
        aria-hidden="true"
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'bookmark' ? (
            <Bookmark className="w-4 h-4 text-[var(--brand)] fill-current shrink-0" />
          ) : (
            <Highlighter className="w-4 h-4 text-[var(--brand)] shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-display font-semibold truncate tabular-nums">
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

      <div className="flex items-center gap-1.5">
        {PAGE_MARK_COLORS.map((c) => {
          const tok = PAGE_MARK_COLOR_TOKENS[c];
          return (
            <button
              key={c}
              type="button"
              onClick={() => setDraftColor(c)}
              aria-label={lang === 'bn' ? tok.labelBn : tok.labelEn}
              className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer"
            >
              <span
                className={`w-5 h-5 rounded-full transition-transform ${tok.swatchClass} ${
                  draftColor === c
                    ? `ring-2 ring-offset-2 ${palette.isDark ? 'ring-white/80 ring-offset-[#17171a]' : 'ring-[#1b1a17]/75 ring-offset-white'} scale-110`
                    : 'opacity-70 hover:opacity-100'
                }`}
              />
            </button>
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
