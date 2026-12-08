import React from 'react';
import type { Book } from '../../types';
import { useI18n } from '../../context/I18nContext';

interface BookDownloadSignatureProps {
  book: Pick<Book, 'title' | 'author' | 'category'>;
  signerName: string;
  phase: 'signing' | 'sealed';
}

/**
 * Ex-Libris Inkwell & Dip-Pen Book Signing Stage
 * Renders our cloth-bound book spread alongside a faceted inkpot (দোয়াত)
 * and fountain/dip pen (কলম) signing an ownership / copyright signature onto the folio.
 */
export const BookDownloadSignature: React.FC<BookDownloadSignatureProps> = ({
  book,
  signerName,
  phase,
}) => {
  const { lang } = useI18n();
  const isSealed = phase === 'sealed';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-fade-in"
    >
      <div className="relative w-full max-w-md folio-slice-lg folio-blend border border-[var(--line)]/75 shadow-2xl px-6 py-7 flex flex-col items-center gap-4 animate-scale-in">
        {/* Scholarly Ex-Libris Book + Inkpot + Dip Pen SVG Stage */}
        <div className="relative w-full max-w-[330px] aspect-[16/11] flex items-center justify-center">
          <svg
            viewBox="0 0 320 215"
            className="w-full h-full overflow-visible select-none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="folioCoverGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--brand)" />
                <stop offset="100%" stopColor="var(--brand-800)" />
              </linearGradient>
              <linearGradient id="folioPageLeftGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--surface)" />
                <stop offset="88%" stopColor="var(--surface)" />
                <stop offset="100%" stopColor="var(--line)" />
              </linearGradient>
              <linearGradient id="folioPageRightGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--line)" />
                <stop offset="10%" stopColor="var(--surface)" />
                <stop offset="100%" stopColor="var(--surface-subtle)" />
              </linearGradient>
              <linearGradient id="inkNibGold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#E6C97A" />
                <stop offset="55%" stopColor="#C49A45" />
                <stop offset="100%" stopColor="#8C6720" />
              </linearGradient>
            </defs>

            {/* Desk Grounding Shadow */}
            <ellipse
              cx="148"
              cy="192"
              rx="126"
              ry="11"
              fill="rgba(0,0,0,0.22)"
            />

            {/* Hardcover Cloth Book Binding ("আমাদের বই") */}
            <rect
              x="22"
              y="34"
              width="250"
              height="152"
              rx="6"
              fill="url(#folioCoverGrad)"
              stroke="var(--brand-900)"
              strokeWidth="1.4"
            />
            {/* Spine Gutter & Archival Gold Rule */}
            <rect x="142" y="34" width="10" height="152" fill="var(--brand-900)" opacity="0.55" />
            <rect x="27" y="40" width="240" height="140" rx="4" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="0.8" />

            {/* Left Open Folio Page (Our Book Title & Archival Lines) */}
            <path
              d="M 30 40 L 145 43 L 145 178 L 30 175 Z"
              fill="url(#folioPageLeftGrad)"
              stroke="var(--line)"
              strokeWidth="0.9"
            />
            {/* Page thickness stack left */}
            <path
              d="M 30 175 L 145 178 L 145 181 L 28 178 Z"
              fill="var(--surface-subtle)"
              stroke="var(--line)"
              strokeWidth="0.6"
            />

            {/* Left Page Editorial Header & Hairlines */}
            <rect x="44" y="54" width="24" height="2.2" rx="1" fill="var(--brand)" opacity="0.65" />
            <text
              x="44"
              y="72"
              fill="var(--ink)"
              fontSize="10.5"
              fontWeight="700"
              className="font-display"
            >
              {(book.title || 'e-bookBd').slice(0, 16)}
              {(book.title?.length || 0) > 16 ? '…' : ''}
            </text>
            <text
              x="44"
              y="86"
              fill="var(--muted)"
              fontSize="7.5"
            >
              {(book.author || 'e-bookBd Library').slice(0, 20)}
            </text>
            <line x1="44" y1="98" x2="132" y2="98" stroke="var(--line)" strokeWidth="1" />
            <line x1="44" y1="108" x2="128" y2="108" stroke="var(--line)" strokeWidth="0.9" opacity="0.8" />
            <line x1="44" y1="118" x2="130" y2="118" stroke="var(--line)" strokeWidth="0.9" opacity="0.8" />
            <line x1="44" y1="128" x2="118" y2="128" stroke="var(--line)" strokeWidth="0.9" opacity="0.7" />
            <line x1="44" y1="138" x2="124" y2="138" stroke="var(--line)" strokeWidth="0.9" opacity="0.65" />

            {/* Bookmark Ribbon in Spine */}
            <path
              d="M 145 178 L 145 198 L 149 193 L 153 198 L 153 178 Z"
              fill="var(--vote)"
            />

            {/* Right Open Folio Page (Ex-Libris / স্বত্বাধিকার স্বাক্ষর Page) */}
            <path
              d="M 149 43 L 264 40 L 264 175 L 149 178 Z"
              fill="url(#folioPageRightGrad)"
              stroke="var(--line)"
              strokeWidth="0.9"
            />
            <path
              d="M 149 178 L 264 175 L 266 178 L 149 181 Z"
              fill="var(--surface-subtle)"
              stroke="var(--line)"
              strokeWidth="0.6"
            />

            {/* Ex-Libris Inner Frame on Right Folio */}
            <rect
              x="160"
              y="52"
              width="92"
              height="114"
              rx="2"
              fill="none"
              stroke="var(--brand)"
              strokeOpacity="0.28"
              strokeWidth="0.9"
            />
            <text
              x="206"
              y="66"
              textAnchor="middle"
              fill="var(--brand)"
              fontSize="6.8"
              fontWeight="700"
              letterSpacing="1.2"
            >
              {lang === 'bn' ? 'স্বত্বাধিকার · EX LIBRIS' : 'EX LIBRIS · RIGHTS'}
            </text>
            <line x1="174" y1="73" x2="238" y2="73" stroke="var(--line)" strokeWidth="0.8" />

            {/* Signer Name */}
            <text
              x="206"
              y="91"
              textAnchor="middle"
              fill="var(--ink)"
              fontSize="8.5"
              fontWeight="600"
              className="font-display"
            >
              {(signerName || 'Reader').slice(0, 18)}
            </text>
            <line x1="170" y1="100" x2="242" y2="100" stroke="var(--line)" strokeWidth="0.6" strokeDasharray="2 2" />

            {/* Signature Baseline */}
            <line x1="168" y1="142" x2="244" y2="142" stroke="var(--muted)" strokeOpacity="0.45" strokeWidth="0.8" />
            <text
              x="206"
              y="153"
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="6.2"
            >
              {lang === 'bn' ? 'গ্রন্থাগার স্বাক্ষর' : 'Authorized Signature'}
            </text>

            {/* Animated Calligraphic Ink Signature ("দোয়াত-কলমের কালি দিয়ে স্বাক্ষর") */}
            <path
              className="ink-ceremony-stroke"
              d="M 171 134 C 176 121, 184 119, 186 132 C 188 140, 194 123, 200 127 C 204 130, 203 137, 210 132 C 216 127, 222 120, 226 129 C 229 135, 236 127, 241 124"
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              className="ink-ceremony-flourish"
              d="M 174 140 Q 208 135 242 138"
              fill="none"
              stroke="var(--brand)"
              strokeWidth="1.25"
              strokeLinecap="round"
              opacity="0.82"
            />

            {/* Authoritative Seal Stamp (Locks after signature) */}
            <g className="ink-ceremony-seal" transform="translate(232, 114)">
              <circle cx="0" cy="0" r="13" fill="var(--brand-50)" stroke="var(--brand)" strokeWidth="1.1" strokeOpacity="0.85" />
              <circle cx="0" cy="0" r="9.8" fill="none" stroke="var(--brand)" strokeWidth="0.6" strokeDasharray="1.8 1.4" />
              <path
                d="M -4 0.5 L -1.2 3.3 L 4.5 -2.8"
                fill="none"
                stroke="var(--brand)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>

            {/* Classic Faceted Inkwell / Doat ("দোয়াত") */}
            <g transform="translate(268, 86)">
              {/* Inkwell shadow */}
              <ellipse cx="16" cy="40" rx="16" ry="3.6" fill="rgba(0,0,0,0.22)" />
              {/* Faceted Glass Bottle Base */}
              <path
                d="M 4 17 L 9 11 L 23 11 L 28 17 L 30 35 C 30 37.5, 28 39, 25 39 L 7 39 C 4 39, 2 37.5, 2 35 Z"
                fill="var(--surface)"
                fillOpacity="0.92"
                stroke="var(--line)"
                strokeWidth="1.1"
              />
              {/* Deep Archival Ink Inside Doat */}
              <path
                d="M 4.5 22 C 11 20.5, 21 23.5, 27.5 22 L 28.5 34.5 C 28.5 36.2, 27 37.2, 25 37.2 L 7 37.2 C 5 37.2, 3.5 36.2, 3.5 34.5 Z"
                fill="var(--brand)"
                opacity="0.92"
              />
              {/* Brass Neck & Mouth */}
              <rect x="10" y="6.5" width="12" height="5" rx="1.2" fill="url(#inkNibGold)" stroke="#75551A" strokeWidth="0.7" />
              <ellipse cx="16" cy="6.5" rx="5.6" ry="1.8" fill="var(--brand-900)" />
              {/* Animated Ink Dip Ripple */}
              <ellipse
                cx="16"
                cy="6.5"
                rx="6.2"
                ry="2.2"
                fill="none"
                stroke="var(--brand-500)"
                strokeWidth="1.1"
                className="ink-ceremony-ripple"
              />
            </g>

            {/* Classic Dip / Fountain Pen ("দোয়াত-কলম") */}
            <g className="ink-ceremony-nib" transform="translate(195, 72)">
              {/* Pen Barrel */}
              <path
                d="M 10 34 L 46 -10 C 48.5 -13, 52 -10, 49.5 -6.5 L 15 38 Z"
                fill="var(--brand-900)"
                stroke="var(--brand-700)"
                strokeWidth="0.9"
              />
              {/* Gold Collar Band */}
              <path
                d="M 9.5 33.5 L 15.5 38.2 L 13.5 40.8 L 7.5 36 Z"
                fill="url(#inkNibGold)"
              />
              {/* Split Steel/Gold Nib */}
              <path
                d="M 8 36 L 13.5 40.5 L 2 45.5 Z"
                fill="url(#inkNibGold)"
                stroke="#6E5116"
                strokeWidth="0.6"
              />
              {/* Nib breather hole & ink slit */}
              <line x1="2.2" y1="45.2" x2="9.2" y2="39.2" stroke="var(--brand-950)" strokeWidth="0.7" />
              {/* Wet Ink Bead on Tip */}
              <circle
                cx="2.2"
                cy="45.5"
                r="1.9"
                fill="var(--brand)"
                className="ink-ceremony-drop"
              />
            </g>
          </svg>
        </div>

        {/* Minimal Dignified Caption */}
        <div className="flex flex-col items-center text-center gap-1">
          <p className="text-sm font-display font-bold text-[var(--ink)] tracking-tight">
            {isSealed
              ? lang === 'bn'
                ? 'স্বত্বাধিকার স্বাক্ষরিত · ডাউনলোড শুরু হচ্ছে'
                : 'Authorized · Starting Download'
              : lang === 'bn'
              ? 'স্বত্বাধিকার স্বাক্ষর করা হচ্ছে…'
              : 'Signing Ex-Libris Copy…'}
          </p>
          <p className="text-xs text-[var(--muted)] max-w-xs truncate">
            {book.title}
          </p>
        </div>
      </div>
    </div>
  );
};
