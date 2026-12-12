import React, { useState } from 'react';
import { Download, Share, PlusSquare, CheckCircle2, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useI18n } from '../../context/I18nContext';
import { Modal } from './Modal';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { lang } = useI18n();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const iosModal = (
    <Modal
      isOpen={showIOSGuide}
      onClose={() => setShowIOSGuide(false)}
      title={lang === 'bn' ? 'হোম স্ক্রিনে ইনস্টল করুন' : 'Install OpenShelf App'}
      maxWidth="sm"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)]">
          <BrandLogo variant="badge" className="w-12 h-12 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--ink)] font-display">OpenShelf</p>
            <p className="text-xs text-[var(--muted)]">
              {lang === 'bn'
                ? 'সাফারি থেকে দ্রুত অ্যাপ হিসেবে যুক্ত করুন'
                : 'Add to your iPhone or iPad Home Screen via Safari'}
            </p>
          </div>
        </div>

        <ol className="flex flex-col gap-3 text-xs sm:text-sm text-[var(--ink)]">
          <li className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <div className="flex-1 pt-0.5">
              <span>
                {lang === 'bn'
                  ? 'সাফারি টুলবারে শেয়ার আইকনে ট্যাপ করুন'
                  : 'Tap the Share button in Safari'}
              </span>
              <Share className="inline-block w-4 h-4 ml-1.5 text-[var(--brand)] align-text-bottom" aria-hidden="true" />
            </div>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <div className="flex-1 pt-0.5">
              <span>
                {lang === 'bn'
                  ? 'নিচে স্ক্রল করে "Add to Home Screen" বেছে নিন'
                  : 'Scroll down and tap "Add to Home Screen"'}
              </span>
              <PlusSquare className="inline-block w-4 h-4 ml-1.5 text-[var(--brand)] align-text-bottom" aria-hidden="true" />
            </div>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <div className="flex-1 pt-0.5">
              {lang === 'bn'
                ? 'উপরের ডানে "Add" চাপলেই অ্যাপ তৈরি হয়ে যাবে'
                : 'Tap "Add" in the top corner to install'}
            </div>
          </li>
        </ol>

        <Button type="button" variant="primary" size="md" fullWidth onClick={() => setShowIOSGuide(false)}>
          {lang === 'bn' ? 'বুঝেছি' : 'Got it'}
        </Button>
      </div>
    </Modal>
  );

  if (variant === 'header') {
    if (isInstalled || (!isInstallable && !isIOS)) return null;

    const label = lang === 'bn' ? 'অ্যাপ ইনস্টল করুন' : 'Install app';

    return (
      <>
        <button
          type="button"
          onClick={handleInstallClick}
          aria-label={label}
          title={label}
          className={`touch-press h-10 sm:h-11 px-3 vector-dock-control inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer ${className}`}
        >
          <Download className="w-4 h-4 shrink-0 text-[var(--brand)]" aria-hidden="true" />
          <span className="hidden md:inline whitespace-nowrap">
            {lang === 'bn' ? 'অ্যাপ' : 'Install'}
          </span>
        </button>
        {iosModal}
      </>
    );
  }

  // Card variant for ProfileScreen Reading & Appearance / Preferences panel
  return (
    <>
      <div className={`py-3.5 flex items-center justify-between gap-3 ${className}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo variant="badge" className="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-medium text-[var(--ink)] truncate">
              {lang === 'bn' ? 'অ্যাপ ইনস্টলেশন (PWA)' : 'App Installation (PWA)'}
            </p>
            <p className="text-[11px] text-[var(--muted)] truncate">
              {isInstalled
                ? (lang === 'bn' ? 'ডিভাইসে অ্যাপ হিসেবে ইনস্টল আছে' : 'Installed on this device')
                : isInstallable || isIOS
                ? (lang === 'bn' ? 'অফলাইন ও দ্রুত পঠনের জন্য ইনস্টল করুন' : 'Install for fast, app-like reading')
                : (lang === 'bn' ? 'ব্রাউজার মেনু থেকে "Install App" ব্যবহার করুন' : 'Installable from supported browser menus')}
            </p>
          </div>
        </div>

        {isInstalled ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--ok-bg)] text-[var(--ok)] text-xs font-semibold shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{lang === 'bn' ? 'ইনস্টলড' : 'Installed'}</span>
          </span>
        ) : isInstallable || isIOS ? (
          <button
            type="button"
            onClick={handleInstallClick}
            className="touch-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-xs font-semibold hover:opacity-92 transition-opacity shrink-0 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{lang === 'bn' ? 'ইনস্টল' : 'Install'}</span>
          </button>
        ) : null}
      </div>
      {iosModal}
    </>
  );
};
