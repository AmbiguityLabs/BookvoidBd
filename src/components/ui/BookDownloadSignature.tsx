import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';
import { BookCoverVisual } from './BookCard';

export type DownloadStage = 'verifying' | 'securing' | 'downloading' | 'handoff' | 'complete';

export interface BookDownloadSignatureProps {
  book: Pick<Book, 'title' | 'author' | 'cover_url'> &
    Partial<Pick<Book, 'category' | 'language' | 'pages'>>;
  signerName?: string;
  /** Real processing/download progress from 0 to 1 */
  targetProgress: number;
  stage?: DownloadStage;
  statusLabel: string;
  loadedBytes?: number;
  totalBytes?: number | null;
  speedBps?: number | null;
  onCancel?: () => void;
  onDismiss?: () => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function formatSpeed(bps: number, lang: 'bn' | 'en', formatNumber: (n: number | string) => string): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1024 * 1024) {
    const mb = (bps / (1024 * 1024)).toFixed(1);
    return `${formatNumber(mb)} ${lang === 'bn' ? 'MB/সে.' : 'MB/s'}`;
  }
  const kb = Math.max(1, Math.round(bps / 1024));
  return `${formatNumber(kb)} ${lang === 'bn' ? 'KB/সে.' : 'KB/s'}`;
}

/**
 * Editorial Progress & Fountain-Nib Baseline Indicator
 * Strictly synced to real network verification, ticket issuance, and byte stream timing.
 */
export const BookDownloadSignature: React.FC<BookDownloadSignatureProps> = ({
  book,
  targetProgress,
  stage = 'downloading',
  statusLabel,
  loadedBytes = 0,
  totalBytes = null,
  speedBps = null,
  onCancel,
  onDismiss,
}) => {
  const { lang, formatNumber, formatFileSize } = useI18n();

  const [displayProgress, setDisplayProgress] = useState(() => clamp01(targetProgress));
  const targetRef = useRef(clamp01(targetProgress));
  const stageRef = useRef<DownloadStage>(stage);
  const loadedRef = useRef(loadedBytes);

  targetRef.current = clamp01(targetProgress);
  stageRef.current = stage;
  loadedRef.current = loadedBytes;

  // Frame-rate independent, stage-aware timing synchronizer
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      setDisplayProgress((prev) => {
        const target = targetRef.current;
        const curStage = stageRef.current;

        // Reset cleanly if a new download restarted below current display
        if (target < prev - 0.15 && curStage !== 'complete' && curStage !== 'handoff') {
          return target;
        }

        // Gentle bounded progression while waiting on Turnstile / Ticket / TTFB
        // so the indicator never looks frozen before bytes start arriving
        let effectiveTarget = target;
        if (curStage === 'verifying') {
          effectiveTarget = Math.max(target, Math.min(0.14, prev + 0.045 * dt));
        } else if (curStage === 'securing') {
          effectiveTarget = Math.max(target, Math.min(0.27, prev + 0.065 * dt));
        } else if (curStage === 'downloading' && loadedRef.current === 0) {
          effectiveTarget = Math.max(target, Math.min(0.35, prev + 0.04 * dt));
        }

        const diff = effectiveTarget - prev;
        if (Math.abs(diff) < 0.0018) {
          return effectiveTarget;
        }

        // Fast tracking on real byte stream, smooth finish on handoff/complete
        const rate = curStage === 'handoff' ? 6.5 : curStage === 'complete' ? 11 : 14;
        const alpha = 1 - Math.exp(-rate * dt);
        return clamp01(prev + diff * alpha);
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const p = clamp01(displayProgress);
  const percentDisplay = Math.round(p * 100);
  const isFinished = (stage === 'complete' || stage === 'handoff') && p >= 0.99;

  const steps: Array<{ id: string; label: string; threshold: number; active: boolean; done: boolean }> = [
    {
      id: 'verify',
      label: lang === 'bn' ? 'যাচাই' : 'Verify',
      threshold: 0.15,
      done: p >= 0.15 || stage === 'securing' || stage === 'downloading' || stage === 'handoff' || stage === 'complete',
      active: stage === 'verifying' && p < 0.15,
    },
    {
      id: 'link',
      label: lang === 'bn' ? 'প্রস্তুতি' : 'Prepare',
      threshold: 0.28,
      done: p >= 0.28 || stage === 'downloading' || stage === 'handoff' || stage === 'complete',
      active: stage === 'securing' || (p >= 0.15 && p < 0.28 && stage !== 'downloading'),
    },
    {
      id: 'save',
      label: lang === 'bn' ? 'সংগ্রহ' : 'Download',
      threshold: 1,
      done: isFinished,
      active: !isFinished && (stage === 'downloading' || stage === 'handoff' || stage === 'complete'),
    },
  ];

  const speedText = speedBps && speedBps > 0 && stage === 'downloading'
    ? formatSpeed(speedBps, lang, formatNumber)
    : '';

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5 flex flex-col gap-3.5 animate-fade-in shadow-2xs"
    >
      {/* Top Row: Book Cover + Real Title/Meta + Live Percentage */}
      <div className="flex items-center justify-between gap-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 aspect-[2/3] rounded-r-md rounded-l-[2px] overflow-hidden shrink-0 border border-[var(--line)] book-spine-effect">
            <BookCoverVisual
              book={{
                ...book,
                category: book.category ?? '',
                language: book.language ?? 'bn',
                pages: book.pages ?? null,
              }}
              size="sm"
            />
          </div>

          <div className="flex flex-col min-w-0">
            <p className="text-sm font-bold font-display text-[var(--ink)] truncate">
              {book.title}
            </p>
            <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums flex-wrap mt-0.5">
              <span className="font-medium text-[var(--ink)]">{statusLabel}</span>
              {totalBytes && totalBytes > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {stage === 'downloading' && loadedBytes > 0
                      ? `${formatFileSize(loadedBytes)} / ${formatFileSize(totalBytes)}`
                      : formatFileSize(totalBytes)}
                  </span>
                </>
              ) : loadedBytes > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatFileSize(loadedBytes)}</span>
                </>
              ) : null}
              {speedText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--text-muted)]">{speedText}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
          {isFinished ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ok)]">
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{formatNumber(100)}%</span>
              </span>
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Dismiss'}
                  className="w-7 h-7 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <>
              <span className="text-base sm:text-lg font-display font-bold text-[var(--ink)]">
                {formatNumber(percentDisplay)}%
              </span>
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-2.5 py-1 rounded-lg border border-[var(--line)] text-xs font-medium text-[var(--muted)] hover:text-[var(--danger)] hover:border-[var(--danger)]/40 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Synchronized Ink-Nib Baseline Track */}
      <div className="relative pt-3">
        <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] border border-[var(--line-subtle)] overflow-hidden">
          <div
            className={`h-full rounded-full ${
              isFinished ? 'bg-[var(--ok)]' : 'bg-[var(--brand)]'
            }`}
            style={{ width: `${Math.max(2, percentDisplay)}%` }}
          />
        </div>

        {/* Minimalist Fountain Pen Nib Gliding Exactly on the Active Baseline Tip */}
        {!isFinished && p > 0.01 && (
          <div
            aria-hidden="true"
            className="absolute -top-0.5 -translate-x-[2px] pointer-events-none"
            style={{ left: `${Math.min(98, Math.max(2, p * 100))}%` }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 20 20"
              className="drop-shadow-2xs origin-bottom-left rotate-[22deg]"
            >
              <path
                d="M 2 18 L 6 8 L 11 4 L 16 9 L 12 14 Z"
                fill="var(--brand)"
                stroke="var(--surface)"
                strokeWidth="1"
                strokeLinejoin="round"
              />
              <line x1="2" y1="18" x2="9.5" y2="10.5" stroke="var(--surface)" strokeWidth="1" />
              <circle cx="10.2" cy="9.8" r="1.1" fill="var(--surface)" />
            </svg>
          </div>
        )}
      </div>

      {/* Honest 3-Stage Stepper Legend */}
      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
        {steps.map((s, idx) => (
          <div
            key={s.id}
            className={`flex items-center gap-1.5 ${
              s.done
                ? 'text-[var(--ok)] font-medium'
                : s.active
                ? 'text-[var(--ink)] font-semibold'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 border ${
                s.done
                  ? 'bg-[var(--ok-bg)] border-[var(--ok)]/30 text-[var(--ok)]'
                  : s.active
                  ? 'bg-[var(--brand-50)] border-[var(--brand)]/40 text-[var(--brand)]'
                  : 'bg-[var(--surface-subtle)] border-[var(--line)] text-[var(--text-muted)]'
              }`}
            >
              {s.done ? <Check className="w-2.5 h-2.5" aria-hidden="true" /> : formatNumber(idx + 1)}
            </span>
            <span>{s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
