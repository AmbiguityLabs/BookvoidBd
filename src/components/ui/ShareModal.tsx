/**
 * e-bookBd - Ultra Modern Details Share Handler & Modal
 * Integrates Web Share API (navigator.share) for one-click native sharing
 * along with sleek direct-share shortcuts for WhatsApp, Facebook, Telegram, Twitter/X, LinkedIn, and Copy Link.
 */

import React, { useState } from 'react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';
import { useAppConfig } from '../../context/AppConfigContext';
import { WORKER_BASE_URL } from '../../api/config';
import { BookCoverVisual } from './BookCard';

interface ShareModalProps {
  book: Book;
  isOpen: boolean;
  onClose: () => void;
  onToast?: (message: string) => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  book,
  isOpen,
  onClose,
  onToast,
}) => {
  const { lang, formatNumber } = useI18n();
  const { config } = useAppConfig();
  const [copied, setCopied] = useState(false);
  const [showEmbed, setShowEmbed] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);

  if (!isOpen) return null;

  const embedCode = `<iframe src="${WORKER_BASE_URL.replace(/\/$/, '')}/embed/${book.id}?m=download&th=light" width="100%" height="64" style="border:0;border-radius:10px;" loading="lazy" title="${(book.title || 'e-bookBd').replace(/"/g, '&quot;')}"></iframe>`;

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard?.writeText(embedCode);
      setEmbedCopied(true);
      onToast?.(lang === 'bn' ? 'এম্বেড কোড কপি হয়েছে!' : 'Embed code copied!');
      setTimeout(() => setEmbedCopied(false), 2500);
    } catch {}
  };

  // Build clean canonical URL and share metadata
  const shareUrl = `${window.location.origin}${window.location.pathname}#/book/${book.id}`;
  const shareTitle = `${book.title}${book.author ? ` — ${book.author}` : ''} | e-bookBd`;
  const shareText = lang === 'bn'
    ? `"${book.title}"${book.author ? ` (${book.author})` : ''} — e-bookBd বাংলা ই-বুক লাইব্রেরিতে বিনামূল্যে পড়ুন ও ডাউনলোড করুন।`
    : `Read & download "${book.title}"${book.author ? ` by ${book.author}` : ''} for free on e-bookBd Bengali PDF Library.`;

  // Native Web Share API
  const canNativeShare = typeof navigator !== 'undefined' && !!navigator.share;

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: shareTitle,
        text: shareText,
        url: shareUrl,
      });
      if (onToast) {
        onToast(lang === 'bn' ? 'সফলভাবে শেয়ার করা হয়েছে!' : 'Shared successfully!');
      }
      onClose();
    } catch (err: any) {
      // Ignore user cancellation (AbortError)
      if (err?.name !== 'AbortError') {
        console.warn('Native share failed:', err);
      }
    }
  };

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = shareUrl;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopied(true);
      if (onToast) {
        onToast(lang === 'bn' ? 'লিংক কপি করা হয়েছে!' : 'Link copied to clipboard!');
      }
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      console.warn('Clipboard copy error:', err);
    }
  };

  const shareChannels = [
    {
      name: 'WhatsApp',
      icon: (
        <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
          <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.007c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86.173.086.275.072.376-.043.101-.116.433-.506.549-.68.116-.173.231-.145.39-.086s1.011.477 1.184.564.289.13.332.202c.043.073.043.419-.101.824z" />
          <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2 22l4.98-1.306A9.957 9.957 0 0012 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18.2a8.17 8.17 0 01-4.347-1.248l-.312-.186-2.962.777.791-2.887-.204-.325A8.17 8.17 0 1112 20.2z" />
        </svg>
      ),
      bg: 'bg-[#25D366] hover:bg-[#20BD5A]',
      action: () => {
        const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      },
    },
    {
      name: 'Facebook',
      icon: (
        <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      ),
      bg: 'bg-[#1877F2] hover:bg-[#166FE5]',
      action: () => {
        const url = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
        window.open(url, '_blank', 'noopener,noreferrer,width=600,height=500');
      },
    },
    {
      name: 'Telegram',
      icon: (
        <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z" />
        </svg>
      ),
      bg: 'bg-[#229ED9] hover:bg-[#1D8BC0]',
      action: () => {
        const url = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      },
    },
    {
      name: 'X (Twitter)',
      icon: (
        <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 24 24">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      ),
      bg: 'bg-black hover:bg-neutral-800 dark:bg-neutral-800 dark:hover:bg-neutral-700',
      action: () => {
        const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
        window.open(url, '_blank', 'noopener,noreferrer,width=600,height=450');
      },
    },
    {
      name: 'LinkedIn',
      icon: (
        <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
          <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.2V10.9H6.46M7.83 6.45a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z" />
        </svg>
      ),
      bg: 'bg-[#0A66C2] hover:bg-[#095196]',
      action: () => {
        const url = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      },
    },
    {
      name: 'Email',
      icon: (
        <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
      bg: 'bg-[#EA4335] hover:bg-[#D93025]',
      action: () => {
        const url = `mailto:?subject=${encodeURIComponent(shareTitle)}&body=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`;
        window.location.href = url;
      },
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md folio-blend text-[var(--ink)] border border-[var(--line)]/70 rounded-[28px_10px_28px_10px] shadow-elevated p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[var(--brand)]/10 text-[var(--brand)] flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
              </svg>
            </div>
            <h2 id="share-modal-title" className="text-base sm:text-lg font-bold font-display tracking-tight text-[var(--ink)]">
              {lang === 'bn' ? 'শেয়ার করুন' : 'Share'}
            </h2>
          </div>

          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Book Preview Card */}
        <div className="p-3.5 folio-slice-sm bg-[var(--surface-subtle)]/65 flex items-center gap-3.5">
          <div className="w-11 aspect-[2/3] rounded-r-lg rounded-l-[2px] overflow-hidden border border-[var(--line)] shrink-0 book-spine-effect">
            <BookCoverVisual book={book} size="sm" />
          </div>

          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-[11px] font-semibold text-[var(--brand)] truncate">
              {book.category || (lang === 'bn' ? 'বই' : 'Book')}
            </span>
            <h3 className="text-sm font-bold text-[var(--ink)] truncate font-display">
              {book.title}
            </h3>
            {book.author && (
              <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                {book.author}
              </p>
            )}
            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
              {book.pages && <span>{formatNumber(book.pages)} {lang === 'bn' ? 'পৃষ্ঠা' : 'pp'}</span>}
              {book.pages && <span aria-hidden="true">·</span>}
              <span>{(book.size_bytes / (1024 * 1024)).toFixed(1)} MB</span>
            </div>
          </div>
        </div>

        {/* Primary Action: Native Device Share (if supported) */}
        {canNativeShare && (
          <button
            type="button"
            onClick={handleNativeShare}
            className="w-full min-h-[44px] py-2.5 px-5 rounded-full font-semibold text-xs sm:text-sm bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-95 transition-opacity flex items-center justify-center gap-2 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
            </svg>
            <span>{lang === 'bn' ? 'অ্যাপে শেয়ার করুন' : 'Share via...'}</span>
          </button>
        )}

        {/* Platform Share Shortcuts Grid */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {shareChannels.map((channel) => (
            <button
              key={channel.name}
              type="button"
              onClick={channel.action}
              className="group flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-2xl bg-[var(--surface-subtle)]/40 hover:bg-[var(--surface-subtle)] transition-colors text-center cursor-pointer touch-press"
              title={channel.name}
            >
              <div className={`w-10 h-10 rounded-full ${channel.bg} flex items-center justify-center transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:scale-105`}>
                {channel.icon}
              </div>
              <span className="text-[11px] font-medium text-[var(--ink)] truncate max-w-full">
                {channel.name}
              </span>
            </button>
          ))}
        </div>

        {/* Copy Link Strip */}
        <div className="flex flex-col gap-1.5 pt-1">
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.target.select()}
              className="flex-1 min-w-0 px-4 py-2 rounded-full bg-[var(--surface-subtle)]/65 border border-[var(--line)]/75 text-xs font-mono text-[var(--ink)] focus:outline-hidden focus:border-[var(--brand)] select-all"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              className={`px-4 py-2 rounded-full text-xs font-semibold shrink-0 transition-all flex items-center gap-1.5 cursor-pointer touch-press ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[var(--surface-subtle)] text-[var(--ink)] border border-[var(--line)]/75 hover:border-[var(--brand)]'
              }`}
            >
              {copied ? (
                <>
                  <svg className="w-3.5 h-3.5 animate-check-draw" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>{lang === 'bn' ? 'কপি হয়েছে' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                </>
              )}
            </button>
          </div>

          {config.embed?.enabled && (
            <div className="pt-2 border-t border-[var(--line)]/60 mt-1 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowEmbed((v) => !v)}
                className="text-left text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer w-fit"
              >
                {showEmbed
                  ? lang === 'bn'
                    ? 'এম্বেড কোড লুকান ▴'
                    : 'Hide embed code ▴'
                  : lang === 'bn'
                  ? 'ওয়েবসাইটে এম্বেড করুন ▾'
                  : 'Embed on your website ▾'}
              </button>
              {showEmbed && (
                <div className="flex flex-col gap-1.5">
                  <textarea
                    readOnly
                    rows={2}
                    value={embedCode}
                    onFocus={(e) => e.target.select()}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface-subtle)]/75 border border-[var(--line)]/75 text-[11px] font-mono text-[var(--ink)] focus:outline-hidden focus:border-[var(--brand)] resize-none select-all"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleCopyEmbed}
                      className="px-3.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--surface-subtle)] border border-[var(--line)] hover:border-[var(--brand)] text-[var(--ink)] cursor-pointer"
                    >
                      {embedCopied
                        ? lang === 'bn'
                          ? 'কপি হয়েছে ✓'
                          : 'Copied ✓'
                        : lang === 'bn'
                        ? 'এম্বেড কোড কপি'
                        : 'Copy Embed Code'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
