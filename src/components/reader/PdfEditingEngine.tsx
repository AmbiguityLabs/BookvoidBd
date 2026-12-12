/**
 * Apple iPadOS PencilKit & Notes-inspired PDF Markup Engine Chrome.
 *
 * Features:
 *  - Undo / Redo history buttons
 *  - Full PencilKit tool dock: Scroll, Pen, Fountain Pen, Pencil, Marker, Crayon, Area Highlight, Eraser, Lasso, Ruler
 *  - Apple Color Well opening Grid / Spectrum / RGB Sliders / Eyedropper / Opacity / Stroke Width
 *  - "+" Insert Menu: 9 Vector Shapes (Line, Arrow, Double Arrow, Rect, Rounded Rect, Circle, Triangle, Star, Speech Bubble),
 *    Shape Fill toggle, Text Box, Sticky Note, Signature, Smart Draw-and-Hold Shape toggle, Page Bookmark
 *  - Non-overlapping linear toolbar (`shrink-0` on every item) + clean responsive sheets
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Bold,
  BookOpen,
  Bookmark,
  Brush,
  Camera,
  Circle,
  Eraser,
  Feather,
  Focus,
  Grid3x3,
  Hand,
  Highlighter,
  Italic,
  Lasso,
  List,
  MessageSquare,
  Minus,
  MoveHorizontal,
  PenLine,
  PenTool,
  Pencil,
  Plus,
  Redo2,
  RectangleHorizontal,
  Ruler,
  Shapes,
  Square,
  Star,
  StickyNote,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import type { PageMark, PageMarkColor, ShapeKind } from '../../types';
import {
  PAGE_MARK_COLORS,
  TEACHER_INK_PRESETS,
  resolveMarkHex,
  type EditingTool,
  type NotebookPaperStyle,
  type ThemePalette,
} from './types';

export interface PdfEditingToolbarProps {
  visible: boolean;
  tool: EditingTool;
  activeShape: ShapeKind;
  shapeFilled: boolean;
  activeHex: string;
  activeOpacity: number;
  activeStrokeW: number;
  rulerOpen: boolean;
  smartShapeEnabled: boolean;
  notebookOpen: boolean;
  notebookPageCount: number;
  paperStyle: NotebookPaperStyle;
  spotlightOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  currentPageBookmark: PageMark | null;
  totalMarksCount: number;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  formatNumber: (n: number) => string;
  onUndo: () => void;
  onRedo: () => void;
  onSetTool: (tool: EditingTool) => void;
  onQuickColor: (hex: string) => void;
  onSelectShape: (shape: ShapeKind) => void;
  onToggleShapeFilled: () => void;
  onToggleRuler: () => void;
  onToggleSmartShape: () => void;
  onToggleNotebook: () => void;
  onCyclePaperStyle: () => void;
  onToggleSpotlight: () => void;
  onExportPage: () => void;
  onOpenColorPicker: () => void;
  onOpenSignature: () => void;
  onTogglePageBookmark: () => void;
  onOpenMarksList: () => void;
  onClose: () => void;
}

const SHAPE_OPTIONS: Array<{
  kind: ShapeKind;
  labelEn: string;
  labelBn: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { kind: 'line', labelEn: 'Line', labelBn: 'সরলরেখা', Icon: Minus },
  { kind: 'arrow', labelEn: 'Arrow', labelBn: 'তীর', Icon: ArrowRight },
  { kind: 'double-arrow', labelEn: '2-Arrow', labelBn: 'দ্বি-তীর', Icon: MoveHorizontal },
  { kind: 'rect', labelEn: 'Rect', labelBn: 'আয়ত', Icon: Square },
  { kind: 'rounded-rect', labelEn: 'Rounded', labelBn: 'গোল কোণ', Icon: RectangleHorizontal },
  { kind: 'circle', labelEn: 'Circle', labelBn: 'বৃত্ত', Icon: Circle },
  { kind: 'triangle', labelEn: 'Triangle', labelBn: 'ত্রিভুজ', Icon: Triangle },
  { kind: 'star', labelEn: 'Star', labelBn: 'তারা', Icon: Star },
  { kind: 'callout', labelEn: 'Bubble', labelBn: 'কথা বেলুন', Icon: MessageSquare },
];

export const PdfEditingToolbar: React.FC<PdfEditingToolbarProps> = ({
  visible,
  tool,
  activeShape,
  shapeFilled,
  activeHex,
  activeOpacity,
  rulerOpen,
  smartShapeEnabled,
  notebookOpen,
  notebookPageCount,
  paperStyle,
  spotlightOpen,
  canUndo,
  canRedo,
  currentPageBookmark,
  totalMarksCount,
  lang,
  palette,
  formatNumber,
  onUndo,
  onRedo,
  onSetTool,
  onQuickColor,
  onSelectShape,
  onToggleShapeFilled,
  onToggleRuler,
  onToggleSmartShape,
  onToggleNotebook,
  onCyclePaperStyle,
  onToggleSpotlight,
  onExportPage,
  onOpenColorPicker,
  onOpenSignature,
  onTogglePageBookmark,
  onOpenMarksList,
  onClose,
}) => {
  const [insertOpen, setInsertOpen] = useState(false);

  useEffect(() => {
    if (!visible) setInsertOpen(false);
  }, [visible]);

  if (!visible) return null;

  const railBg = palette.isDark ? 'bg-white/[0.08]' : 'bg-black/[0.05]';
  const activeToolBg = palette.isDark
    ? 'bg-white/[0.16] text-white shadow-xs'
    : 'bg-white text-[#1b1a17] shadow-xs';
  const dividerBg = palette.isDark ? 'bg-white/12' : 'bg-black/10';

  const toolItems: Array<{
    id: EditingTool;
    labelEn: string;
    labelBn: string;
    Icon: React.FC<{ className?: string }>;
    tinted?: boolean;
  }> = [
    { id: 'select', labelEn: 'Scroll & Tap', labelBn: 'স্ক্রল', Icon: Hand },
    { id: 'laser', labelEn: 'Laser Pointer', labelBn: 'লেজার পয়েন্টার', Icon: Wand2 },
    { id: 'pen', labelEn: 'Pen', labelBn: 'কলম', Icon: PenTool, tinted: true },
    { id: 'fountain', labelEn: 'Fountain Pen', labelBn: 'ঝর্ণা কলম', Icon: Feather, tinted: true },
    { id: 'pencil', labelEn: 'Pencil', labelBn: 'পেন্সিল', Icon: Pencil, tinted: true },
    { id: 'marker', labelEn: 'Marker', labelBn: 'মার্কার', Icon: Highlighter, tinted: true },
    { id: 'crayon', labelEn: 'Crayon', labelBn: 'ক্রেয়ন', Icon: Brush, tinted: true },
    { id: 'highlight', labelEn: 'Box Highlight', labelBn: 'বক্স হাইলাইট', Icon: RectangleHorizontal, tinted: true },
    { id: 'eraser', labelEn: 'Eraser', labelBn: 'ইরেজার', Icon: Eraser },
    { id: 'lasso', labelEn: 'Lasso Move', labelBn: 'ল্যাসো', Icon: Lasso },
  ];

  const insertPortal =
    insertOpen && typeof document !== 'undefined'
      ? createPortal(
          <>
            <div
              className="fixed inset-0 z-[60] bg-black/30 sm:bg-transparent"
              onClick={() => setInsertOpen(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              style={{ touchAction: 'manipulation' }}
              aria-label={lang === 'bn' ? 'উপাদান যোগ করুন' : 'Add markup'}
              className={`fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-auto sm:top-[6.6rem] sm:right-4 z-[65] w-full sm:w-[330px] max-h-[82dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl border-t sm:border shadow-2xl px-4 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-4 flex flex-col gap-3.5 ${palette.panelBg} ${palette.ink} ${palette.border}`}
            >
              <div
                className={`sm:hidden w-9 h-1 rounded-full mx-auto ${
                  palette.isDark ? 'bg-white/20' : 'bg-black/15'
                }`}
                aria-hidden="true"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-display font-semibold">
                  {lang === 'bn' ? 'মার্কআপ যোগ করুন' : 'Insert Markup'}
                </span>
                <button
                  type="button"
                  onClick={() => setInsertOpen(false)}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                  className={`w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Elements: Text Box, Sticky Note, Signature, Bookmark */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSetTool('text');
                    setInsertOpen(false);
                  }}
                  className={`p-2.5 rounded-xl flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
                    tool === 'text' ? activeToolBg : railBg
                  }`}
                >
                  <Type className="w-4 h-4 text-[var(--brand)] shrink-0" />
                  <span>{lang === 'bn' ? 'টেক্সট বক্স' : 'Add Text'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSetTool('sticky');
                    setInsertOpen(false);
                  }}
                  className={`p-2.5 rounded-xl flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
                    tool === 'sticky' ? activeToolBg : railBg
                  }`}
                >
                  <StickyNote className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>{lang === 'bn' ? 'স্টিকি নোট' : 'Sticky Note'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInsertOpen(false);
                    onOpenSignature();
                  }}
                  className={`p-2.5 rounded-xl flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
                    tool === 'signature' ? activeToolBg : railBg
                  }`}
                >
                  <PenLine className="w-4 h-4 text-[var(--brand)] shrink-0" />
                  <span>{lang === 'bn' ? 'স্বাক্ষর' : 'Signature'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInsertOpen(false);
                    onTogglePageBookmark();
                  }}
                  className={`p-2.5 rounded-xl flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
                    currentPageBookmark ? activeToolBg : railBg
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 text-[var(--brand)] shrink-0 ${
                      currentPageBookmark ? 'fill-current' : ''
                    }`}
                  />
                  <span>{lang === 'bn' ? 'বুকমার্ক' : 'Bookmark'}</span>
                </button>
              </div>

              <div className={`border-t ${palette.border}`} />

              {/* Shapes Section */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-medium">
                    <Shapes className="w-3.5 h-3.5 text-[var(--brand)]" />
                    <span>{lang === 'bn' ? 'শেপস' : 'Shapes'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleShapeFilled}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      shapeFilled ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : railBg
                    }`}
                  >
                    {shapeFilled
                      ? lang === 'bn'
                        ? 'ভরাট (Filled)'
                        : 'Filled'
                      : lang === 'bn'
                        ? 'আউটলাইন'
                        : 'Outline'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {SHAPE_OPTIONS.map(({ kind, labelEn, labelBn, Icon }) => {
                    const active = tool === 'shape' && activeShape === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          onSelectShape(kind);
                          setInsertOpen(false);
                        }}
                        className={`py-2 px-2 rounded-lg flex flex-col items-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                          active ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : railBg
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span className="truncate max-w-full">{lang === 'bn' ? labelBn : labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`border-t ${palette.border}`} />

              {/* Teacher Classroom Aids: Notebook Paper Lines, Focus Spotlight, Snapshot Export */}
              <div className="flex flex-col gap-2">
                <span className={`text-[11px] font-semibold uppercase tracking-wide ${palette.muted}`}>
                  {lang === 'bn' ? 'ক্লাস ও নোটবুক টুলস' : 'Teaching Aids'}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onCyclePaperStyle();
                    }}
                    className={`p-2.5 rounded-xl flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                      paperStyle !== 'blank' ? activeToolBg : railBg
                    }`}
                  >
                    <Grid3x3 className="w-4 h-4 text-[var(--brand)] shrink-0" />
                    <span className="truncate">
                      {lang === 'bn'
                        ? paperStyle === 'blank'
                          ? 'পৃষ্ঠা: সাদা'
                          : paperStyle === 'ruled'
                            ? 'পৃষ্ঠা: রুল'
                            : paperStyle === 'grid'
                              ? 'পৃষ্ঠা: গ্রিড'
                              : 'পৃষ্ঠা: ডট'
                        : `Paper: ${paperStyle}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleSpotlight();
                      setInsertOpen(false);
                    }}
                    className={`p-2.5 rounded-xl flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                      spotlightOpen ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : railBg
                    }`}
                  >
                    <Focus className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {lang === 'bn' ? 'ফোকাস স্পটলাইট' : 'Spotlight'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInsertOpen(false);
                      onExportPage();
                    }}
                    className={`col-span-2 p-2.5 rounded-xl flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${railBg}`}
                  >
                    <Camera className="w-4 h-4 text-[var(--brand)] shrink-0" />
                    <span>
                      {lang === 'bn' ? 'এই পৃষ্ঠার ছবি সংরক্ষণ করুন (PNG)' : 'Save Annotated Page (PNG)'}
                    </span>
                  </button>
                </div>
              </div>

              <div className={`border-t ${palette.border}`} />

              {/* Smart Draw & Hold Auto-Shape */}
              <button
                type="button"
                onClick={onToggleSmartShape}
                className="flex items-center justify-between py-1 text-xs cursor-pointer"
              >
                <span className="font-medium">
                  {lang === 'bn' ? 'অটো-শেপ স্ন্যাপ (ধরে রাখুন)' : 'Hold to Snap Shapes'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                    smartShapeEnabled ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : railBg
                  }`}
                >
                  {smartShapeEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <>
      <div
        style={{ touchAction: 'manipulation' }}
        className={`pointer-events-auto w-full border-b px-2 sm:px-4 h-12 flex items-center ${palette.barBg} ${palette.border}`}
      >
        <div className="w-full max-w-4xl mx-auto flex items-center gap-1.5 min-w-0">
          {/* Pinned Left: Undo / Redo */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              aria-label={lang === 'bn' ? 'পূর্বাবস্থায়' : 'Undo'}
              title={lang === 'bn' ? 'পূর্বাবস্থায় (Ctrl+Z)' : 'Undo'}
              className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              aria-label={lang === 'bn' ? 'পুনরায়' : 'Redo'}
              title={lang === 'bn' ? 'পুনরায়' : 'Redo'}
              className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors ${palette.hoverBg}`}
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <span className={`h-5 w-px shrink-0 ${dividerBg}`} aria-hidden="true" />

          {/* Center Scrollable Apple PencilKit Tool Tray */}
          <div className="flex-1 min-w-0 overflow-x-auto no-scrollbar">
            <div className={`inline-flex items-center gap-0.5 p-0.5 rounded-xl ${railBg}`}>
              {toolItems.map(({ id, labelEn, labelBn, Icon, tinted }) => {
                const active = tool === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onSetTool(id);
                      setInsertOpen(false);
                    }}
                    aria-pressed={active}
                    title={
                      id === 'eraser' && active
                        ? lang === 'bn'
                          ? 'ইরেজার মাপ পরিবর্তন করতে ট্যাপ করুন'
                          : 'Tap again to resize eraser'
                        : lang === 'bn'
                          ? labelBn
                          : labelEn
                    }
                    aria-label={lang === 'bn' ? labelBn : labelEn}
                    className={`relative w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                      active ? activeToolBg : `${palette.muted} ${palette.hoverBg}`
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tinted && (
                      <span
                        className="absolute bottom-1 left-1.5 right-1.5 h-[2px] rounded-full"
                        style={{
                          backgroundColor: activeHex,
                          opacity: active ? 1 : 0.65,
                        }}
                      />
                    )}
                    {id === 'eraser' && active && (
                      <span
                        className="absolute bottom-1 left-1.5 right-1.5 h-[2px] rounded-full bg-rose-500"
                      />
                    )}
                  </button>
                );
              })}

              {/* Ruler Toggle */}
              <button
                type="button"
                onClick={onToggleRuler}
                aria-pressed={rulerOpen}
                title={lang === 'bn' ? 'রুলার' : 'Ruler'}
                aria-label={lang === 'bn' ? 'রুলার' : 'Ruler'}
                className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                  rulerOpen ? activeToolBg : `${palette.muted} ${palette.hoverBg}`
                }`}
              >
                <Ruler className="w-4 h-4" />
              </button>

              {/* Focus Spotlight Quick Toggle */}
              <button
                type="button"
                onClick={onToggleSpotlight}
                aria-pressed={spotlightOpen}
                title={lang === 'bn' ? 'ফোকাস স্পটলাইট' : 'Focus Spotlight'}
                aria-label={lang === 'bn' ? 'ফোকাস স্পটলাইট' : 'Focus Spotlight'}
                className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                  spotlightOpen ? activeToolBg : `${palette.muted} ${palette.hoverBg}`
                }`}
              >
                <Focus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Pinned Right: Quick Teacher Inks (md+) + Color Well + Notebook Board + "+" Insert + Marks Count + Done */}
          <div className="flex items-center gap-1 shrink-0">
            <div className="hidden md:inline-flex items-center gap-0.5 pr-0.5">
              {TEACHER_INK_PRESETS.slice(0, 4).map((swatch) => {
                const active = activeHex.toUpperCase() === swatch.hex.toUpperCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => onQuickColor(swatch.hex)}
                    title={lang === 'bn' ? swatch.labelBn : swatch.labelEn}
                    aria-label={lang === 'bn' ? swatch.labelBn : swatch.labelEn}
                    className="w-6 h-6 rounded-full inline-flex items-center justify-center cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded-full border border-black/20 transition-transform ${
                        active ? 'ring-2 ring-[var(--brand)] ring-offset-1 scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setInsertOpen(false);
                onOpenColorPicker();
              }}
              aria-label={lang === 'bn' ? 'রঙ এবং পুরুত্ব' : 'Color & Thickness'}
              title={lang === 'bn' ? 'রঙ এবং পুরুত্ব' : 'Color & Thickness'}
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <span
                className={`w-5 h-5 rounded-full border-2 shadow-xs transition-transform hover:scale-110 ${
                  palette.isDark ? 'border-white/80' : 'border-black/25'
                }`}
                style={{
                  background:
                    'conic-gradient(from 0deg, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)',
                }}
              >
                <span
                  className="block w-full h-full rounded-full scale-[0.58] border border-white/80"
                  style={{ backgroundColor: activeHex, opacity: activeOpacity }}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleNotebook}
              aria-pressed={notebookOpen}
              aria-label={lang === 'bn' ? 'ক্লাস নোটবুক' : 'Class Notebook'}
              title={lang === 'bn' ? 'ক্লাস নোটবুক' : 'Class Notebook'}
              className={`relative w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                notebookOpen ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : railBg
              }`}
            >
              <BookOpen className="w-4 h-4" />
              {notebookPageCount > 0 && !notebookOpen && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--brand)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setInsertOpen((v) => !v)}
              aria-expanded={insertOpen}
              aria-label={lang === 'bn' ? 'শেপ, টেক্সট ও ক্লাস টুলস' : 'Insert shapes, text, teaching aids'}
              title={lang === 'bn' ? 'শেপ, টেক্সট ও ক্লাস টুলস' : 'Add shapes, text, teaching aids'}
              className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                insertOpen || tool === 'shape' || tool === 'text' || tool === 'sticky' || tool === 'signature'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                  : railBg
              }`}
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenMarksList}
              title={lang === 'bn' ? 'সংরক্ষিত চিহ্ন' : 'Saved marks'}
              aria-label={lang === 'bn' ? 'সংরক্ষিত চিহ্ন' : 'Saved marks'}
              className={`hidden sm:inline-flex h-8 px-2 rounded-lg items-center gap-1 shrink-0 text-xs font-mono tabular-nums cursor-pointer transition-colors ${palette.hoverBg}`}
            >
              <List className="w-3.5 h-3.5 shrink-0" />
              <span>{formatNumber(totalMarksCount)}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'সম্পাদনা বন্ধ' : 'Done editing'}
              className={`h-7 px-2 rounded-md text-xs font-semibold shrink-0 cursor-pointer transition-colors whitespace-nowrap ${palette.hoverBg} text-[var(--brand)]`}
            >
              {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
            </button>
          </div>
        </div>
      </div>

      {insertPortal}
    </>
  );
};

export interface PdfEditingInspectorProps {
  mode: 'highlight' | 'bookmark';
  pageNum: number;
  mark: PageMark | null;
  defaultColor: PageMarkColor;
  defaultHex: string;
  saving: boolean;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  formatNumber: (n: number) => string;
  placeholderText: string;
  onSave: (
    color: PageMarkColor,
    note: string,
    patch?: {
      hex?: string;
      text?: string;
      fontSize?: number;
      bold?: boolean;
      italic?: boolean;
      filled?: boolean;
    }
  ) => void;
  onDelete: (mark: PageMark) => void;
  onClose: () => void;
}

export const PdfEditingInspector: React.FC<PdfEditingInspectorProps> = ({
  mode,
  pageNum,
  mark,
  defaultColor,
  defaultHex,
  saving,
  lang,
  palette,
  formatNumber,
  placeholderText,
  onSave,
  onDelete,
  onClose,
}) => {
  const kind = mark?.rect?.kind || 'highlight';
  const isTextOrSticky = kind === 'text' || kind === 'sticky';
  const isShape = kind === 'shape';

  const [draftColor, setDraftColor] = useState<PageMarkColor>(mark?.color || defaultColor);
  const [draftHex, setDraftHex] = useState<string>(resolveMarkHex(mark) || defaultHex);
  const [draftNote, setDraftNote] = useState<string>(
    isTextOrSticky ? mark?.rect?.text ?? mark?.note ?? '' : mark?.note || ''
  );
  const [draftFontSize, setDraftFontSize] = useState<number>(mark?.rect?.fontSize || 15);
  const [draftBold, setDraftBold] = useState<boolean>(Boolean(mark?.rect?.bold));
  const [draftItalic, setDraftItalic] = useState<boolean>(Boolean(mark?.rect?.italic));
  const [draftFilled, setDraftFilled] = useState<boolean>(Boolean(mark?.rect?.filled));

  useEffect(() => {
    setDraftColor(mark?.color || defaultColor);
    setDraftHex(mark ? resolveMarkHex(mark) : defaultHex);
    setDraftNote(
      mark?.rect?.kind === 'text' || mark?.rect?.kind === 'sticky'
        ? mark?.rect?.text ?? mark?.note ?? ''
        : mark?.note || ''
    );
    setDraftFontSize(mark?.rect?.fontSize || 15);
    setDraftBold(Boolean(mark?.rect?.bold));
    setDraftItalic(Boolean(mark?.rect?.italic));
    setDraftFilled(Boolean(mark?.rect?.filled));
  }, [mark, pageNum, defaultColor, defaultHex]);

  const headerTitle =
    mode === 'bookmark'
      ? lang === 'bn'
        ? `পৃষ্ঠা ${formatNumber(pageNum)} বুকমার্ক`
        : `Bookmark · Page ${formatNumber(pageNum)}`
      : kind === 'text'
        ? lang === 'bn'
          ? `টেক্সট · পৃষ্ঠা ${formatNumber(pageNum)}`
          : `Text · Page ${formatNumber(pageNum)}`
        : kind === 'sticky'
          ? lang === 'bn'
            ? `স্টিকি নোট · পৃষ্ঠা ${formatNumber(pageNum)}`
            : `Sticky Note · Page ${formatNumber(pageNum)}`
          : kind === 'shape'
            ? lang === 'bn'
              ? `শেপ · পৃষ্ঠা ${formatNumber(pageNum)}`
              : `Shape · Page ${formatNumber(pageNum)}`
            : kind === 'stroke'
              ? lang === 'bn'
                ? `হাতের লেখা · পৃষ্ঠা ${formatNumber(pageNum)}`
                : `Ink Stroke · Page ${formatNumber(pageNum)}`
              : kind === 'signature'
                ? lang === 'bn'
                  ? `স্বাক্ষর · পৃষ্ঠা ${formatNumber(pageNum)}`
                  : `Signature · Page ${formatNumber(pageNum)}`
                : lang === 'bn'
                  ? `হাইলাইট · পৃষ্ঠা ${formatNumber(pageNum)}`
                  : `Highlight · Page ${formatNumber(pageNum)}`;

  const railBg = palette.isDark ? 'bg-white/[0.08]' : 'bg-black/[0.05]';
  const quickSwatches = ['#FFCC00', '#34C759', '#007AFF', '#FF3B30', '#AF52DE', '#1C1C1E'];

  return (
    <div
      role="dialog"
      style={{ touchAction: 'manipulation' }}
      aria-label={headerTitle}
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
          ) : kind === 'text' ? (
            <Type className="w-4 h-4 text-[var(--brand)] shrink-0" />
          ) : kind === 'sticky' ? (
            <StickyNote className="w-4 h-4 text-amber-500 shrink-0" />
          ) : (
            <Highlighter className="w-4 h-4 text-[var(--brand)] shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-display font-semibold truncate tabular-nums">
            {headerTitle}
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

      {/* Quick Color Row for Marks (not bookmarks) */}
      {mode === 'highlight' && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {quickSwatches.map((hexOpt, idx) => {
              const mappedColor = PAGE_MARK_COLORS[idx % PAGE_MARK_COLORS.length];
              const active = draftHex.toUpperCase() === hexOpt;
              return (
                <button
                  key={hexOpt}
                  type="button"
                  onClick={() => {
                    setDraftHex(hexOpt);
                    setDraftColor(mappedColor);
                  }}
                  aria-label={hexOpt}
                  className="w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer"
                >
                  <span
                    className={`w-5 h-5 rounded-full border border-black/15 transition-transform ${
                      active
                        ? `ring-2 ring-offset-2 ${
                            palette.isDark
                              ? 'ring-white/80 ring-offset-[#17171a]'
                              : 'ring-[#1b1a17]/75 ring-offset-white'
                          } scale-110`
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hexOpt }}
                  />
                </button>
              );
            })}
          </div>

          {isShape && (
            <button
              type="button"
              onClick={() => setDraftFilled((f) => !f)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                draftFilled ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : railBg
              }`}
            >
              {draftFilled
                ? lang === 'bn'
                  ? 'ভরাট'
                  : 'Filled'
                : lang === 'bn'
                  ? 'আউটলাইন'
                  : 'Outline'}
            </button>
          )}
        </div>
      )}

      {/* Typography controls when editing a Text Box or Sticky Note */}
      {isTextOrSticky && (
        <div className="flex items-center justify-between gap-2">
          <div className={`flex items-center gap-1 p-0.5 rounded-lg ${railBg}`}>
            <button
              type="button"
              onClick={() => setDraftBold((b) => !b)}
              aria-label="Bold"
              className={`w-7 h-7 rounded-md inline-flex items-center justify-center cursor-pointer ${
                draftBold ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : ''
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDraftItalic((v) => !v)}
              aria-label="Italic"
              className={`w-7 h-7 rounded-md inline-flex items-center justify-center cursor-pointer ${
                draftItalic ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : ''
              }`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className={`flex items-center gap-1 p-0.5 rounded-lg ${railBg} text-xs`}>
            {[12, 15, 20, 26].map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setDraftFontSize(sz)}
                className={`px-2 h-7 rounded-md font-mono tabular-nums cursor-pointer ${
                  draftFontSize === sz ? 'bg-[var(--brand)] text-[var(--brand-ink)]' : ''
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        </div>
      )}

      <textarea
        value={draftNote}
        onChange={(e) => setDraftNote(e.target.value)}
        maxLength={isTextOrSticky ? 1200 : 500}
        rows={isTextOrSticky ? 3 : 2}
        placeholder={
          isTextOrSticky
            ? lang === 'bn'
              ? 'এখানে লিখুন...'
              : 'Write text or note...'
            : placeholderText
        }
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
          onClick={() =>
            onSave(draftColor, draftNote, {
              hex: draftHex,
              text: isTextOrSticky ? draftNote : undefined,
              fontSize: isTextOrSticky ? draftFontSize : undefined,
              bold: isTextOrSticky ? draftBold : undefined,
              italic: isTextOrSticky ? draftItalic : undefined,
              filled: isShape ? draftFilled : undefined,
            })
          }
          className="px-4 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          {saving ? '...' : lang === 'bn' ? 'সংরক্ষণ' : 'Save'}
        </button>
      </div>
    </div>
  );
};
