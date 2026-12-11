/**
 * Apple Preview / iPad Notes Signature Pad Modal.
 * Captures smooth vector signatures, persists saved signatures locally,
 * and allows 1-tap stamping onto any PDF page.
 */

import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PenTool, RotateCcw, Trash2, X } from 'lucide-react';
import type { NormalizedPoint } from '../../types';
import { pointsToSmoothSvgPath, simplifyPoints, type ThemePalette } from './types';

export interface SavedSignature {
  id: string;
  paths: NormalizedPoint[][];
  createdAt: number;
}

const STORAGE_KEY = 'ebookbd_saved_signatures_v1';

export function loadSavedSignatures(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedSignatures(items: SavedSignature[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 6)));
  } catch {}
}

interface PdfSignatureModalProps {
  open: boolean;
  inkHex: string;
  lang: 'bn' | 'en';
  palette: ThemePalette;
  onSelectSignature: (paths: NormalizedPoint[][]) => void;
  onClose: () => void;
}

export const PdfSignatureModal: React.FC<PdfSignatureModalProps> = ({
  open,
  inkHex,
  lang,
  palette,
  onSelectSignature,
  onClose,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [savedList, setSavedList] = useState<SavedSignature[]>(() => loadSavedSignatures());
  const [paths, setPaths] = useState<NormalizedPoint[][]>([]);
  const [activePath, setActivePath] = useState<NormalizedPoint[] | null>(null);
  const activePointerRef = useRef<number | null>(null);

  if (!open || typeof document === 'undefined') return null;

  const getPt = (clientX: number, clientY: number): NormalizedPoint => {
    const el = padRef.current;
    if (!el) return [0.5, 0.5];
    const r = el.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))),
      Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height))),
    ];
  };

  const handleDoneDrawing = () => {
    const all = activePath && activePath.length > 1 ? [...paths, activePath] : paths;
    if (all.length === 0) return;
    const normalizedPaths = all.map((p) => simplifyPoints(p, 0.004));
    const nextItem: SavedSignature = {
      id: `sig-${Date.now()}`,
      paths: normalizedPaths,
      createdAt: Date.now(),
    };
    const nextList = [nextItem, ...savedList].slice(0, 6);
    setSavedList(nextList);
    persistSavedSignatures(nextList);
    setPaths([]);
    setActivePath(null);
    onSelectSignature(normalizedPaths);
  };

  const handleDeleteSaved = (id: string) => {
    const next = savedList.filter((s) => s.id !== id);
    setSavedList(next);
    persistSavedSignatures(next);
  };

  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center">
      <div className="fixed inset-0 bg-black/45" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        style={{ touchAction: 'manipulation' }}
        aria-label={lang === 'bn' ? 'স্বাক্ষর তৈরি করুন' : 'Signature'}
        className={`relative z-10 w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border-t sm:border shadow-2xl px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5 flex flex-col gap-3.5 ${palette.panelBg} ${palette.ink} ${palette.border}`}
      >
        <div
          className={`sm:hidden w-9 h-1 rounded-full mx-auto ${
            palette.isDark ? 'bg-white/20' : 'bg-black/15'
          }`}
          aria-hidden="true"
        />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PenTool className="w-4 h-4 text-[var(--brand)]" />
            <h2 className="text-sm font-display font-semibold">
              {lang === 'bn' ? 'স্বাক্ষর' : 'Signature'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ' : 'Close'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${palette.hoverBg}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Saved Signatures Quick Strip */}
        {savedList.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {savedList.map((sig) => (
              <div
                key={sig.id}
                className={`relative shrink-0 w-24 h-12 rounded-lg border flex items-center justify-center ${palette.border} ${palette.hoverBg}`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSignature(sig.paths)}
                  className="w-full h-full p-1.5 cursor-pointer"
                  aria-label={lang === 'bn' ? 'স্বাক্ষর যোগ করুন' : 'Insert saved signature'}
                >
                  <svg viewBox="0 0 1000 1000" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
                    {sig.paths.map((pts, idx) => (
                      <path
                        key={idx}
                        d={pointsToSmoothSvgPath(pts)}
                        fill="none"
                        stroke={inkHex}
                        strokeWidth={28}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSaved(sig.id)}
                  aria-label="Remove signature"
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--danger)] text-white flex items-center justify-center cursor-pointer shadow-xs"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Signature Drawing Surface */}
        <div
          ref={padRef}
          onPointerDown={(e) => {
            if (activePointerRef.current !== null) return;
            activePointerRef.current = e.pointerId;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
            setActivePath([getPt(e.clientX, e.clientY)]);
          }}
          onPointerMove={(e) => {
            if (activePointerRef.current !== e.pointerId || !activePath) return;
            setActivePath((prev) => (prev ? [...prev, getPt(e.clientX, e.clientY)] : null));
          }}
          onPointerUp={(e) => {
            if (activePointerRef.current !== e.pointerId) return;
            activePointerRef.current = null;
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {}
            if (activePath && activePath.length > 0) {
              setPaths((prev) => [...prev, activePath]);
            }
            setActivePath(null);
          }}
          onPointerCancel={() => {
            activePointerRef.current = null;
            setActivePath(null);
          }}
          className={`relative w-full h-44 rounded-xl border touch-none cursor-crosshair overflow-hidden ${palette.border} ${
            palette.isDark ? 'bg-[#1b1c20]' : 'bg-white'
          }`}
        >
          <div
            className={`absolute inset-x-6 bottom-8 border-b border-dashed pointer-events-none ${palette.border}`}
          />
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="w-full h-full pointer-events-none"
          >
            {paths.map((pts, idx) => (
              <path
                key={idx}
                d={pointsToSmoothSvgPath(pts)}
                fill="none"
                stroke={palette.isDark ? '#F5F5F7' : '#18181B'}
                strokeWidth={18}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {activePath && activePath.length > 0 && (
              <path
                d={pointsToSmoothSvgPath(activePath)}
                fill="none"
                stroke={palette.isDark ? '#F5F5F7' : '#18181B'}
                strokeWidth={18}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setPaths([]);
              setActivePath(null);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${palette.hoverBg}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'মুছুন' : 'Clear'}</span>
          </button>
          <button
            type="button"
            disabled={paths.length === 0}
            onClick={handleDoneDrawing}
            className="px-4 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold cursor-pointer disabled:opacity-40"
          >
            {lang === 'bn' ? 'পৃষ্ঠায় বসান' : 'Insert'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
