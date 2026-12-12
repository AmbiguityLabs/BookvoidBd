/**
 * Apple iPadOS-style Color Picker & Tool Properties Sheet.
 * Supports Grid, Interactive 2D Spectrum + Brightness, RGB Sliders,
 * Custom Saved Swatches, PDF Canvas Eyedropper, Stroke Width & Opacity.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pipette, Plus, X } from 'lucide-react';
import { APPLE_GRID_COLORS, type ThemePalette } from './types';

interface PdfAppleColorPickerProps {
  open: boolean;
  hex: string;
  opacity: number;
  strokeWidth: number;
  showStrokeControls: boolean;
  isEraser?: boolean;
  savedSwatches: string[];
  lang: 'bn' | 'en';
  palette: ThemePalette;
  onChangeHex: (hex: string) => void;
  onChangeOpacity: (opacity: number) => void;
  onChangeStrokeWidth: (w: number) => void;
  onAddSavedSwatch: (hex: string) => void;
  onStartEyedropper: () => void;
  onClose: () => void;
}

type PickerTab = 'grid' | 'spectrum' | 'sliders';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [255, 204, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const s1 = s / 100;
  const l1 = l / 100;
  const c = (1 - Math.abs(2 * l1 - 1)) * s1;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l1 - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export const PdfAppleColorPicker: React.FC<PdfAppleColorPickerProps> = ({
  open,
  hex,
  opacity,
  strokeWidth,
  showStrokeControls,
  isEraser = false,
  savedSwatches,
  lang,
  palette,
  onChangeHex,
  onChangeOpacity,
  onChangeStrokeWidth,
  onAddSavedSwatch,
  onStartEyedropper,
  onClose,
}) => {
  const [tab, setTab] = useState<PickerTab>('grid');
  const [hexDraft, setHexDraft] = useState(hex);
  const [hue, setHue] = useState(45);
  const [light, setLight] = useState(50);
  const spectrumRef = useRef<HTMLDivElement | null>(null);
  const draggingSpectrumRef = useRef(false);

  useEffect(() => {
    setHexDraft(hex);
  }, [hex]);

  if (!open || typeof document === 'undefined') return null;

  const [r, g, b] = hexToRgb(hex);
  const railBg = palette.isDark ? 'bg-white/[0.08]' : 'bg-black/[0.05]';
  const activeSegBg = palette.isDark
    ? 'bg-white/[0.16] text-white shadow-xs'
    : 'bg-white text-[#1b1a17] shadow-xs';
  const sliderStyle = {
    '--slider-track': palette.isDark ? 'rgba(255,255,255,0.18)' : 'rgba(24,24,27,0.16)',
    '--slider-thumb-ring': palette.isDark ? '#17171a' : '#ffffff',
  } as React.CSSProperties;

  const updateFromSpectrumPointer = (clientX: number, clientY: number) => {
    const el = spectrumRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    const nextHue = Math.round(rx * 360);
    const nextLight = Math.round(92 - ry * 74);
    const nextSat = 92;
    setHue(nextHue);
    setLight(nextLight);
    const [nr, ng, nb] = hslToRgb(nextHue, nextSat, nextLight);
    onChangeHex(rgbToHex(nr, ng, nb));
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[60] bg-black/30 sm:bg-transparent"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        style={{ touchAction: 'manipulation' }}
        aria-label={lang === 'bn' ? 'রঙ ও কলম সেটিংস' : 'Colors & Stroke'}
        className={`fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-auto sm:top-[6.6rem] sm:left-1/2 sm:-translate-x-1/2 z-[65] w-full sm:w-[348px] max-h-[82dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl border-t sm:border shadow-2xl px-4 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-4 flex flex-col gap-3.5 ${palette.panelBg} ${palette.ink} ${palette.border}`}
      >
        <div
          className={`sm:hidden w-9 h-1 rounded-full mx-auto ${
            palette.isDark ? 'bg-white/20' : 'bg-black/15'
          }`}
          aria-hidden="true"
        />

        {/* Header Row: Preview Well + Eyedropper + Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-7 h-7 rounded-full border shadow-xs ${palette.border}`}
              style={{ backgroundColor: hex, opacity }}
            />
            <span className="text-xs font-display font-semibold">
              {lang === 'bn' ? 'রঙ নির্বাচন' : 'Colors'}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartEyedropper();
              }}
              title={lang === 'bn' ? 'পৃষ্ঠা থেকে রঙ নিন' : 'Pick color from page'}
              aria-label={lang === 'bn' ? 'পৃষ্ঠা থেকে রঙ নিন' : 'Eyedropper'}
              className={`w-8 h-8 rounded-lg inline-flex items-center justify-center cursor-pointer ${railBg}`}
            >
              <Pipette className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
              className={`w-8 h-8 rounded-lg inline-flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Apple Grid | Spectrum | Sliders Segmented Tabs */}
        <div className={`grid grid-cols-3 gap-1 p-1 rounded-lg ${railBg}`}>
          {(
            [
              { id: 'grid', bn: 'গ্রিড', en: 'Grid' },
              { id: 'spectrum', bn: 'স্পেকট্রাম', en: 'Spectrum' },
              { id: 'sliders', bn: 'স্লাইডার', en: 'Sliders' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                tab === item.id ? activeSegBg : palette.muted
              }`}
            >
              {lang === 'bn' ? item.bn : item.en}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        {tab === 'grid' && (
          <div className="grid grid-cols-6 gap-2">
            {APPLE_GRID_COLORS.map((swatch) => {
              const active = swatch.toUpperCase() === hex.toUpperCase();
              return (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => onChangeHex(swatch)}
                  aria-label={swatch}
                  className={`h-8 rounded-lg border cursor-pointer transition-transform ${
                    swatch === '#FFFFFF' ? 'border-black/15' : 'border-transparent'
                  } ${
                    active
                      ? 'ring-2 ring-[var(--brand)] ring-offset-2 scale-105'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              );
            })}
          </div>
        )}

        {tab === 'spectrum' && (
          <div className="flex flex-col gap-3">
            <div
              ref={spectrumRef}
              onPointerDown={(e) => {
                draggingSpectrumRef.current = true;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
                updateFromSpectrumPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!draggingSpectrumRef.current) return;
                updateFromSpectrumPointer(e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                draggingSpectrumRef.current = false;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
              }}
              className="relative w-full h-36 rounded-xl overflow-hidden cursor-crosshair touch-none border border-black/10"
              style={{
                background:
                  'linear-gradient(to bottom, rgba(255,255,255,0.88), transparent 48%, rgba(0,0,0,0.82)), linear-gradient(to right, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)',
              }}
            >
              <span
                className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md pointer-events-none"
                style={{
                  left: `${(hue / 360) * 100}%`,
                  top: `${Math.max(4, Math.min(96, ((92 - light) / 74) * 100))}%`,
                  backgroundColor: hex,
                }}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className={`text-xs font-medium ${palette.muted}`}>Hex</span>
              <input
                type="text"
                value={hexDraft}
                maxLength={7}
                onChange={(e) => {
                  const v = e.target.value.toUpperCase();
                  setHexDraft(v);
                  if (/^#[0-9A-F]{6}$/.test(v)) onChangeHex(v);
                }}
                className={`flex-1 px-2.5 py-1.5 rounded-lg border bg-transparent font-mono text-xs focus:outline-hidden focus:border-[var(--brand)] ${palette.border}`}
              />
            </div>
          </div>
        )}

        {tab === 'sliders' && (
          <div className="flex flex-col gap-2.5">
            {(
              [
                { label: 'R', val: r, set: (nv: number) => onChangeHex(rgbToHex(nv, g, b)) },
                { label: 'G', val: g, set: (nv: number) => onChangeHex(rgbToHex(r, nv, b)) },
                { label: 'B', val: b, set: (nv: number) => onChangeHex(rgbToHex(r, g, nv)) },
              ] as const
            ).map((ch) => (
              <div key={ch.label} className="flex items-center gap-2">
                <span className={`w-4 text-xs font-mono font-semibold ${palette.muted}`}>
                  {ch.label}
                </span>
                <input
                  type="range"
                  min={0}
                  max={255}
                  value={ch.val}
                  style={sliderStyle}
                  onChange={(e) => ch.set(Number(e.target.value))}
                  className="reader-slider flex-1"
                />
                <span className="w-8 text-right font-mono tabular-nums text-xs">{ch.val}</span>
              </div>
            ))}
          </div>
        )}

        {/* Saved Custom Swatches Strip */}
        <div className="flex items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => onAddSavedSwatch(hex)}
            title={lang === 'bn' ? 'রঙ সংরক্ষণ' : 'Save color'}
            className={`w-7 h-7 rounded-full border border-dashed flex items-center justify-center shrink-0 cursor-pointer ${palette.border} ${palette.hoverBg}`}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {savedSwatches.map((sw) => (
              <button
                key={sw}
                type="button"
                onClick={() => onChangeHex(sw)}
                aria-label={sw}
                className={`w-6 h-6 rounded-full shrink-0 border cursor-pointer ${
                  sw.toUpperCase() === hex.toUpperCase()
                    ? 'ring-2 ring-[var(--brand)] ring-offset-1'
                    : 'border-black/15'
                }`}
                style={{ backgroundColor: sw }}
              />
            ))}
          </div>
        </div>

        <div className={`border-t ${palette.border}`} />

        {/* Opacity */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <span className={palette.muted}>{lang === 'bn' ? 'স্বচ্ছতা' : 'Opacity'}</span>
            <span className="font-mono tabular-nums font-medium">{Math.round(opacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={opacity}
            style={sliderStyle}
            onChange={(e) => onChangeOpacity(Number(e.target.value))}
            className="reader-slider w-full"
          />
        </div>

        {/* Stroke Weight / Eraser Size Presets */}
        {showStrokeControls && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className={palette.muted}>
                {isEraser
                  ? lang === 'bn'
                    ? 'ইরেজারের মাপ'
                    : 'Eraser Size'
                  : lang === 'bn'
                    ? 'কলমের মাপ'
                    : 'Thickness'}
              </span>
              <span className="font-mono tabular-nums font-medium">{strokeWidth}pt</span>
            </div>
            <div className={`grid grid-cols-4 gap-1 p-1 rounded-lg ${railBg}`}>
              {[2, 4, 7, 12].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeStrokeWidth(preset)}
                  className={`h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                    Math.abs(strokeWidth - preset) < 0.8 ? activeSegBg : ''
                  }`}
                >
                  <span
                    className={`rounded-full ${isEraser ? 'border-2 border-rose-500 bg-rose-500/20' : ''}`}
                    style={{
                      width: `${Math.max(4, Math.min(20, preset + 3))}px`,
                      height: `${Math.max(4, Math.min(20, preset + 3))}px`,
                      ...(isEraser ? {} : { backgroundColor: hex }),
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </>,
    document.body
  );
};
