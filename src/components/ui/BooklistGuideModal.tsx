import React from 'react';
import { BookPlus, Layers, Palette, Plus, Share2, Sparkles } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { useI18n } from '../../context/I18nContext';

interface BooklistGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateClick?: () => void;
}

export const BooklistGuideModal: React.FC<BooklistGuideModalProps> = ({
  isOpen,
  onClose,
  onCreateClick,
}) => {
  const { t, lang } = useI18n();

  const steps = [
    {
      icon: Palette,
      title: t.collections.guideStep1Title,
      desc: t.collections.guideStep1Desc,
      tint: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/25',
    },
    {
      icon: BookPlus,
      title: t.collections.guideStep2Title,
      desc: t.collections.guideStep2Desc,
      tint: 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/25',
    },
    {
      icon: Share2,
      title: t.collections.guideStep3Title,
      desc: t.collections.guideStep3Desc,
      tint: 'text-indigo-700 dark:text-indigo-300 bg-indigo-500/12 border-indigo-500/25',
    },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t.collections.guideTitle}
      maxWidth="lg"
    >
      <div className="flex flex-col gap-5">
        <div className="rounded-xl bg-[var(--surface-subtle)]/65 border border-[var(--line-subtle)] p-4 flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--brand)]/12 text-[var(--brand)] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-xs sm:text-sm text-[var(--ink)] font-medium leading-relaxed">
              {t.collections.guideSubtitle}
            </p>
            <p className="text-[11px] text-[var(--muted)]">
              {lang === 'bn'
                ? 'তৈরি করা পাবলিক বুকলিস্ট স্বয়ংক্রিয়ভাবে আপনার প্রোফাইল এবং ভিজিটর প্রোফাইলে প্রদর্শিত হবে।'
                : 'Public booklists automatically appear on your own profile and for every visitor viewing your public profile.'}
            </p>
          </div>
        </div>

        <ol className="flex flex-col gap-3">
          {steps.map((step, idx) => {
            const StepIcon = step.icon;
            return (
              <li
                key={idx}
                className="rounded-xl border border-[var(--line-subtle)] bg-[var(--surface)] p-4 flex items-start gap-3.5"
              >
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${step.tint}`}
                >
                  <StepIcon className="w-4 h-4" />
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <h4 className="text-sm font-display font-bold text-[var(--ink)]">
                    {step.title}
                  </h4>
                  <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-subtle)]/40 p-3.5 flex items-center gap-3 text-xs text-[var(--muted)]">
          <Layers className="w-4 h-4 text-[var(--brand)] shrink-0" />
          <span>
            {lang === 'bn'
              ? 'যেকোনো বুকলিস্টের ভেতরে “সংকলক” নামের উপর ক্লিক করেও ক্রিয়েটরের অন্যান্য পাবলিক বুকলিস্ট দেখা যায়।'
              : 'Click any curator name inside a booklist to visit their public profile and explore all their booklists.'}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--line-subtle)]">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t.states.close}
          </Button>
          {onCreateClick && (
            <Button
              type="button"
              variant="primary"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => {
                onClose();
                onCreateClick();
              }}
            >
              {t.collections.guideStartBtn}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
