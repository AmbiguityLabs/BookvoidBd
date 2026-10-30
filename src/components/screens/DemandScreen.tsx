import React, { useState, useEffect } from 'react';
import type { BookRequest, Category, Book } from '../../types';
import {
  getTopRequests,
  voteRequest,
  unvoteRequest,
  createBookRequest,
  getCategories,
  getBookById,
} from '../../api/supabase';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { VoteButton } from '../ui/VoteButton';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { EmptyState, ErrorState, CircularLoader } from '../ui/States';
import { Pagination } from '../ui/Pagination';

interface DemandScreenProps {
  onSelectBook?: (book: Book) => void;
}

export const DemandScreen: React.FC<DemandScreenProps> = ({ onSelectBook }) => {
  const { user, openAuthModal } = useAuth();
  const { t, formatNumber, lang } = useI18n();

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
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const loadRequests = async () => {
    setLoading(true);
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

      if (data.length > PAGE_SIZE) {
        setRequests(data.slice(0, PAGE_SIZE));
        setHasNextPage(true);
      } else {
        setRequests(data);
        setHasNextPage(false);
      }
    } catch (err: any) {
      setError(err?.message || (lang === 'bn' ? 'বইয়ের চাহিদা তালিকা লোড করা যায়নি।' : 'Could not load book requests.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getCategories().then(setCategories).catch(console.warn);
  }, []);

  useEffect(() => {
    loadRequests();
  }, [statusFilter, sortOrder, selectedCategory, currentPage]);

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
      showToast(err?.message || (lang === 'bn' ? 'ভোট সংরক্ষণে সমস্যা হয়েছে।' : 'Failed to update vote.'));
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
      loadRequests();
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.includes('23505') || msg.includes('আগে থেকেই আছে')) {
        setFormError(t.demand.duplicateError);
      } else if (msg.includes('P0001') || msg.includes('সীমা')) {
        setFormError(t.demand.limitExceeded);
      } else {
        setFormError(msg || (lang === 'bn' ? 'অনুরোধ জমা দিতে সমস্যা হয়েছে।' : 'Could not submit request.'));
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
        <div className="fixed top-20 right-4 z-50 bg-[var(--surface)] text-[var(--ink)] border border-[var(--brand)] px-4 py-3 rounded-2xl shadow-elevated flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <span className="w-2 h-2 rounded-full bg-[var(--brand)]" />
          <span className="text-xs sm:text-sm font-medium">{toastMsg}</span>
        </div>
      )}

      {/* Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="flex flex-col gap-1 max-w-xl">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--vote)]" />
            <h1 className="text-xl sm:text-3xl font-display font-bold tracking-tight text-[var(--ink)]">
              {t.demand.title}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed mt-1">
            {t.demand.subtitle}
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => {
            if (!user) openAuthModal('signin');
            else setModalOpen(true);
          }}
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          {t.demand.newRequestBtn}
        </Button>
      </div>

      {/* Filtering & Sorting Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Status Filter Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl">
          <button
            onClick={() => setStatusFilter('open')}
            className={`min-h-[38px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              statusFilter === 'open'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.demand.activeDemands}
          </button>
          <button
            onClick={() => setStatusFilter('fulfilled')}
            className={`min-h-[38px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-all ${
              statusFilter === 'fulfilled'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.demand.fulfilledDemands}
          </button>
        </div>

        {/* Sort & Category Controls */}
        <div className="flex items-center gap-2">
          {categories.length > 0 && (
            <select
              value={selectedCategory || ''}
              onChange={(e) => setSelectedCategory(e.target.value ? parseInt(e.target.value, 10) : undefined)}
              aria-label="Category filter"
              className="min-h-[38px] px-3 py-1 text-xs rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] font-medium"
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
            onChange={(e) => setSortOrder(e.target.value as any)}
            aria-label="Sort order"
            className="min-h-[38px] px-3 py-1 text-xs rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] font-medium"
          >
            <option value="votes">{t.demand.sortByVotes}</option>
            <option value="new">{t.demand.sortByNew}</option>
          </select>
        </div>
      </div>

      {/* Main Demands List */}
      {loading ? (
        <div className="flex flex-col gap-3.5 py-2 animate-fade-in">
          {/* Circular standard loader alongside the skeleton items */}
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--line)] shadow-2xs w-fit text-xs text-[var(--muted)] select-none">
            <CircularLoader size="sm" strokeWidth={2} className="text-[var(--vote)] shrink-0" />
            <span className="font-medium">
              {lang === 'bn' ? 'বইয়ের চাহিদার তালিকা লোড হচ্ছে...' : 'Loading community demands...'}
            </span>
          </div>
          <div className="flex flex-col gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="p-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-4 animate-pulse"
              >
                <div className="flex flex-col gap-2 flex-1">
                  <div className="h-5 bg-[var(--surface-subtle)] rounded w-2/3" />
                  <div className="h-4 bg-[var(--surface-subtle)] rounded w-1/3" />
                </div>
                <div className="w-[52px] h-[64px] bg-[var(--surface-subtle)] rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={loadRequests} />
      ) : requests.length === 0 ? (
        <EmptyState
          title={statusFilter === 'open' ? t.demand.emptyTitle : (lang === 'bn' ? 'কোনো বই এখনো যোগ হয়নি' : 'No fulfilled requests yet')}
          description={t.demand.emptyDesc}
          actionLabel={t.demand.newRequestBtn}
          onAction={() => {
            if (!user) openAuthModal('signin');
            else setModalOpen(true);
          }}
        />
      ) : (
        <div className="flex flex-col gap-3.5">
          {requests.map((req, idx) => {
            const isTop = idx === 0 && statusFilter === 'open' && req.vote_count > 0;
            return (
              <div
                key={req.id}
                className={`p-4 sm:p-5 rounded-2xl bg-[var(--surface)] border transition-all duration-200 flex items-center justify-between gap-4 shadow-2xs hover:shadow-xs ${
                  isTop
                    ? 'border-[var(--brand)]/80 ring-1 ring-[var(--brand)]/20'
                    : 'border-[var(--line)]'
                }`}
              >
                {/* Left: Metadata */}
                <div className="flex flex-col min-w-0 flex-1 pr-2">
                  <div className="flex items-center gap-2 mb-1.5 text-xs">
                    {isTop && (
                      <span className="text-[10px] font-bold text-[var(--brand)] bg-[var(--brand-50)] dark:bg-[var(--brand-950)] px-2 py-0.5 rounded-md font-mono">
                        ★ {t.demand.topBadge}
                      </span>
                    )}
                    {req.status === 'fulfilled' && (
                      <span className="text-[10px] font-bold text-[var(--ok)] bg-[var(--ok-bg)] px-2 py-0.5 rounded-md">
                        ✓ {t.demand.fulfilledBadge}
                      </span>
                    )}
                    {req.category_name && (
                      <span className="text-xs text-[var(--muted)]">
                        {req.category_name}
                      </span>
                    )}
                  </div>

                  <h3 className="text-base sm:text-lg font-display font-bold text-[var(--ink)] leading-snug">
                    {req.title}
                  </h3>
                  
                  <p className="text-xs text-[var(--muted)] mt-1">
                    <span className="text-[var(--text-muted)]">{t.book.by}</span>{' '}
                    <span className="font-medium text-[var(--ink)]">{req.author || (lang === 'bn' ? 'অজ্ঞাত' : 'Unknown')}</span>
                    {req.note && (
                      <>
                        <span className="mx-1.5 text-[var(--text-muted)]" aria-hidden="true">·</span>
                        <span className="italic">{req.note}</span>
                      </>
                    )}
                  </p>

                  {/* If fulfilled, direct action to open book */}
                  {req.status === 'fulfilled' && req.fulfilled_book_id && onSelectBook && (
                    <div className="mt-3">
                      <button
                        onClick={() => handleOpenFulfilledBook(req.fulfilled_book_id!)}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline flex items-center gap-1.5"
                      >
                        <span>{lang === 'bn' ? 'বইটি লাইব্রেরিতে দেখুন' : 'Open book in catalog'}</span>
                        <span>→</span>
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
            <div className="p-3 rounded-xl bg-[var(--danger-bg)] text-[var(--danger)] text-xs font-medium leading-relaxed">
              {formError}
            </div>
          )}

          <Input
            label={t.demand.bookTitle}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={lang === 'bn' ? 'যেমন: পথের পাঁচালী, চাঁদের পাহাড়' : 'e.g. Gitanjali, The Discovery of India'}
            required
            autoFocus
          />

          <Input
            label={t.demand.author}
            value={newAuthor}
            onChange={(e) => setNewAuthor(e.target.value)}
            placeholder={lang === 'bn' ? 'যেমন: বিভূতিভূষণ বন্দ্যোপাধ্যায়' : 'e.g. Rabindranath Tagore'}
          />

          <Select
            label={t.demand.categoryOptional}
            value={newCatId}
            onChange={(e) => setNewCatId(e.target.value)}
            options={[
              { value: '', label: lang === 'bn' ? 'কোনো বিভাগ নির্দিষ্ট নয়' : 'No specific category' },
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
            placeholder={lang === 'bn' ? 'প্রকাশনী, নির্দিষ্ট অনুবাদ বা সংস্করণ থাকলে লিখুন...' : 'Edition, translator, or specific publisher details...'}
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
              disabled={submitting || !newTitle.trim()}
            >
              {submitting
                ? (lang === 'bn' ? 'জমা হচ্ছে...' : 'Submitting...')
                : t.demand.submitRequest}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
