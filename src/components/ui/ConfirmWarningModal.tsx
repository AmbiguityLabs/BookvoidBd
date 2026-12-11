import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { useI18n } from '../../context/I18nContext';

export type SensitiveWarningTone = 'danger' | 'warning';

export interface ConfirmWarningModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  targetLabel?: string | null;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: SensitiveWarningTone;
  isLoading?: boolean;
}

export const ConfirmWarningModal: React.FC<ConfirmWarningModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  targetLabel,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  isLoading = false,
}) => {
  const { t, lang } = useI18n();
  const isDanger = tone === 'danger';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth="sm">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDanger
                ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isDanger ? (
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0 flex-1 flex flex-col gap-1.5">
            {targetLabel && (
              <p className="text-sm font-display font-bold text-[var(--ink)] break-words">
                {targetLabel}
              </p>
            )}
            <p className="text-sm text-[var(--muted)] leading-relaxed">{description}</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line-subtle)]">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={isLoading}
            className="whitespace-nowrap shrink-0"
          >
            {cancelLabel || t.states.cancel}
          </Button>
          <Button
            type="button"
            variant={isDanger ? 'danger' : 'primary'}
            loading={isLoading}
            onClick={onConfirm}
            className="whitespace-nowrap shrink-0"
          >
            {confirmLabel ||
              (lang === 'bn' ? 'নিশ্চিত ও পরিবর্তন করুন' : 'Confirm change')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

/**
 * Reusable double-click / double-tap arming hook for ALL sensitive or destructive actions.
 *
 * - 1st click/tap arms the target action for `armWindowMs` (default 2800ms) with a visible prompt.
 * - 2nd click/tap within the window OR native desktop double-click fires `onConfirmed` once.
 * - Deduplicates rapid click + dblclick events so the warning modal only opens once.
 */
export function useDoubleClickConfirm(armWindowMs = 2800) {
  const [armedId, setArmedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastFiredRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    clearTimer();
    setArmedId(null);
  }, [clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  const fireOnce = useCallback(
    (onConfirmed: () => void) => {
      const now = Date.now();
      if (now - lastFiredRef.current < 350) return;
      lastFiredRef.current = now;
      clearTimer();
      setArmedId(null);
      onConfirmed();
    },
    [clearTimer]
  );

  const trigger = useCallback(
    (id: string, onConfirmed: () => void) => {
      if (armedId === id) {
        fireOnce(onConfirmed);
        return;
      }
      clearTimer();
      setArmedId(id);
      timerRef.current = window.setTimeout(() => {
        setArmedId((cur) => (cur === id ? null : cur));
      }, armWindowMs);
    },
    [armedId, armWindowMs, clearTimer, fireOnce]
  );

  const onDoubleClick = useCallback(
    (_id: string, onConfirmed: () => void) => {
      fireOnce(onConfirmed);
    },
    [fireOnce]
  );

  const isArmed = useCallback((id: string) => armedId === id, [armedId]);

  return {
    armedId,
    isArmed,
    trigger,
    onDoubleClick,
    reset,
  };
}
