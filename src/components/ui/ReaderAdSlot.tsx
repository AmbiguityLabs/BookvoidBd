/**
 * ReaderAdSlot
 * Dedicated, isolated inline Ad Slot rendered between PDF <canvas> pages
 * (e.g., every 3 pages in scroll mode or periodically in single-page mode).
 * Drop your AdSense / Adsterra / custom sponsorship script inside this component.
 */

import React from 'react';
import { useI18n } from '../../context/I18nContext';

export type ReaderTheme = 'light' | 'sepia' | 'dark';

interface ReaderAdSlotProps {
  slotIndex: number;
  afterPage: number;
  theme: ReaderTheme;
  compact?: boolean;
}

export const ReaderAdSlot: React.FC<ReaderAdSlotProps> = ({
  slotIndex,
  afterPage,
  theme,
  compact = false,
}) => {
  const { lang, formatNumber } = useI18n();

  const surfaceClass =
    theme === 'dark'
      ? 'bg-[#15181E] border-[#262B34] text-[#9AA0AA]'
      : theme === 'sepia'
      ? 'bg-[#E9DCBF]/80 border-[#D5C39E] text-[#6E5C3E]'
      : 'bg-[#FFFFFF]/85 border-[#E2DFD6] text-[#6A6C72]';

  const badgeClass =
    theme === 'dark'
      ? 'bg-[#212630] text-[#8A919C]'
      : theme === 'sepia'
      ? 'bg-[#DFCFAF] text-[#5F4E32]'
      : 'bg-[#F0EDE6] text-[#6A6C72]';

  return (
    <aside
      aria-label={lang === 'bn' ? 'বিজ্ঞাপন স্থান' : 'Sponsored slot'}
      data-reader-ad-slot={slotIndex}
      data-after-page={afterPage}
      className={`w-full max-w-[760px] mx-auto border border-dashed rounded-xl transition-colors select-none ${surfaceClass} ${
        compact ? 'px-4 py-2.5 my-2' : 'px-5 py-4 my-5 sm:my-6'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span
          className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-sm ${badgeClass}`}
        >
          {lang === 'bn' ? 'বিজ্ঞাপন' : 'Sponsored'}
        </span>
        <span className="text-[10px] opacity-70 tabular-nums">
          {lang === 'bn'
            ? `পৃষ্ঠা ${formatNumber(afterPage)} এর পর`
            : `After page ${formatNumber(afterPage)}`}
        </span>
      </div>

      {/* Replace this inner container with your ad network tag / slot */}
      <div
        id={`ebookbd-reader-ad-${slotIndex}`}
        className={`w-full flex items-center justify-center text-center ${
          compact ? 'min-h-[46px] mt-1.5' : 'min-h-[84px] sm:min-h-[96px] mt-2.5'
        }`}
      >
        <p className="text-xs opacity-75 max-w-md leading-relaxed">
          {lang === 'bn'
            ? 'বিনামূল্যে বাংলা ই-বুক লাইব্রেরি সচল রাখতে এখানে স্পনসরড বিজ্ঞাপন প্রদর্শিত হবে।'
            : 'Sponsored placement supporting free open-access Bengali PDFs.'}
        </p>
      </div>
    </aside>
  );
};
