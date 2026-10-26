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
import { useTheme } from '../../context/ThemeContext';
import { VoteButton } from '../ui/VoteButton';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Textarea } from '../ui/Textarea';
import { EmptyState, ErrorState } from '../ui/States';
import { formatNumber } from '../../i18n/bn';

interface DemandScreenProps {
  onSelectBook?: (book: Book) => void;
}

export const DemandScreen: React.FC<DemandScreenProps> = ({ onSelectBook }) => {
  const { user, openAuthModal } = useAuth();
  const { bengaliDigits } = useTheme();

  const [statusFilter, setStatusFilter] = useState<'open' | 'fulfilled'>('open');
  const [sortOrder, setSortOrder] = useState<'votes' | 'new'>('votes');
  const [selectedCategory, setSelectedCategory] = useState<number | undefined>(undefined);
  const [categories, setCategories] = useState<Category[]>([]);

  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
      const data = await getTopRequests({
        status: statusFilter,
        sort: sortOrder,
        categoryId: selectedCategory,
        limit: 50,
      });
      setRequests(data);
    } catch (err: any) {
      setError(err?.message || 'বইয়ের চাহিদা তালিকা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getCategories().then(setCategories).catch(console.warn);
  }, []);

  useEffect(() => {
    loadRequests();
  }, [statusFilter, sortOrder, selectedCategory]);

  const handleVoteToggle = async (req: BookRequest) => {
    if (!user) {
      openAuthModal('signin');
      return;
    }

    const previousVoted = req.i_voted;
    const previousCount = req.vote_count;

    // Optimistic UI update
    setRequests((prev) =>
      prev.map((item) => {
        if (item.id === req.id) {
          return {
            ...item,
            i_voted: !previousVoted,
            vote_count: previousVoted ? Math.max(0, previousCount - 1) : previousCount + 1,
          };
        }
        return item;
      })
    );

    try {
      if (previousVoted) {
        await unvoteRequest(req.id, user.id);
      } else {
        await voteRequest(req.id, user.id);
      }
    } catch (err: any) {
      // Rollback on failure
      setRequests((prev) =>
        prev.map((item) => {
          if (item.id === req.id) {
            return {
              ...item,
              i_voted: previousVoted,
              vote_count: previousCount,
            };
          }
          return item;
        })
      );
      showToast(err?.message || 'ভোট সম্পন্ন করা যায়নি।');
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('signin');
      return;
    }

    if (!newTitle.trim() || !newAuthor.trim()) {
      setFormError('বইয়ের নাম এবং লেখকের নাম আবশ্যক।');
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const created = await createBookRequest({
        title: newTitle.trim(),
        author: newAuthor.trim(),
        categoryId: newCatId ? parseInt(newCatId, 10) : undefined,
        note: newNote.trim() || undefined,
      });

      // Close modal and reset form
      setModalOpen(false);
      setNewTitle('');
      setNewAuthor('');
      setNewCatId('');
      setNewNote('');
      showToast('বইয়ের চাহিদা সফলভাবে জমা হয়েছে।');

      // Refresh list
      loadRequests();
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.includes('23505') || msg.toLowerCase().includes('duplicate')) {
        setFormError('এই বইটি ইতোমধ্যে তালিকায় অনুরোধ করা হয়েছে। অনুগ্রহ করে ভোট দিন।');
      } else if (msg.toLowerCase().includes('limit') || msg.includes('429')) {
        setFormError('দৈনিক সর্বোচ্চ ৩টি বা সক্রিয় ১০টি অনুরোধের সীমা পূর্ণ হয়েছে।');
      } else {
        setFormError(msg || 'অনুরোধ জমা দিতে সমস্যা হয়েছে।');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenFulfilledBook = async (bookId: string) => {
    if (!onSelectBook) return;
    try {
      const book = await getBookById(bookId);
      if (book) {
        onSelectBook(book);
      }
    } catch (err) {
      console.warn(err);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 flex flex-col gap-6">
      {/* Toast Alert */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 right-4 sm:right-8 z-50 bg-[var(--ink)] text-white px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium animate-in fade-in"
        >
          {toastMsg}
        </div>
      )}

      {/* Header Zone: Clean, serious, concise */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
            বইয়ের চাহিদা
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            যে বই দরকার তার জন্য ভোট দিন। বেশি ভোট পাওয়া বই আগে যোগ করা হয়।
          </p>
        </div>

        <Button
          size="md"
          variant="primary"
          onClick={() => {
            if (!user) {
              openAuthModal('signin');
            } else {
              setModalOpen(true);
            }
          }}
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          নতুন বই চান
        </Button>
      </div>

      {/* Filter and Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Status Tabs */}
        <div className="flex items-center gap-1 p-1 bg-neutral-200/60 dark:bg-neutral-800/80 rounded-xl select-none">
          <button
            onClick={() => setStatusFilter('open')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              statusFilter === 'open'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            চলমান চাহিদা
          </button>
          <button
            onClick={() => setStatusFilter('fulfilled')}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              statusFilter === 'fulfilled'
                ? 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            বই যোগ হয়েছে
          </button>
        </div>

        {/* Sort & Category Controls */}
        <div className="flex items-center gap-2">
          {categories.length > 0 && (
            <select
              value={selectedCategory || ''}
              onChange={(e) => setSelectedCategory(e.target.value ? parseInt(e.target.value, 10) : undefined)}
              aria-label="বিভাগ নির্বাচন"
              className="min-h-[40px] px-2.5 py-1.5 text-xs sm:text-sm rounded-lg bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
            >
              <option value="">সকল বিভাগ</option>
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
            aria-label="সাজানোর ক্রম"
            className="min-h-[40px] px-2.5 py-1.5 text-xs sm:text-sm rounded-lg bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
          >
            <option value="votes">সর্বাধিক ভোট</option>
            <option value="new">নতুনতম</option>
          </select>
        </div>
      </div>

      {/* Main List */}
      {loading ? (
        <div className="flex flex-col gap-3 py-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-center justify-between gap-4 animate-pulse"
            >
              <div className="flex flex-col gap-2 flex-1">
                <div className="h-5 bg-neutral-200 dark:bg-neutral-800 rounded w-2/3" />
                <div className="h-4 bg-neutral-200 dark:bg-neutral-800 rounded w-1/3" />
              </div>
              <div className="w-[52px] h-[64px] bg-neutral-200 dark:bg-neutral-800 rounded-xl" />
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={loadRequests} />
      ) : requests.length === 0 ? (
        <EmptyState
          title={statusFilter === 'open' ? 'কোনো চলমান চাহিদা নেই' : 'কোনো বই এখনো যোগ হয়নি'}
          description="নতুন বইয়ের জন্য অনুরোধ করতে উপরের বাটনে চাপুন।"
          actionText="নতুন বই চান"
          onAction={() => {
            if (!user) openAuthModal('signin');
            else setModalOpen(true);
          }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {requests.map((req, idx) => {
            const isTop = idx === 0 && statusFilter === 'open' && req.vote_count > 0;
            return (
              <div
                key={req.id}
                className={`p-4 sm:p-5 rounded-xl bg-white dark:bg-neutral-900 border transition-all flex items-center justify-between gap-4 ${
                  isTop
                    ? 'border-[var(--brand)] shadow-xs'
                    : 'border-neutral-200 dark:border-neutral-800'
                }`}
              >
                {/* Left: Metadata */}
                <div className="flex flex-col min-w-0 flex-1 pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    {isTop && (
                      <span className="text-[11px] font-bold text-[var(--brand)] bg-[var(--brand-50)] dark:bg-[var(--brand-950)] px-2 py-0.5 rounded">
                        সবার উপরে
                      </span>
                    )}
                    {req.status === 'fulfilled' && (
                      <span className="text-[11px] font-bold text-[var(--ok)] bg-[var(--ok-bg)] px-2 py-0.5 rounded">
                        বই যোগ হয়েছে
                      </span>
                    )}
                    {req.category_name && (
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">
                        {req.category_name}
                      </span>
                    )}
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-neutral-100 leading-snug">
                    {req.title}
                  </h3>
                  
                  <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mt-0.5">
                    লেখক: <span className="font-medium text-neutral-800 dark:text-neutral-200">{req.author}</span>
                    {req.note && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="italic">{req.note}</span>
                      </>
                    )}
                  </p>

                  {/* If fulfilled, direct action to read */}
                  {req.status === 'fulfilled' && req.fulfilled_book_id && onSelectBook && (
                    <div className="mt-2.5">
                      <button
                        onClick={() => handleOpenFulfilledBook(req.fulfilled_book_id!)}
                        className="text-xs font-semibold text-[var(--brand)] hover:underline flex items-center gap-1"
                      >
                        <span>বইটি লাইব্রেরিতে দেখুন</span>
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
        </div>
      )}

      {/* New Request Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="নতুন বই চান"
      >
        <form onSubmit={handleCreateRequest} className="flex flex-col gap-4">
          {formError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <Input
            label="বইয়ের নাম"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="যেমন: পদ্মা নদীর মাঝি"
            autoFocus
          />

          <Input
            label="লেখক"
            required
            value={newAuthor}
            onChange={(e) => setNewAuthor(e.target.value)}
            placeholder="যেমন: মানিক বন্দ্যোপাধ্যায়"
          />

          {categories.length > 0 && (
            <Select
              label="বিভাগ (ঐচ্ছিক)"
              value={newCatId}
              onChange={(e) => setNewCatId(e.target.value)}
              options={[
                { value: '', label: 'বিভাগ বাছাই করুন' },
                ...categories.map((c) => ({
                  value: String(c.id || ''),
                  label: c.name,
                })),
              ]}
            />
          )}

          <Textarea
            label="অতিরিক্ত তথ্য বা সংস্করণ (ঐচ্ছিক)"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="নির্দিষ্ট কোনো সংস্করণ বা প্রকাশনীর বই চাইলে উল্লেখ করুন..."
            rows={2}
          />

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setModalOpen(false)}
              disabled={submitting}
            >
              বাতিল
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
            >
              অনুরোধ জমা দিন
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
