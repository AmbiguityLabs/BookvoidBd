import React from 'react';
import { BookOpen, Bookmark, ListVideo } from 'lucide-react';
import type {
  BookCollection,
  CollectionAccentTone,
  CollectionKind,
} from '../../types';
import { useI18n } from '../../context/I18nContext';
import type { TranslationDict } from '../../i18n/en';
import { AnimatedIcon } from './AnimatedIcon';

const TONE_SURFACES: Record<
  CollectionAccentTone,
  { bg: string; spine: string; text: string; border: string }
> = {
  evergreen: {
    bg: 'from-[#0F5E54] to-[#08342F]',
    spine: 'bg-[#062622]',
    text: 'text-[#F3F8F6]',
    border: 'border-[#197C6F]/40',
  },
  rust: {
    bg: 'from-[#9A3412] to-[#5C1D09]',
    spine: 'bg-[#421305]',
    text: 'text-[#FFF7F2]',
    border: 'border-[#C2410C]/40',
  },
  indigo: {
    bg: 'from-[#364FC7] to-[#1C2866]',
    spine: 'bg-[#121B47]',
    text: 'text-[#F4F6FF]',
    border: 'border-[#4C6EF5]/40',
  },
  amber: {
    bg: 'from-[#92400E] to-[#451A03]',
    spine: 'bg-[#321202]',
    text: 'text-[#FFFBEB]',
    border: 'border-[#D97706]/40',
  },
  crimson: {
    bg: 'from-[#881337] to-[#4C0519]',
    spine: 'bg-[#360311]',
    text: 'text-[#FFF1F2]',
    border: 'border-[#E11D48]/40',
  },
};

export function getCollectionKindLabel(kind: CollectionKind, t: TranslationDict): string {
  switch (kind) {
    case 'series':
      return t.collections.kindSeries;
    case 'somogro':
      return t.collections.kindSomogro;
    case 'curated':
      return t.collections.kindCurated;
    case 'reading_list':
      return t.collections.kindReadingList;
    default:
      return t.collections.kindSeries;
  }
}

const SPINE_CLOTH_COLORS = [
  'bg-[#134E4A] text-[#ECFDF5]',
  'bg-[#7C2D12] text-[#FFF7ED]',
  'bg-[#1E3A8A] text-[#EFF6FF]',
  'bg-[#78350F] text-[#FFFBEB]',
  'bg-[#881337] text-[#FFF1F2]',
  'bg-[#0F4C5C] text-[#F0FDFA]',
  'bg-[#3F4E4F] text-[#F8FAFC]',
  'bg-[#581C87] text-[#FAF5FF]',
  'bg-[#365314] text-[#F7FEE7]',
  'bg-[#9A3412] text-[#FFF7ED]',
];

interface SpineItem {
  book_id: string;
  title: string;
  author?: string;
  cover_url: string | null;
}

interface CollectionSpineStackProps {
  collection: BookCollection;
  size?: 'sm' | 'md' | 'lg';
  showPlaylistOverlay?: boolean;
  borderless?: boolean;
}

export const CollectionSpineStack: React.FC<CollectionSpineStackProps> = ({
  collection,
  size = 'md',
  showPlaylistOverlay = size !== 'lg',
  borderless = true,
}) => {
  const { t, formatNumber } = useI18n();
  const tone = TONE_SURFACES[collection.accent_tone || 'evergreen'] || TONE_SURFACES.evergreen;
  const rawCovers = collection.preview_covers || [];

  // Guarantee every book in the booklist (up to 150) has a visible representation,
  // even if RPC preview_covers was capped or pending full hydration.
  const targetCount = Math.max(rawCovers.length, Math.min(collection.book_count || 0, 150));
  const allVolumes: SpineItem[] = React.useMemo(() => {
    const out: SpineItem[] = rawCovers.map((c) => ({
      book_id: c.book_id,
      title: c.title,
      author: c.author,
      cover_url: c.cover_url,
    }));
    for (let i = out.length; i < targetCount; i++) {
      out.push({
        book_id: `vol-${i}`,
        title: `${collection.name} #${i + 1}`,
        author: collection.author_focus || '',
        cover_url: null,
      });
    }
    return out;
  }, [rawCovers, targetCount, collection.name, collection.author_focus]);

  const heightCls =
    size === 'lg' ? 'h-56 sm:h-64' : size === 'sm' ? 'h-32' : 'h-40';

  const cardW =
    size === 'lg' ? 'w-28 sm:w-32' : size === 'sm' ? 'w-16' : 'w-20 sm:w-22';

  const playlistOverlay = showPlaylistOverlay && (
    <>
      <div
        className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 via-black/15 to-transparent pointer-events-none z-20"
        aria-hidden="true"
      />
      <div className="absolute bottom-2.5 right-2.5 z-30 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0B1110]/88 text-white text-[11px] font-semibold tabular-nums shadow-xs">
        <AnimatedIcon icon={ListVideo} motion="float" hoverOnly className="w-3.5 h-3.5 shrink-0" />
        <span>{t.collections.booksCount(formatNumber(collection.book_count || allVolumes.length))}</span>
      </div>
      <div className="hidden sm:flex absolute inset-0 z-30 items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0B1110]/88 text-white text-xs font-semibold shadow-sm">
          <AnimatedIcon icon={BookOpen} motion="flutter" className="w-3.5 h-3.5" />
          <span>{t.collections.startPlaylist}</span>
        </span>
      </div>
    </>
  );

  if (collection.cover_url) {
    return (
      <div
        className={`relative w-full ${heightCls} bg-[var(--surface-subtle)] ${borderless ? '' : 'border-b border-[var(--line-subtle)]'} overflow-hidden flex items-center justify-center`}
      >
        <img
          src={collection.cover_url}
          alt={collection.name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
        />
        {playlistOverlay}
      </div>
    );
  }

  // Split 17+ volumes into 2 or 3 warm library shelves so every single volume stays cleanly visible
  const renderShelfVolume = (item: SpineItem, idx: number, compact: boolean, rowLen: number) => {
    const cloth = SPINE_CLOTH_COLORS[idx % SPINE_CLOTH_COLORS.length];
    const isTall = idx % 3 !== 1;
    const hPct = isTall ? 'h-[94%]' : 'h-[84%]';
    const showThumbnail = Boolean(item.cover_url) && rowLen <= 40;
    const overlapCls = rowLen <= 12 ? '-ml-1.5 first:ml-0' : rowLen <= 28 ? '-ml-0.5 first:ml-0' : 'ml-px first:ml-0';

    return (
      <div
        key={`${item.book_id}-${idx}`}
        title={item.title}
        className={`relative flex-1 min-w-[3px] ${compact ? 'max-w-[26px]' : 'max-w-[44px]'} ${hPct} ${overlapCls} rounded-t-[2px] rounded-b-[1px] overflow-hidden shadow-[1px_0_2px_rgba(0,0,0,0.22)] ring-1 ring-black/10 transition-transform duration-150 group-hover:-translate-y-0.5`}
      >
        {item.cover_url && showThumbnail ? (
          <>
            <img
              src={item.cover_url}
              alt={item.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-left"
            />
            <div className="absolute inset-y-0 left-0 w-[2px] bg-black/25 pointer-events-none" />
          </>
        ) : item.cover_url ? (
          <div
            className="w-full h-full bg-cover bg-left relative"
            style={{ backgroundImage: `url(${item.cover_url})` }}
          >
            <div className="absolute inset-y-0 left-0 w-[1.5px] bg-black/30" />
          </div>
        ) : (
          <div className={`w-full h-full ${cloth} relative flex flex-col justify-between p-0.5`}>
            <div className="w-full h-[2px] bg-white/25 rounded-full mt-0.5" />
            <div className="w-full h-[1.5px] bg-black/25 rounded-full mb-0.5" />
          </div>
        )}
      </div>
    );
  };

  const volumeCount = allVolumes.length;

  // Tiered full-catalog shelf rendering (4..16 = panoramic cascading shelf, 17..150 = 2-3 tiered library wall)
  if (volumeCount >= 4) {
    const tiers = volumeCount >= 48 ? 3 : volumeCount >= 17 ? 2 : 1;
    const chunkSize = Math.ceil(volumeCount / tiers);
    const rows: SpineItem[][] = [];
    for (let r = 0; r < tiers; r++) {
      const slice = allVolumes.slice(r * chunkSize, (r + 1) * chunkSize);
      if (slice.length > 0) rows.push(slice);
    }
    const leadCover = allVolumes.find((v) => v.cover_url) || allVolumes[0];

    return (
      <div
        className={`relative w-full ${heightCls} bg-[var(--surface-subtle)] ${borderless ? '' : 'border-b border-[var(--line-subtle)]'} overflow-hidden flex flex-col justify-between p-2.5 sm:p-3 select-none`}
      >
        {/* Subtle warm ambient backdrop */}
        <div
          className="absolute inset-0 bg-gradient-to-br from-[var(--brand)]/[0.06] via-transparent to-black/[0.04] pointer-events-none"
          aria-hidden="true"
        />

        {/* Bookshelf rows displaying EVERY book slice */}
        <div className="relative z-10 flex-1 flex flex-col justify-end gap-1.5 min-h-0">
          {rows.map((row, rowIdx) => (
            <div key={rowIdx} className="flex-1 min-h-0 flex flex-col justify-end">
              <div className="flex items-end justify-center w-full h-full px-1">
                {row.map((item, itemIdx) =>
                  renderShelfVolume(item, rowIdx * chunkSize + itemIdx, tiers > 1, row.length)
                )}
              </div>
              <div
                className="h-[3px] w-full rounded-full bg-[var(--line-strong)]/60 shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                aria-hidden="true"
              />
            </div>
          ))}
        </div>

        {/* Floating lead volume medallion in bottom-left so playlist hero cover still pops */}
        {leadCover && (
          <div
            className={`absolute left-2.5 bottom-2.5 z-20 ${size === 'lg' ? 'w-14' : size === 'sm' ? 'w-9' : 'w-11'} aspect-[2/3] rounded-[3px] shadow-md ring-2 ring-[var(--surface)] overflow-hidden bg-[var(--surface)] transition-transform duration-200 group-hover:scale-105`}
            aria-hidden="true"
          >
            {leadCover.cover_url ? (
              <img
                src={leadCover.cover_url}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className={`w-full h-full bg-gradient-to-br ${tone.bg} ${tone.text} p-1 flex items-end`}>
                <span className="text-[7px] font-bold line-clamp-2 leading-tight">{collection.name}</span>
              </div>
            )}
          </div>
        )}

        {playlistOverlay}
      </div>
    );
  }

  return (
    <div
      className={`relative w-full ${heightCls} bg-[var(--surface-subtle)] ${borderless ? '' : 'border-b border-[var(--line-subtle)]'} overflow-hidden flex items-center justify-center px-4 select-none`}
    >
      {allVolumes.length > 0 ? (
        <div className="relative flex items-end justify-center h-[82%] w-full max-w-[260px]">
          {/* Back right volume */}
          {allVolumes[2] && (
            <div
              title={allVolumes[2].title}
              className={`${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] shadow-sm overflow-hidden translate-x-7 translate-y-1 rotate-6 opacity-90 bg-[var(--surface)] transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-8`}
            >
              {allVolumes[2].cover_url ? (
                <img
                  src={allVolumes[2].cover_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className={`w-full h-full bg-gradient-to-br ${tone.bg} ${tone.text} p-2 flex flex-col justify-end`}>
                  <span className="text-[9px] font-display font-bold line-clamp-2 leading-tight">
                    {allVolumes[2].title}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Back left volume */}
          {allVolumes[1] && (
            <div
              title={allVolumes[1].title}
              className={`${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] shadow-sm overflow-hidden -translate-x-7 translate-y-1 -rotate-6 opacity-95 bg-[var(--surface)] transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-x-8`}
            >
              {allVolumes[1].cover_url ? (
                <img
                  src={allVolumes[1].cover_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className={`w-full h-full bg-gradient-to-br ${tone.bg} ${tone.text} p-2 flex flex-col justify-end`}>
                  <span className="text-[9px] font-display font-bold line-clamp-2 leading-tight">
                    {allVolumes[1].title}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Center front volume */}
          <div
            title={allVolumes[0].title}
            className={`relative z-10 ${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] shadow-md overflow-hidden bg-[var(--surface)] transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5`}
          >
            {allVolumes[0].cover_url ? (
              <img
                src={allVolumes[0].cover_url}
                alt={allVolumes[0].title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className={`w-full h-full bg-gradient-to-br ${tone.bg} ${tone.text} p-2.5 flex flex-col justify-between relative`}>
                <div className={`absolute inset-y-0 left-0 w-1.5 ${tone.spine}`} />
                <span className="text-[9px] opacity-80 pl-1.5 truncate">
                  {allVolumes[0].author || collection.author_focus || ''}
                </span>
                <span className="text-[11px] font-display font-bold line-clamp-3 leading-snug pl-1.5">
                  {allVolumes[0].title}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Typographic Archival Linen Volume Fallback */
        <div
          className={`relative ${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] bg-gradient-to-br ${tone.bg} ${tone.text} shadow-md p-3 flex flex-col justify-between overflow-hidden`}
        >
          <div className={`absolute inset-y-0 left-0 w-2 ${tone.spine}`} aria-hidden="true" />
          <div className="pl-2 flex items-center justify-between opacity-75">
            <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-3.5 h-3.5" />
          </div>
          <div className="pl-2 flex flex-col gap-1">
            <span className="text-xs font-display font-bold leading-snug line-clamp-3">
              {collection.name}
            </span>
            {collection.author_focus && (
              <span className="text-[10px] opacity-80 truncate">
                {collection.author_focus}
              </span>
            )}
          </div>
        </div>
      )}
      {playlistOverlay}
    </div>
  );
};

interface CollectionCardProps {
  collection: BookCollection;
  onSelect: (collection: BookCollection) => void;
  frameless?: boolean;
}

export const CollectionCard: React.FC<CollectionCardProps> = ({
  collection,
  onSelect,
  frameless = true,
}) => {
  const { t, formatNumber } = useI18n();
  const kindLabel = getCollectionKindLabel(collection.kind, t);

  if (frameless) {
    return (
      <button
        type="button"
        onClick={() => onSelect(collection)}
        className="group touch-press w-full min-w-0 text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-xl"
      >
        <div className="w-full rounded-xl overflow-hidden">
          <CollectionSpineStack collection={collection} size="md" borderless />
        </div>

        <div className="flex flex-col gap-1 min-w-0 w-full px-0.5">
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums min-w-0">
            <span className="font-semibold text-[var(--brand)] shrink-0">{kindLabel}</span>
            {collection.author_focus && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{collection.author_focus}</span>
              </>
            )}
          </div>

          <h3 className="text-sm sm:text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug">
            {collection.name}
          </h3>

          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
            <span className="truncate">
              {collection.isSamplePreview
                ? t.collections.samplePreviewBadge
                : collection.owner_name || t.book.contributor}
            </span>
            <span className="inline-flex items-center gap-1 shrink-0">
              <AnimatedIcon icon={Bookmark} motion="pop" hoverOnly className="w-3 h-3" />
              <span>{formatNumber(collection.save_count)}</span>
            </span>
          </div>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(collection)}
      className="group touch-press w-full min-w-0 text-left flex flex-col gap-2.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] rounded-xl"
    >
      <div className="w-full rounded-xl overflow-hidden">
        <CollectionSpineStack collection={collection} size="md" borderless />
      </div>

      <div className="px-0.5 flex flex-col gap-1.5 flex-1 justify-between min-w-0 w-full">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)] tabular-nums min-w-0">
            <span className="font-semibold text-[var(--brand)] shrink-0">{kindLabel}</span>
            {collection.author_focus && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{collection.author_focus}</span>
              </>
            )}
          </div>

          <h3 className="text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug">
            {collection.name}
          </h3>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
          <span className="truncate">
            {collection.isSamplePreview
              ? t.collections.samplePreviewBadge
              : collection.owner_name || t.book.contributor}
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <AnimatedIcon icon={Bookmark} motion="pop" hoverOnly className="w-3 h-3" />
            <span>{formatNumber(collection.save_count)}</span>
          </span>
        </div>
      </div>
    </button>
  );
};
