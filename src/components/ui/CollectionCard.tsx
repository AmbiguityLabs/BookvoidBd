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
  { bg: string; spine: string; text: string; border: string; glow: string }
> = {
  evergreen: {
    bg: 'from-[#0F5E54] to-[#08342F]',
    spine: 'bg-[#062622]',
    text: 'text-[#F3F8F6]',
    border: 'border-[#197C6F]/40',
    glow: 'from-[#0F5E54]/12 via-transparent to-[#08342F]/10',
  },
  rust: {
    bg: 'from-[#9A3412] to-[#5C1D09]',
    spine: 'bg-[#421305]',
    text: 'text-[#FFF7F2]',
    border: 'border-[#C2410C]/40',
    glow: 'from-[#9A3412]/12 via-transparent to-[#5C1D09]/10',
  },
  indigo: {
    bg: 'from-[#364FC7] to-[#1C2866]',
    spine: 'bg-[#121B47]',
    text: 'text-[#F4F6FF]',
    border: 'border-[#4C6EF5]/40',
    glow: 'from-[#364FC7]/12 via-transparent to-[#1C2866]/10',
  },
  amber: {
    bg: 'from-[#92400E] to-[#451A03]',
    spine: 'bg-[#321202]',
    text: 'text-[#FFFBEB]',
    border: 'border-[#D97706]/40',
    glow: 'from-[#92400E]/12 via-transparent to-[#451A03]/10',
  },
  crimson: {
    bg: 'from-[#881337] to-[#4C0519]',
    spine: 'bg-[#360311]',
    text: 'text-[#FFF1F2]',
    border: 'border-[#E11D48]/40',
    glow: 'from-[#881337]/12 via-transparent to-[#4C0519]/10',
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

const VOLUME_HEIGHT_CADENCE = ['h-[94%]', 'h-[82%]', 'h-[90%]', 'h-[78%]', 'h-[96%]', 'h-[86%]'];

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
  showPlaylistOverlay = false,
  borderless = true,
}) => {
  const { t, formatNumber } = useI18n();
  const tone = TONE_SURFACES[collection.accent_tone || 'evergreen'] || TONE_SURFACES.evergreen;
  const rawCovers = collection.preview_covers || [];

  // Cap preview spine density on compact cards while showing fuller shelves on detail headers
  const spineCap = size === 'lg' ? 150 : 36;
  const targetCount = Math.max(Math.min(rawCovers.length, spineCap), Math.min(collection.book_count || 0, spineCap));
  const allVolumes: SpineItem[] = React.useMemo(() => {
    const out: SpineItem[] = rawCovers.slice(0, spineCap).map((c) => ({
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
  }, [rawCovers, spineCap, targetCount, collection.name, collection.author_focus]);

  const mosaicCount = size === 'lg' ? 18 : 9;
  const mosaicTiles = React.useMemo(() => {
    const withCovers = allVolumes.filter((v) => Boolean(v.cover_url));
    if (withCovers.length === 0) return [];
    const tiles: SpineItem[] = [];
    for (let i = 0; i < mosaicCount; i++) {
      tiles.push(withCovers[i % withCovers.length]);
    }
    return tiles;
  }, [allVolumes, mosaicCount]);

  const heightCls =
    size === 'lg' ? 'h-56 sm:h-64' : size === 'sm' ? 'h-32' : 'h-44';

  const cardW =
    size === 'lg' ? 'w-28 sm:w-32' : size === 'sm' ? 'w-16' : 'w-20 sm:w-22';

  const hoverPlayPill = (
    <div className="hidden sm:flex absolute inset-0 z-30 items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none">
      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 vector-dock-control-dark text-xs font-semibold">
        <AnimatedIcon icon={BookOpen} motion="flutter" className="w-3.5 h-3.5" />
        <span>{t.collections.startPlaylist}</span>
      </span>
    </div>
  );

  const cornerBadge = showPlaylistOverlay && (
    <>
      <div
        className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/40 via-black/10 to-transparent pointer-events-none z-20"
        aria-hidden="true"
      />
      <div className="absolute bottom-2.5 right-2.5 z-30 inline-flex items-center gap-1.5 px-2.5 py-1 vector-dock-control-dark text-[11px] font-semibold tabular-nums">
        <AnimatedIcon icon={ListVideo} motion="float" hoverOnly className="w-3.5 h-3.5 shrink-0" />
        <span>{t.collections.booksCount(formatNumber(collection.book_count || allVolumes.length))}</span>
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
        {cornerBadge}
        {hoverPlayPill}
      </div>
    );
  }

  const volumeCount = allVolumes.length;

  // Combined Editorial Showcase:
  // 1) Faint diagonal archival mosaic backdrop of real book covers
  // 2) Crisp unobstructed 1-to-3 tier library shelves showing EVERY volume with tactile spine creases
  if (volumeCount >= 4) {
    const tiers = volumeCount >= 46 ? 3 : volumeCount >= 16 ? 2 : 1;
    const chunkSize = Math.ceil(volumeCount / tiers);
    const rows: SpineItem[][] = [];
    for (let r = 0; r < tiers; r++) {
      const slice = allVolumes.slice(r * chunkSize, (r + 1) * chunkSize);
      if (slice.length > 0) rows.push(slice);
    }

    const renderShelfVolume = (
      item: SpineItem,
      globalIdx: number,
      rowIdx: number,
      idxInRow: number,
      rowLen: number
    ) => {
      const cloth = SPINE_CLOTH_COLORS[globalIdx % SPINE_CLOTH_COLORS.length];
      const hPct = VOLUME_HEIGHT_CADENCE[(globalIdx + rowIdx * 2) % VOLUME_HEIGHT_CADENCE.length];
      const isSingleRow = tiers === 1;
      const canLean =
        idxInRow === rowLen - 1 &&
        rowLen >= 4 &&
        rowLen <= 22 &&
        rowIdx === rows.length - 1;

      const overlapCls = isSingleRow
        ? rowLen <= 7
          ? '-ml-2 first:ml-0'
          : rowLen <= 11
          ? '-ml-1 first:ml-0'
          : 'ml-[1px] first:ml-0'
        : rowLen <= 20
        ? 'ml-[1.5px] first:ml-0'
        : 'ml-px first:ml-0';

      const widthLimits = isSingleRow
        ? 'min-w-[10px] max-w-[56px]'
        : tiers === 2
        ? 'min-w-[4px] max-w-[34px]'
        : 'min-w-[2.5px] max-w-[24px]';

      const useImgTag = Boolean(item.cover_url) && rowLen <= 34;

      return (
        <div
          key={`${item.book_id}-${globalIdx}`}
          title={item.title}
          className={`relative flex-1 ${widthLimits} ${hPct} ${overlapCls} ${
            canLean ? 'rotate-[4deg] origin-bottom-left ml-1' : ''
          } rounded-t-[2.5px] rounded-b-[1px] overflow-hidden shadow-[1px_0_3px_rgba(0,0,0,0.22)] ring-1 ring-black/15 dark:ring-white/10 transition-transform duration-150 group-hover:-translate-y-0.5`}
        >
          {item.cover_url && useImgTag ? (
            <img
              src={item.cover_url}
              alt={item.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover ${isSingleRow ? 'object-center' : 'object-left'}`}
            />
          ) : item.cover_url ? (
            <div
              className="w-full h-full bg-cover bg-left"
              style={{ backgroundImage: `url(${item.cover_url})` }}
            />
          ) : (
            <div className={`w-full h-full ${cloth} relative flex flex-col justify-between p-[2px]`}>
              <div className="w-full h-[2px] bg-white/30 rounded-full mt-0.5" />
              <div className="w-full h-[1.5px] bg-black/30 rounded-full mb-0.5" />
            </div>
          )}

          {/* Tactile Spine Groove & Edge Highlight (makes every cover slice read as a bound book) */}
          <div
            className={`absolute inset-y-0 left-0 ${
              rowLen > 20 ? 'w-[1.5px]' : 'w-[3px]'
            } bg-gradient-to-r from-black/35 via-white/15 to-transparent pointer-events-none`}
            aria-hidden="true"
          />
          <div
            className="absolute inset-y-0 right-0 w-px bg-white/20 pointer-events-none"
            aria-hidden="true"
          />
        </div>
      );
    };

    return (
      <div
        style={{ contain: 'layout paint' }}
        className={`relative w-full ${heightCls} bg-[var(--surface-subtle)] ${borderless ? '' : 'border-b border-[var(--line-subtle)]'} overflow-hidden flex flex-col justify-between p-2.5 sm:p-3 select-none`}
      >
        {/* Layer 1: Soft Diagonal Archival Mosaic Backdrop */}
        {mosaicTiles.length > 0 && (
          <div
            className={`absolute inset-[-18%] -rotate-6 grid ${size === 'lg' ? 'grid-cols-6' : 'grid-cols-3'} gap-1.5 opacity-[0.14] dark:opacity-[0.20] pointer-events-none`}
            aria-hidden="true"
          >
            {mosaicTiles.map((tile, i) => (
              <div key={`bg-${tile.book_id}-${i}`} className="aspect-[2/3] rounded-[2px] overflow-hidden bg-black/10">
                {tile.cover_url && (
                  <img
                    src={tile.cover_url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {/* Layer 1b: Atmospheric Paper & Tone Scrim */}
        <div
          className={`absolute inset-0 bg-gradient-to-br ${tone.glow} pointer-events-none`}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-[var(--surface-subtle)]/80 via-[var(--surface-subtle)]/65 to-[var(--surface-subtle)]/90 pointer-events-none"
          aria-hidden="true"
        />

        {/* Layer 2: Unobstructed Multi-Tier Bookshelf (Every Single Volume Visible) */}
        <div className="relative z-10 flex-1 flex flex-col justify-end gap-1.5 min-h-0">
          {rows.map((row, rowIdx) => (
            <div key={rowIdx} className="flex-1 min-h-0 flex flex-col justify-end">
              <div className="flex items-end justify-center w-full h-full px-1 sm:px-2">
                {row.map((item, itemIdx) =>
                  renderShelfVolume(item, rowIdx * chunkSize + itemIdx, rowIdx, itemIdx, row.length)
                )}
              </div>
              {/* Architectural Shelf Ledge with Top Lip & Cast Shadow */}
              <div className="w-full flex flex-col" aria-hidden="true">
                <div className="h-[3px] w-full rounded-full bg-gradient-to-b from-[var(--line-strong)]/80 to-[var(--line-strong)]/45 border-t border-white/25 dark:border-white/10" />
                <div className="h-[2px] w-[96%] mx-auto bg-black/[0.08] dark:bg-black/30 blur-[1px]" />
              </div>
            </div>
          ))}
        </div>

        {cornerBadge}
        {hoverPlayPill}
      </div>
    );
  }

  // 0..3 Books: Sculptural Fanned Stack / Archival Linen Volume
  return (
    <div
      className={`relative w-full ${heightCls} bg-[var(--surface-subtle)] ${borderless ? '' : 'border-b border-[var(--line-subtle)]'} overflow-hidden flex items-center justify-center px-4 select-none`}
    >
      <div
        className={`absolute inset-0 bg-gradient-to-br ${tone.glow} pointer-events-none`}
        aria-hidden="true"
      />

      {allVolumes.length > 0 ? (
        <div className="relative z-10 flex items-end justify-center h-[84%] w-full max-w-[260px]">
          {/* Back right volume */}
          {allVolumes[2] && (
            <div
              title={allVolumes[2].title}
              className={`${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] shadow-sm overflow-hidden translate-x-7 translate-y-1 rotate-6 opacity-90 bg-[var(--surface)] ring-1 ring-black/10 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-8`}
            >
              {allVolumes[2].cover_url ? (
                <img
                  src={allVolumes[2].cover_url}
                  alt=""
                  loading="lazy"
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
              <div className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-r from-black/30 to-transparent pointer-events-none" />
            </div>
          )}

          {/* Back left volume */}
          {allVolumes[1] && (
            <div
              title={allVolumes[1].title}
              className={`${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] shadow-sm overflow-hidden -translate-x-7 translate-y-1 -rotate-6 opacity-95 bg-[var(--surface)] ring-1 ring-black/10 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-x-8`}
            >
              {allVolumes[1].cover_url ? (
                <img
                  src={allVolumes[1].cover_url}
                  alt=""
                  loading="lazy"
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
              <div className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-r from-black/30 to-transparent pointer-events-none" />
            </div>
          )}

          {/* Center front volume */}
          <div
            title={allVolumes[0].title}
            className={`relative z-10 ${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] shadow-md overflow-hidden bg-[var(--surface)] ring-1 ring-black/15 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5`}
          >
            {allVolumes[0].cover_url ? (
              <img
                src={allVolumes[0].cover_url}
                alt={allVolumes[0].title}
                loading="lazy"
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
            <div className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-r from-black/30 to-transparent pointer-events-none" />
          </div>
        </div>
      ) : (
        /* Typographic Archival Linen Volume Fallback */
        <div
          className={`relative z-10 ${cardW} aspect-[2/3] rounded-r-md rounded-l-[2px] bg-gradient-to-br ${tone.bg} ${tone.text} shadow-md p-3 flex flex-col justify-between overflow-hidden`}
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
      {cornerBadge}
      {hoverPlayPill}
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
  frameless = false,
}) => {
  const { t, formatNumber } = useI18n();
  const kindLabel = getCollectionKindLabel(collection.kind, t);
  const volumeTotal = Math.max(
    collection.book_count || 0,
    collection.preview_covers?.length || 0
  );

  return (
    <button
      type="button"
      onClick={() => onSelect(collection)}
      className={`group touch-press w-full min-w-0 text-left flex flex-col gap-2.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--brand)] ${
        frameless ? 'rounded-xl' : 'vector-card p-2.5 sm:p-3'
      }`}
    >
      <div className="w-full rounded-xl overflow-hidden">
        <CollectionSpineStack
          collection={collection}
          size="md"
          showPlaylistOverlay={false}
          borderless
        />
      </div>

      <div className="px-0.5 flex flex-col gap-1 flex-1 justify-between min-w-0 w-full">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)] tabular-nums min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-[var(--brand)] shrink-0">{kindLabel}</span>
              {collection.author_focus && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{collection.author_focus}</span>
                </>
              )}
            </div>
            <span className="font-medium text-[var(--text-muted)] shrink-0">
              {t.collections.booksCount(formatNumber(volumeTotal))}
            </span>
          </div>

          <h3 className="text-sm sm:text-base font-display font-bold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-2 leading-snug">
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
