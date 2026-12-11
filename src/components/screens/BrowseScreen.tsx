import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ChevronRight,
  ChevronDown,
  LayoutGrid,
  List,
  SlidersHorizontal,
  BookOpen,
  Star,
  X,
  Search,
} from 'lucide-react';
import type { Book, Category, Tag } from '../../types';
import { searchBooks, getCategories, getTags } from '../../api/supabase';
import { subscribeCacheKey } from '../../api/cache';
import { BookCard, BookCoverVisual } from '../ui/BookCard';
import { BookCardSkeleton, EmptyState, ErrorState } from '../ui/States';
import { Pagination } from '../ui/Pagination';
import { useI18n } from '../../context/I18nContext';
import { toUserFriendlyError } from '../../utils/errorMessage';
import { AnimatedIcon } from '../ui/AnimatedIcon';

interface BrowseScreenProps {
  initialCategory?: string;
  onSelectBook: (book: Book) => void;
  onQuickRead?: (book: Book) => void;
  onNavigateAuthors?: () => void;
}

type SortOption =
  | 'newest'
  | 'popular'
  | 'downloads'
  | 'rating'
  | 'relevance'
  | 'pub_year_desc'
  | 'pub_year_asc';
type ViewMode = 'grid' | 'list';

const VIEW_STORAGE_KEY = 'ebookbd_browse_view';

const saved = {
  q: '',
  cat: '',
  tag: '',
  lang: '',
  sort: 'newest' as SortOption,
  page: 1,
  scrollY: 0,
};

interface CategoryNode extends Category {
  children: CategoryNode[];
  subtreeIds: number[];
  displayCount: number;
}

function getStoredView(): ViewMode {
  try {
    const v = localStorage.getItem(VIEW_STORAGE_KEY);
    if (v === 'list' || v === 'grid') return v;
  } catch {}
  return 'grid';
}

function parseHashParams(): Partial<{
  q: string;
  cat: string;
  tag: string;
  lang: string;
  sort: SortOption;
  view: ViewMode;
  page: number;
}> {
  try {
    const raw = window.location.hash;
    const qIdx = raw.indexOf('?');
    if (qIdx === -1) return {};
    const params = new URLSearchParams(raw.slice(qIdx + 1));
    const out: ReturnType<typeof parseHashParams> = {};
    if (params.has('q')) out.q = params.get('q') || '';
    if (params.has('cat')) out.cat = params.get('cat') || '';
    if (params.has('tag')) out.tag = params.get('tag') || '';
    if (params.has('lang')) out.lang = params.get('lang') || '';
    const s = params.get('sort') as SortOption | null;
    if (
      s &&
      ['newest', 'popular', 'downloads', 'rating', 'relevance', 'pub_year_desc', 'pub_year_asc'].includes(s)
    ) {
      out.sort = s;
    }
    const v = params.get('view');
    if (v === 'grid' || v === 'list') out.view = v;
    const p = parseInt(params.get('page') || '', 10);
    if (Number.isFinite(p) && p > 0) out.page = p;
    return out;
  } catch {
    return {};
  }
}

function buildCategoryTree(categories: Category[]): {
  roots: CategoryNode[];
  byId: Map<number, CategoryNode>;
  findMatch: (val: string) => CategoryNode | null;
} {
  const byId = new Map<number, CategoryNode>();
  const rawNodes: CategoryNode[] = categories.map((c) => ({
    ...c,
    children: [],
    subtreeIds: c.id ? [c.id] : [],
    displayCount: c.total_book_count ?? c.book_count ?? 0,
  }));

  for (const node of rawNodes) {
    if (node.id != null) byId.set(node.id, node);
  }

  const roots: CategoryNode[] = [];
  for (const node of rawNodes) {
    if (node.parent_id != null && byId.has(node.parent_id) && node.parent_id !== node.id) {
      byId.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const finalize = (node: CategoryNode): { ids: number[]; sum: number } => {
    node.children.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const ids: number[] = node.id != null ? [node.id] : [];
    let childSum = 0;
    for (const ch of node.children) {
      const sub = finalize(ch);
      ids.push(...sub.ids);
      childSum += sub.sum;
    }
    node.subtreeIds = ids;
    const direct = node.total_book_count ?? node.book_count ?? 0;
    node.displayCount = direct > 0 ? direct : childSum;
    return { ids, sum: node.displayCount };
  };

  roots.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  for (const r of roots) finalize(r);

  const findMatch = (val: string): CategoryNode | null => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    for (const node of rawNodes) {
      if (
        node.slug?.toLowerCase() === lower ||
        node.name?.toLowerCase() === lower ||
        (node.id != null && String(node.id) === trimmed)
      ) {
        return node;
      }
    }
    return null;
  };

  return { roots, byId, findMatch };
}

export const BrowseScreen: React.FC<BrowseScreenProps> = ({
  initialCategory = '',
  onSelectBook,
  onQuickRead,
  onNavigateAuthors,
}) => {
  const { t, formatNumber, formatFileSize, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;

  const hashInit = useMemo(() => parseHashParams(), []);
  const hasHashParams = Object.keys(hashInit).length > 0;

  const [query, setQuery] = useState(hashInit.q ?? '');
  const [debouncedQuery, setDebouncedQuery] = useState(hashInit.q ?? '');
  const [selectedCategory, setSelectedCategory] = useState(
    hasHashParams ? (hashInit.cat ?? '') : initialCategory
  );
  const [selectedTag, setSelectedTag] = useState<string>(hashInit.tag ?? '');
  const [selectedLanguage, setSelectedLanguage] = useState<string>(hashInit.lang ?? '');
  const [sortBy, setSortBy] = useState<SortOption>(
    hasHashParams ? (hashInit.sort ?? (hashInit.q ? 'relevance' : 'newest')) : 'newest'
  );
  const [viewMode, setViewMode] = useState<ViewMode>(hashInit.view ?? getStoredView());
  const [currentPage, setCurrentPage] = useState<number>(hashInit.page ?? 1);

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [tags, setTags] = useState<Tag[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

  const [hasMore, setHasMore] = useState(false);
  const PAGE_SIZE = 20;

  const { roots: categoryTree, byId: categoryById, findMatch: findCategoryMatch } = useMemo(
    () => buildCategoryTree(categories),
    [categories]
  );

  const activeCategoryNode = useMemo(
    () => findCategoryMatch(selectedCategory),
    [findCategoryMatch, selectedCategory]
  );

  const breadcrumbs = useMemo(() => {
    const chain: CategoryNode[] = [];
    let cur = activeCategoryNode;
    const seen = new Set<number>();
    while (cur) {
      chain.unshift(cur);
      if (cur.id != null) seen.add(cur.id);
      if (cur.parent_id != null && !seen.has(cur.parent_id)) {
        cur = categoryById.get(cur.parent_id) || null;
      } else {
        cur = null;
      }
    }
    return chain;
  }, [activeCategoryNode, categoryById]);

  useEffect(() => {
    if (breadcrumbs.length > 0) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (const node of breadcrumbs) {
          if (node.id != null) next.add(node.id);
        }
        return next;
      });
    }
  }, [breadcrumbs]);

  useEffect(() => {
    saved.q = query;
    saved.cat = selectedCategory;
    saved.tag = selectedTag;
    saved.lang = selectedLanguage;
    saved.sort = sortBy;
    saved.page = currentPage;

    const currentBase = window.location.hash.split('?')[0] || '#/browse';
    if (currentBase.toLowerCase().startsWith('#/browse')) {
      const params = new URLSearchParams();
      if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
      if (selectedCategory) params.set('cat', selectedCategory);
      if (selectedTag) params.set('tag', selectedTag);
      if (selectedLanguage) params.set('lang', selectedLanguage);
      if (sortBy !== 'newest') params.set('sort', sortBy);
      if (viewMode !== 'grid') params.set('view', viewMode);
      if (currentPage > 1) params.set('page', String(currentPage));
      const qs = params.toString();
      const target = qs ? `${currentBase}?${qs}` : currentBase;
      if (window.location.hash !== target) {
        window.history.replaceState(null, '', target);
      }
    }
  }, [query, debouncedQuery, selectedCategory, selectedTag, selectedLanguage, sortBy, viewMode, currentPage]);

  useEffect(() => {
    return () => {
      saved.scrollY = window.scrollY;
    };
  }, []);

  const restoredScroll = useRef(false);
  useEffect(() => {
    if (!loading && books.length > 0 && !restoredScroll.current && saved.scrollY > 0) {
      restoredScroll.current = true;
      requestAnimationFrame(() => window.scrollTo(0, saved.scrollY));
    }
  }, [loading, books.length]);

  const lastQ = useRef(query);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      if (query !== lastQ.current) {
        lastQ.current = query;
        setCurrentPage(1);
        if (query.trim()) {
          setSortBy('relevance');
        } else {
          setSortBy((prev) => (prev === 'relevance' ? 'newest' : prev));
        }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    getCategories()
      .then((cats) => {
        if (active) setCategories(cats);
      })
      .catch(console.warn)
      .finally(() => {
        if (active) setCategoriesLoaded(true);
      });

    getTags()
      .then((tg) => {
        if (active) setTags(tg);
      })
      .catch(console.warn);

    const unsubCats = subscribeCacheKey<Category[]>('categories', (fresh) => {
      if (active) setCategories(fresh);
    });
    const unsubTags = subscribeCacheKey<Tag[]>('tags', (fresh) => {
      if (active) setTags(fresh);
    });

    return () => {
      active = false;
      unsubCats();
      unsubTags();
    };
  }, []);

  // Sync URL hash params if navigated via hash links while BrowseScreen is mounted
  useEffect(() => {
    const syncFromHash = () => {
      const cleanBase = window.location.hash.split('?')[0].toLowerCase();
      if (!cleanBase.startsWith('#/browse')) return;
      const next = parseHashParams();
      const nextQ = next.q ?? '';
      const nextCat = next.cat ?? '';
      const nextTag = next.tag ?? '';
      const nextLang = next.lang ?? '';
      const nextSort = next.sort ?? (nextQ ? 'relevance' : 'newest');
      const nextPage = next.page ?? 1;

      lastQ.current = nextQ;
      setQuery(nextQ);
      setDebouncedQuery(nextQ);
      setSelectedCategory(nextCat);
      setSelectedTag(nextTag);
      setSelectedLanguage(nextLang);
      setSortBy(nextSort);
      setCurrentPage(nextPage);
    };
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const prevInitialCatRef = useRef(initialCategory);
  useEffect(() => {
    if (initialCategory !== prevInitialCatRef.current) {
      prevInitialCatRef.current = initialCategory;
      saved.scrollY = 0;
      const hashLow = window.location.hash.toLowerCase();
      if (hashLow.startsWith('#/browse')) {
        const next = parseHashParams();
        const nextQ = next.q ?? '';
        const nextCat = next.cat ?? initialCategory;
        lastQ.current = nextQ;
        setQuery(nextQ);
        setDebouncedQuery(nextQ);
        setSelectedCategory(nextCat);
        setSelectedTag(next.tag ?? '');
        setSelectedLanguage(next.lang ?? '');
        setSortBy(next.sort ?? (nextQ ? 'relevance' : 'newest'));
        setCurrentPage(next.page ?? 1);
        return;
      }
      lastQ.current = '';
      setQuery('');
      setDebouncedQuery('');
      setSelectedCategory(initialCategory);
      setSelectedTag('');
      setSelectedLanguage('');
      setSortBy('newest');
      setCurrentPage(1);
    }
  }, [initialCategory]);

  const categoriesReady = !selectedCategory || categoriesLoaded;
  const subtreeKey = activeCategoryNode?.subtreeIds.join(',') || '';

  useEffect(() => {
    if (!categoriesReady) return;
    let active = true;
    const offset = (currentPage - 1) * PAGE_SIZE;

    const fetchList = async () => {
      setLoading(true);
      setError(null);
      try {
        const results = await searchBooks({
          q: debouncedQuery,
          category: activeCategoryNode ? activeCategoryNode.name : selectedCategory,
          categoryId: activeCategoryNode?.id,
          categoryIds: activeCategoryNode?.subtreeIds,
          language: selectedLanguage || undefined,
          tag: selectedTag || undefined,
          sort: sortBy,
          limit: PAGE_SIZE + 1,
          offset,
        });

        if (active) {
          setBooks(results.slice(0, PAGE_SIZE));
          setHasMore(results.length > PAGE_SIZE);
        }
      } catch (err: any) {
        if (active) {
          setError(
            toUserFriendlyError(
              err,
              langRef.current,
              langRef.current === 'bn'
                ? 'বই অনুসন্ধান করতে সমস্যা হয়েছে।'
                : 'Could not search the catalog right now.'
            )
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchList();
    return () => {
      active = false;
    };
  }, [
    categoriesReady,
    debouncedQuery,
    selectedCategory,
    activeCategoryNode?.id,
    subtreeKey,
    selectedLanguage,
    selectedTag,
    sortBy,
    currentPage,
    refreshNonce,
  ]);

  useEffect(() => {
    const handleBooksChanged = () => {
      getCategories().then(setCategories).catch(console.warn);
      getTags().then(setTags).catch(console.warn);
      setCurrentPage(1);
      setRefreshNonce((n) => n + 1);
    };
    const handleCategoriesChanged = () => {
      getCategories().then(setCategories).catch(console.warn);
    };
    window.addEventListener('ebookbd:books_changed', handleBooksChanged);
    window.addEventListener('ebookbd:categories_changed', handleCategoriesChanged);
    return () => {
      window.removeEventListener('ebookbd:books_changed', handleBooksChanged);
      window.removeEventListener('ebookbd:categories_changed', handleCategoriesChanged);
    };
  }, []);

  const handleSelectCategory = (catValue: string) => {
    setSelectedCategory(catValue);
    setCurrentPage(1);
    setMobileDrawerOpen(false);
  };

  const handleToggleExpand = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, mode);
    } catch {}
  };

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleClearFilters = () => {
    lastQ.current = '';
    setQuery('');
    setDebouncedQuery('');
    setSelectedCategory('');
    setSelectedTag('');
    setSelectedLanguage('');
    setSortBy('newest');
    setCurrentPage(1);
  };

  const hasActiveFilters = Boolean(
    query.trim() || selectedCategory || selectedTag || selectedLanguage
  );

  const activeFilterCount =
    (selectedCategory ? 1 : 0) + (selectedTag ? 1 : 0) + (selectedLanguage ? 1 : 0);

  const renderTreeNodes = (nodes: CategoryNode[], depth = 0) => {
    return nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = node.id != null && expandedIds.has(node.id);
      const isActive = activeCategoryNode?.id != null
        ? activeCategoryNode.id === node.id
        : selectedCategory === node.name || selectedCategory === node.slug;
      const nodeVal = node.slug || node.name;

      return (
        <div key={node.id ?? node.slug ?? node.name} className="flex flex-col">
          <div
            className={`flex items-center gap-1 rounded-md pr-2 transition-colors ${
              isActive
                ? 'bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
            }`}
            style={{ paddingLeft: `${depth * 14 + 4}px` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => node.id != null && handleToggleExpand(node.id)}
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
                className="group p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--ink)] shrink-0 cursor-pointer"
              >
                {isExpanded ? (
                  <AnimatedIcon icon={ChevronDown} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                ) : (
                  <AnimatedIcon icon={ChevronRight} motion="bounce" hoverOnly className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-6 shrink-0" aria-hidden="true" />
            )}

            <button
              type="button"
              onClick={() => handleSelectCategory(nodeVal)}
              className="flex-1 text-left py-1.5 text-sm flex items-center justify-between gap-2 min-w-0 cursor-pointer"
            >
              <span className="truncate">{node.name}</span>
              {node.displayCount > 0 && (
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                  {formatNumber(node.displayCount)}
                </span>
              )}
            </button>
          </div>

          {hasChildren && isExpanded && (
            <div className="flex flex-col border-l border-[var(--line)] ml-3.5 my-0.5">
              {renderTreeNodes(node.children, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  const renderFilterSections = () => (
    <div className="flex flex-col gap-6">
      {/* Category Tree */}
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between pb-2 border-b border-[var(--line)]">
          <h2 className="text-sm font-display font-bold text-[var(--ink)]">
            {t.home.categories}
          </h2>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-xs text-[var(--brand)] hover:underline font-medium cursor-pointer"
            >
              {t.browse.clearFilters}
            </button>
          )}
        </div>

        <div className="flex flex-col gap-0.5 pt-1">
          <button
            type="button"
            onClick={() => handleSelectCategory('')}
            className={`w-full text-left px-3 py-1.5 rounded-md text-sm transition-colors cursor-pointer ${
              selectedCategory === ''
                ? 'bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
            }`}
          >
            {t.browse.allCategories}
          </button>
          {renderTreeNodes(categoryTree)}
        </div>
      </div>

      {/* Language Segmented Control (Frameless soft surface) */}
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-display font-bold text-[var(--ink)] pb-2 border-b border-[var(--line-subtle)]">
          {t.profile.language}
        </h2>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface-subtle)]/80">
          {[
            { value: '', label: t.browse.languageAll },
            { value: 'bn', label: t.browse.languageBn },
            { value: 'en', label: t.browse.languageEn },
          ].map((opt) => {
            const active = selectedLanguage === opt.value;
            return (
              <button
                key={opt.value || 'all'}
                type="button"
                onClick={() => {
                  setSelectedLanguage(opt.value);
                  setCurrentPage(1);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-medium truncate transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-2xs font-semibold'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Topics / Tags — Unboxed Typographic List */}
      {tags.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-display font-bold text-[var(--ink)] pb-2 border-b border-[var(--line)]">
            {t.browse.topics}
          </h2>
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1 text-xs">
            {tags.map((tg) => {
              const isSelected = selectedTag === tg.slug;
              return (
                <button
                  key={tg.id || tg.slug}
                  type="button"
                  onClick={() => {
                    setSelectedTag(isSelected ? '' : tg.slug);
                    setCurrentPage(1);
                  }}
                  className={`py-0.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'text-[var(--brand)] font-semibold underline underline-offset-4'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  #{tg.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Page Title, Typographic Breadcrumb & Search */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="flex flex-col gap-1.5 min-w-0">
          {onNavigateAuthors && (
            <div className="inline-flex items-center self-start rounded-full bg-[var(--surface-subtle)] p-0.5 text-xs mb-1">
              <span className="px-3 py-1 rounded-full bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs">
                {t.browse.modeBooks}
              </span>
              <button
                type="button"
                onClick={onNavigateAuthors}
                className="px-3 py-1 rounded-full text-[var(--muted)] hover:text-[var(--ink)] font-medium transition-colors cursor-pointer"
              >
                {t.browse.modeAuthors}
              </button>
            </div>
          )}
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
            {activeCategoryNode ? activeCategoryNode.name : t.nav.browse}
          </h1>

          {(breadcrumbs.length > 0 || selectedTag || selectedLanguage) && (
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
              <button
                type="button"
                onClick={() => handleSelectCategory('')}
                className="hover:text-[var(--brand)] hover:underline cursor-pointer"
              >
                {t.browse.allCategories}
              </button>
              {breadcrumbs.map((node, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={node.id ?? node.slug}>
                    <span aria-hidden="true">/</span>
                    <button
                      type="button"
                      onClick={() => handleSelectCategory(node.slug || node.name)}
                      className={`cursor-pointer ${
                        isLast
                          ? 'font-semibold text-[var(--ink)]'
                          : 'hover:text-[var(--brand)] hover:underline'
                      }`}
                    >
                      {node.name}
                    </button>
                  </React.Fragment>
                );
              })}
              {selectedLanguage && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedLanguage('')}
                    className="text-[var(--ink)] hover:text-[var(--brand)] hover:underline cursor-pointer"
                    title={t.browse.clearFilters}
                  >
                    {selectedLanguage === 'bn' ? t.browse.languageBn : t.browse.languageEn} ×
                  </button>
                </>
              )}
              {selectedTag && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedTag('')}
                    className="text-[var(--ink)] hover:text-[var(--brand)] hover:underline cursor-pointer"
                    title={t.browse.clearFilters}
                  >
                    #{selectedTag} ×
                  </button>
                </>
              )}
            </nav>
          )}
        </div>

        <div className="group relative w-full md:w-[340px] shrink-0">
          <AnimatedIcon
            icon={Search}
            motion="pop"
            hoverOnly
            className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.browse.searchPlaceholder}
            aria-label={t.browse.searchPlaceholder}
            className="w-full min-h-[42px] pl-10 pr-9 rounded-full bg-[var(--surface-subtle)]/90 focus:bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 text-sm transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--ink)] p-1.5 rounded-full flex items-center justify-center cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Mobile Filter Trigger & Compact Category Tabs (< lg) — Borderless YouTube-style Chips */}
      <div className="flex flex-col gap-2 lg:hidden w-full min-w-0">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 select-none no-scrollbar w-full max-w-full min-w-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className={`group min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
              activeFilterCount > 0
                ? 'bg-[var(--brand-50)] text-[var(--brand)] font-semibold'
                : 'bg-[var(--surface-subtle)] text-[var(--ink)] hover:bg-[var(--line)]/45'
            }`}
          >
            <AnimatedIcon icon={SlidersHorizontal} motion="wiggle" hoverOnly className="w-3.5 h-3.5" />
            <span>{t.browse.filters}</span>
            {activeFilterCount > 0 && (
              <span className="text-[11px] tabular-nums">
                ({formatNumber(activeFilterCount)})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleSelectCategory('')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
              selectedCategory === ''
                ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                : 'bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--line)]/45'
            }`}
          >
            {t.browse.allCategories}
          </button>

          {categoryTree.map((cat) => {
            const isActive =
              activeCategoryNode?.id === cat.id ||
              breadcrumbs.some((b) => b.id != null && b.id === cat.id);
            return (
              <button
                key={cat.id ?? cat.slug}
                type="button"
                onClick={() => handleSelectCategory(cat.slug || cat.name)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                    : 'bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--line)]/45'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex justify-end bg-black/45 animate-backdrop-in"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-full max-w-xs h-full bg-[var(--bg)] border-l border-[var(--line)] p-5 overflow-y-auto flex flex-col justify-between gap-6 shadow-2xl animate-drawer-in-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-[var(--line)]">
                <span className="font-display font-bold text-base text-[var(--ink)]">
                  {t.browse.filters}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label={t.states.close}
                  className="touch-press p-2 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderFilterSections()}
            </div>

            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              className="touch-press w-full min-h-[42px] rounded-lg bg-[var(--brand)] text-[var(--brand-ink)] text-sm font-semibold cursor-pointer"
            >
              {t.browse.done}
            </button>
          </div>
        </div>
      )}

      {/* Desktop Split Architecture: Left Recursive Tree Sidebar + Right Catalog */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <aside aria-label="Catalog Filters" className="hidden lg:flex lg:col-span-3 flex-col gap-6 sticky top-20">
          {renderFilterSections()}
        </aside>

        <div className="lg:col-span-9 flex flex-col gap-5 min-w-0">
          {/* Toolbar: Count, Frameless View Switcher & Sort */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--line-subtle)]">
            <div className="text-xs sm:text-sm text-[var(--muted)] tabular-nums min-h-[20px] flex items-center gap-3">
              {loading ? (
                <span className="inline-block h-3.5 w-20 rounded bg-[var(--surface-subtle)] shimmer-paper" aria-hidden="true" />
              ) : (
                <span>
                  {t.browse.resultsCount(formatNumber(books.length))}
                  {hasMore ? '+' : ''}
                </span>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-xs font-medium text-[var(--brand)] hover:underline cursor-pointer lg:hidden"
                >
                  {t.browse.clearFilters}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="View mode"
                className="inline-flex items-center rounded-full bg-[var(--surface-subtle)]/80 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleViewModeChange('grid')}
                  title={t.browse.viewGrid}
                  aria-label={t.browse.viewGrid}
                  aria-pressed={viewMode === 'grid'}
                  className={`group min-h-[30px] py-1 rounded-full inline-flex items-center justify-center text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === 'grid'
                      ? 'px-3 bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                      : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <AnimatedIcon icon={LayoutGrid} motion="pop" hoverOnly={viewMode !== 'grid'} className={`w-3.5 h-3.5 shrink-0 ${viewMode === 'grid' ? 'text-[var(--brand)]' : ''}`} />
                  {viewMode === 'grid' && (
                    <span className="ml-1.5 whitespace-nowrap animate-fade-in">{t.browse.viewGrid}</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleViewModeChange('list')}
                  title={t.browse.viewList}
                  aria-label={t.browse.viewList}
                  aria-pressed={viewMode === 'list'}
                  className={`group min-h-[30px] py-1 rounded-full inline-flex items-center justify-center text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === 'list'
                      ? 'px-3 bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-2xs'
                      : 'px-2.5 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <AnimatedIcon icon={List} motion="bounce" hoverOnly={viewMode !== 'list'} className={`w-3.5 h-3.5 shrink-0 ${viewMode === 'list' ? 'text-[var(--brand)]' : ''}`} />
                  {viewMode === 'list' && (
                    <span className="ml-1.5 whitespace-nowrap animate-fade-in">{t.browse.viewList}</span>
                  )}
                </button>
              </div>

              <label htmlFor="sort-select" className="sr-only">
                {t.browse.sort}
              </label>
              <select
                id="sort-select"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as SortOption);
                  setCurrentPage(1);
                }}
                className="min-h-[34px] px-3.5 py-1 rounded-full bg-[var(--surface-subtle)]/85 text-[var(--ink)] text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 cursor-pointer"
              >
                <option value="newest">{t.browse.sortNewest}</option>
                <option value="pub_year_desc">{t.browse.sortPubYearDesc}</option>
                <option value="pub_year_asc">{t.browse.sortPubYearAsc}</option>
                <option value="popular">{t.browse.sortPopular}</option>
                <option value="downloads">{t.browse.sortDownloads}</option>
                <option value="rating">{t.browse.sortRating}</option>
                {query && <option value="relevance">{t.browse.sortRelevance}</option>}
              </select>
            </div>
          </div>

          {/* Main Catalog Results */}
          {loading ? (
            viewMode === 'grid' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <BookCardSkeleton key={i} />
                ))}
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="py-3.5 flex items-center gap-3.5">
                    <div className="w-11 h-16 rounded bg-[var(--surface-subtle)] shimmer-paper shrink-0" />
                    <div className="flex-1 flex flex-col gap-2">
                      <div className="h-4 w-2/3 rounded bg-[var(--surface-subtle)] shimmer-paper" />
                      <div className="h-3 w-1/3 rounded bg-[var(--surface-subtle)] shimmer-paper" />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : error ? (
            <ErrorState message={error} onRetry={() => setRefreshNonce((n) => n + 1)} />
          ) : books.length === 0 ? (
            <EmptyState
              title={t.browse.noResults}
              description={t.browse.noResultsAction || undefined}
              actionLabel={t.browse.clearFilters}
              onAction={handleClearFilters}
            />
          ) : (
            <div className="flex flex-col gap-8">
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-5 items-start">
                  {books.map((book, index) => (
                    <BookCard
                      key={book.id}
                      book={book}
                      onClick={onSelectBook}
                      onQuickRead={onQuickRead}
                      priority={index < 4}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
                  {books.map((book, index) => (
                    <div
                      key={book.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectBook(book)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectBook(book);
                        }
                      }}
                      className="group flex items-center gap-3.5 sm:gap-4 py-3 sm:px-2 -mx-2 rounded-xl hover:bg-[var(--surface-subtle)]/50 transition-colors cursor-pointer"
                    >
                      <div className="w-11 h-16 rounded-r-md rounded-l-[2px] overflow-hidden book-cover-depth bg-[var(--surface-subtle)] shrink-0">
                        <BookCoverVisual book={book} size="sm" priority={index < 6} />
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <h3 className="text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--brand)] transition-colors line-clamp-1">
                          {book.title}
                        </h3>

                        {/* Clean Unboxed Metadata */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--muted)]">
                          <span className="truncate max-w-[200px]">
                            {book.author || t.book.unknownAuthor}
                          </span>
                          {book.category && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{book.category}</span>
                            </>
                          )}
                          {book.published_year && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatNumber(book.published_year)}</span>
                            </>
                          )}
                          {book.edition_label && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--brand)] font-medium truncate">{book.edition_label}</span>
                            </>
                          )}
                          {book.language && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="uppercase text-[11px]">{book.language}</span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                          {book.pages ? (
                            <span>
                              {formatNumber(book.pages)} {t.browse.pagesShort}
                            </span>
                          ) : null}
                          {book.pages && book.size_bytes > 0 ? <span aria-hidden="true">·</span> : null}
                          {book.size_bytes > 0 ? (
                            <span>{formatFileSize(book.size_bytes)}</span>
                          ) : null}
                          {book.rating_avg > 0 && (
                            <>
                              {(book.pages || book.size_bytes > 0) && <span aria-hidden="true">·</span>}
                              <span className="inline-flex items-center gap-0.5 text-[var(--ink)] font-medium">
                                <AnimatedIcon icon={Star} motion="pulse" hoverOnly fill="currentColor" className="w-3 h-3 text-amber-500" />
                                <span>{book.rating_avg.toFixed(1)}</span>
                              </span>
                            </>
                          )}
                          {book.download_count > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {formatNumber(book.download_count)} {t.book.downloads.toLowerCase()}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {onQuickRead && book.status !== 'pending' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickRead(book);
                          }}
                          title={t.book.readOnline}
                          aria-label={`${t.book.readOnline}: ${book.title}`}
                          className="w-9 h-9 rounded-full bg-[var(--surface-subtle)] text-[var(--ink)] hover:bg-[var(--brand)] hover:text-[var(--brand-ink)] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                        >
                          <AnimatedIcon icon={BookOpen} motion="flutter" hoverOnly className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <Pagination
                currentPage={currentPage}
                hasNextPage={hasMore}
                hasPrevPage={currentPage > 1}
                onPageChange={handlePageChange}
                itemsPerPage={PAGE_SIZE}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
