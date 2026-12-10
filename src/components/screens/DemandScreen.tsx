import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Flame, CheckCircle2, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import type { BookRequest, Category, Book } from '../../types';
import {
  getTopRequests,
  getTopRequestsCacheKey,
  voteRequest,
  unvoteRequest,
  createBookRequest,
  getCategories,
  getBookById,
} from '../../api/supabase';
import { subscribeCacheKey } from '../../api/cache';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { VoteButton } from '../ui/VoteButton';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { EmptyState, ErrorState } from '../ui/States';
import { Pagination } from '../ui/Pagination';
import { AnimatedIcon } from '../ui/AnimatedIcon';
import { useToast } from '../../utils/useToast';
import { toUserFriendlyError } from '../../utils/errorMessage';

interface DemandScreenProps {
  onSelectBook?: (book: Book) => void;
}

export const DemandScreen: React.FC<DemandScreenProps> = ({ onSelectBook }) => {
  const { user, isLoading: authLoading, openAuthModal } = useAuth();
  const { t, formatNumber, lang } = useI18n();
  const uid = user?.id || 'anon';
  const reqSeqRef = useRef(0);

  const [statusFilter, setStatusFilter] = useState<'open' | 'fulfilled'>('open');
  const [sortOrder, setSortOrder] = useState<'votes' | 'new'>('votes');
  const [selectedCategory, setSelectedCategory] = useState<number | undefined>(undefined);
  const [categories, setCategories] = useState<Category[]>([]);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const PAGE_SIZE = 15;

  // New Request Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newCatId, setNewCatId] = useState<string>('');
  const [newNote, setNewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toastMsg, showToast] = useToast(4000);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});

  const loadRequests = useCallback(async (silent = false) => {
    const seq = ++reqSeqRef.current;
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const offset = (currentPage - 1) * PAGE_SIZE;
      const data = await getTopRequests({
        status: statusFilter,
        sort: sortOrder,
        categoryId: selectedCategory,
        limit: PAGE_SIZE + 1,
        offset,
      });
      if (seq !== reqSeqRef.current) return;

      if (data.length > PAGE_SIZE) {
        setRequests(data.slice(0, PAGE_SIZE));
        setHasNextPage(true);
      } else {
        setRequests(data);
        setHasNextPage(false);
      }
    } catch (err: any) {
      if (seq !== reqSeqRef.current) return;
      if (!silent) {
        setError(
          toUserFriendlyError(
            err,
            lang,
            lang === 'bn' ? 'বইয়ের চাহিদা তালিকা লোড করা যায়নি।' : 'Could not load book requests.'
          )
        );
      }
    } finally {
      if (!silent && seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [statusFilter, sortOrder, selectedCategory, currentPage, uid, lang]);

  useEffect(() => {
    let active = true;
    getCategories()
      .then((cats) => {
        if (active) setCategories(cats);
      })
      .catch(console.warn);
    const unsub = subscribeCacheKey<Category[]>('categories', (cats) => {
      if (active) setCategories(cats);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (authLoading) return;
    loadRequests(false);
  }, [authLoading, loadRequests]);

  useEffect(() => {
    if (authLoading) return;
    const offset = (currentPage - 1) * PAGE_SIZE;
    const cacheKey = getTopRequestsCacheKey({
      status: statusFilter,
      sort: sortOrder,
      categoryId: selectedCategory,
      limit: PAGE_SIZE + 1,
      offset,
    });
    const unsub = subscribeCacheKey<BookRequest[]>(cacheKey, (data) => {
      if (data.length > PAGE_SIZE) {
        setRequests(data.slice(0, PAGE_SIZE));
        setHasNextPage(true);
      } else {
        setRequests(data);
        setHasNextPage(false);
      }
      setLoading(false);
      setError(null);
    });
    const onRequestsChanged = () => {
      loadRequests(true);
    };
    window.addEventListener('ebookbd:requests_changed', onRequestsChanged);
    return () => {
      unsub();
      window.removeEventListener('ebookbd:requests_changed', onRequestsChanged);
    };
  }, [authLoading, statusFilter, sortOrder, selectedCategory, currentPage, uid, loadRequests]);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleVoteToggle = async (req: BookRequest) => {
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const prevVoted = !!req.i_voted;
    const prevCount = req.vote_count;

    // Optimistic UI update
    setRequests((prev) =>
      prev.map((r) => {
        if (r.id === req.id) {
          return {
            ...r,
            i_voted: !prevVoted,
            vote_count: prevVoted ? Math.max(0, prevCount - 1) : prevCount + 1,
          };
        }
        return r;
      })
    );

    try {
      if (prevVoted) {
        await unvoteRequest(req.id, user.id);
        showToast(lang === 'bn' ? 'ভোট প্রত্যাহার করা হয়েছে।' : 'Vote removed.');
      } else {
        await voteRequest(req.id, user.id);
        showToast(lang === 'bn' ? 'আপনার ভোট গৃহীত হয়েছে।' : 'Vote registered successfully.');
      }
    } catch (err: any) {
      // Rollback on failure
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id === req.id) {
            return {
              ...r,
              i_voted: prevVoted,
              vote_count: prevCount,
            };
          }
          return r;
        })
      );
      showToast(
        toUserFriendlyError(
          err,
          lang,
          lang === 'bn' ? 'ভোট সংরক্ষণে সমস্যা হয়েছে।' : 'Could not update vote.'
        )
      );
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const cleanTitle = newTitle.trim();
    const cleanAuthor = newAuthor.trim();
    const cleanNote = newNote.trim();

    if (!cleanTitle) {
      setFormError(lang === 'bn' ? 'বইয়ের নাম লিখুন' : 'Please provide the title of the book.');
      return;
    }

    if (cleanTitle.length < 2 || cleanTitle.length > 200) {
      setFormError(lang === 'bn' ? 'বইয়ের নাম ২ থেকে ২০০ অক্ষরের মধ্যে হতে হবে।' : 'Title must be between 2 and 200 characters.');
      return;
    }

    if (cleanAuthor.length > 100) {
      setFormError(lang === 'bn' ? 'লেখকের নাম ১০০ অক্ষরের বেশি হতে পারবে না।' : 'Author name cannot exceed 100 characters.');
      return;
    }

    if (cleanNote.length > 500) {
      setFormError(lang === 'bn' ? 'নোট বা বিবরণ ৫০০ অক্ষরের বেশি হতে পারবে না।' : 'Note cannot exceed 500 characters.');
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const parsedCatId = newCatId ? parseInt(newCatId, 10) : null;
      await createBookRequest({
        title: cleanTitle,
        author: cleanAuthor,
        categoryId: parsedCatId,
        note: cleanNote,
      });

      setModalOpen(false);
      setNewTitle('');
      setNewAuthor('');
      setNewCatId('');
      setNewNote('');
      showToast(t.demand.requestSuccess);
    } catch (err: any) {
      const msg = String(err?.message || '');
      const code = String(err?.code || '');
      if (code === '23505' || msg.includes('23505') || msg.includes('আগে থেকেই আছে')) {
        setFormError(t.demand.duplicateError);
      } else if (code === 'P0001' || msg.includes('P0001') || msg.includes('সীমা')) {
        setFormError(t.demand.limitExceeded);
      } else {
        setFormError(
          toUserFriendlyError(
            err,
            lang,
            lang === 'bn' ? 'অনুরোধ জমা দিতে সমস্যা হয়েছে।' : 'Could not submit request.'
          )
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenFulfilledBook = async (bookId: string) => {
    if (!onSelectBook) return;
    try {
      const bk = await getBookById(bookId);
      if (bk) onSelectBook(bk);
    } catch (err) {
      console.warn('Could not load fulfilled book details:', err);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 sm:pb-16 flex flex-col gap-6">
      {/* Toast Notification Banner */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] px-4 py-2.5 rounded-lg shadow-elevated flex items-center gap-2.5 animate-toast-in"
        >
          <span className="text-xs sm:text-sm font-medium">{toastMsg}</span>
        </div>
      )}

      {/* Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
          {t.demand.title}
        </h1>

        <Button
          variant="primary"
          size="md"
          className="group"
          onClick={() => {
            if (!user) openAuthModal('signin');
            else setModalOpen(true);
          }}
          icon={<AnimatedIcon icon={Plus} motion="pop" hoverOnly className="w-4 h-4" />}
        >
          {t.demand.newRequestBtn}
        </Button>
      </div>

      {/* Filtering & Sorting Controls Bar (YouTube-style underline tabs + soft borderless selects) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line-subtle)] pb-2">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('open');
              setCurrentPage(1);
            }}
            className={`group relative pb-2.5 -mb-[9px] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              statusFilter === 'open'
                ? 'text-[var(--ink)] border-b-2 border-[var(--brand)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon
              icon={Flame}
              motion="pulse"
              hoverOnly={statusFilter !== 'open'}
              className={`w-3.5 h-3.5 ${statusFilter === 'open' ? 'text-[var(--brand)]' : ''}`}
            />
            <span>{t.demand.activeDemands}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('fulfilled');
              setCurrentPage(1);
            }}
            className={`group relative pb-2.5 -mb-[9px] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              statusFilter === 'fulfilled'
                ? 'text-[var(--ink)] border-b-2 border-[var(--brand)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <AnimatedIcon
              icon={CheckCircle2}
              motion="pop"
              hoverOnly={statusFilter !== 'fulfilled'}
              className={`w-3.5 h-3.5 ${statusFilter === 'fulfilled' ? 'text-[var(--brand)]' : ''}`}
            />
            <span>{t.demand.fulfilledDemands}</span>
          </button>
        </div>

        {/* Sort & Category Controls */}
        <div className="flex items-center gap-2">
          {categories.length > 0 && (
            <select
              value={selectedCategory || ''}
              onChange={(e) => {
                setSelectedCategory(e.target.value ? parseInt(e.target.value, 10) : undefined);
                setCurrentPage(1);
              }}
              aria-label="Category filter"
              className="min-h-[34px] px-3.5 py-1 text-xs rounded-full bg-[var(--surface-subtle)]/85 text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 font-medium cursor-pointer"
            >
              <option value="">{t.demand.allCategories}</option>
              {categories.map((c) => (
                <option key={c.id || c.slug} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as any);
              setCurrentPage(1);
            }}
            aria-label="Sort order"
            className="min-h-[34px] px-3.5 py-1 text-xs rounded-full bg-[var(--surface-subtle)]/85 text-[var(--ink)] focus:outline-hidden focus:ring-2 focus:ring-[var(--brand)]/35 font-medium cursor-pointer"
          >
            <option value="votes">{t.demand.sortByVotes}</option>
            <option value="new">{t.demand.sortByNew}</option>
          </select>
        </div>
      </div>

      {/* Main Demands List (Frameless directly on --bg) */}
      {loading ? (
        <div className="flex flex-col divide-y divide-[var(--line-subtle)] animate-fade-in" aria-hidden="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="py-4 sm:py-5 flex items-center justify-between gap-4">
              <div className="flex flex-col gap-2 flex-1">
                <div className="h-3 bg-[var(--surface-subtle)] rounded w-24 shimmer-paper" />
                <div className="h-5 bg-[var(--surface-subtle)] rounded w-2/3 shimmer-paper" />
                <div className="h-3.5 bg-[var(--surface-subtle)] rounded w-1/3 shimmer-paper" />
              </div>
              <div className="w-[48px] h-[52px] bg-[var(--surface-subtle)] rounded-xl shrink-0 shimmer-paper" />
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => loadRequests(false)} />
      ) : requests.length === 0 ? (
        <EmptyState
          title={statusFilter === 'open' ? t.demand.emptyTitle : (lang === 'bn' ? 'কোনো বই এখনো যোগ হয়নি' : 'No fulfilled requests yet')}
          description={t.demand.emptyDesc || undefined}
          actionLabel={t.demand.newRequestBtn}
          onAction={() => {
            if (!user) openAuthModal('signin');
            else setModalOpen(true);
          }}
        />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col divide-y divide-[var(--line-subtle)]">
            {requests.map((req, idx) => {
              const isTop = idx === 0 && currentPage === 1 && statusFilter === 'open' && req.vote_count > 0;
              return (
                <div
                  key={req.id}
                  className="py-4 sm:py-5 px-2 -mx-2 rounded-xl flex items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/45 transition-colors"
                >
                  {/* Left: Metadata */}
                  <div className="flex flex-col min-w-0 flex-1 pr-2">
                    {(isTop || req.status === 'fulfilled' || req.category_name) && (
                      <div className="flex items-center gap-1.5 mb-1 text-xs flex-wrap">
                        {isTop && (
                          <span className="font-semibold text-[var(--vote)]">
                            {t.demand.topBadge}
                          </span>
                        )}
                        {isTop && (req.status === 'fulfilled' || req.category_name) && (
                          <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                        )}
                        {req.status === 'fulfilled' && (
                          <span className="font-semibold text-[var(--ok)]">
                            {t.demand.fulfilledBadge}
                          </span>
                        )}
                        {req.status === 'fulfilled' && req.category_name && (
                          <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                        )}
                        {req.category_name && (
                          <span className="text-[var(--muted)]">
                            {req.category_name}
                          </span>
                        )}
                      </div>
                    )}

                    <h3 className="text-base sm:text-lg font-display font-bold text-[var(--ink)] leading-snug">
                      {req.title}
                    </h3>

                    <div className="flex flex-col gap-1 mt-1">
                      <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--muted)]">
                        <p>
                          <span className="text-[var(--text-muted)]">{t.book.by}</span>{' '}
                          <span className="font-medium text-[var(--ink)]">{req.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}</span>
                        </p>
                        {req.note && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedNotes((prev) => ({
                                ...prev,
                                [req.id]: !prev[req.id],
                              }))
                            }
                            aria-expanded={!!expandedNotes[req.id]}
                            title={lang === 'bn' ? 'নোট দেখুন' : 'View note'}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--brand)] transition-colors cursor-pointer"
                          >
                            <FileText className="w-3 h-3 shrink-0" />
                            {expandedNotes[req.id] ? (
                              <ChevronUp className="w-3 h-3 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3 h-3 shrink-0" />
                            )}
                          </button>
                        )}
                      </div>
                      {req.note && expandedNotes[req.id] && (
                        <p className="text-xs text-[var(--muted)] italic leading-relaxed animate-fade-in">
                          {req.note}
                        </p>
                      )}
                    </div>

                    {/* If fulfilled, direct action to open book */}
                    {req.status === 'fulfilled' && req.fulfilled_book_id && onSelectBook && (
                      <div className="mt-2.5">
                        <button
                          type="button"
                          onClick={() => handleOpenFulfilledBook(req.fulfilled_book_id!)}
                          className="text-xs font-semibold text-[var(--brand)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{lang === 'bn' ? 'বইটি লাইব্রেরিতে দেখুন' : 'Open book in catalog'}</span>
                          <span aria-hidden="true">→</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right: VoteButton */}
                  {req.status === 'open' && (
                    <div className="shrink-0">
                      <VoteButton
                        count={req.vote_count}
                        iVoted={!!req.i_voted}
                        onToggle={() => handleVoteToggle(req)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Demands Pagination */}
          <Pagination
            currentPage={currentPage}
            hasNextPage={hasNextPage}
            hasPrevPage={currentPage > 1}
            onPageChange={handlePageChange}
            itemsPerPage={PAGE_SIZE}
          />
        </div>
      )}

      {/* New Book Request Sheet / Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t.demand.newRequestBtn}
      >
        <form onSubmit={handleCreateRequest} className="flex flex-col gap-4">
          {formError && (
            <div className="p-3.5 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-[var(--danger)] text-xs font-medium leading-relaxed">
              {formError}
            </div>
          )}

          <Input
            label={t.demand.bookTitle}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
            autoFocus
          />

          <Input
            label={t.demand.author}
            value={newAuthor}
            onChange={(e) => setNewAuthor(e.target.value)}
          />

          <Select
            label={t.demand.categoryOptional}
            value={newCatId}
            onChange={(e) => setNewCatId(e.target.value)}
            options={[
              { value: '', label: lang === 'bn' ? 'নির্বাচন করুন' : 'Select' },
              ...categories.map((c) => ({
                value: String(c.id),
                label: c.name,
              })),
            ]}
          />

          <Textarea
            label={t.demand.extraNoteOptional}
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            rows={3}
          />

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[var(--line)]">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setModalOpen(false)}
              disabled={submitting}
            >
              {t.states.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              disabled={submitting || !newTitle.trim()}
            >
              {t.demand.submitRequest}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
