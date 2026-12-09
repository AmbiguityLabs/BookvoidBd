import React, { useState, useEffect } from 'react';
import { Check, Plus, Search, Loader2 } from 'lucide-react';
import { Modal } from './Modal';
import { Input } from './Input';
import { Button } from './Button';
import { BookCoverVisual } from './BookCard';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { toUserFriendlyError } from '../../utils/errorMessage';
import {
  getMyCollections,
  createCollection,
  addBookToCollection,
  removeBookFromCollection,
  getBookCollectionIds,
} from '../../api/collections';
import { searchBooks } from '../../api/supabase';
import type { Book, BookCollection } from '../../types';

interface AddToCollectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Mode A: add a specific book to one of the user's collections */
  book?: Book | null;
  /** Mode B: add books from catalog into a specific collection */
  targetCollection?: BookCollection | null;
  existingBookIds?: string[];
  onUpdated?: () => void;
}

const EMPTY_BOOK_IDS: string[] = [];

export const AddToCollectionModal: React.FC<AddToCollectionModalProps> = ({
  isOpen,
  onClose,
  book,
  targetCollection,
  existingBookIds = EMPTY_BOOK_IDS,
  onUpdated,
}) => {
  const { user, openAuthModal } = useAuth();
  const { t, lang, formatNumber } = useI18n();

  const isPickBookMode = Boolean(targetCollection);

  // Pick-collection state
  const [myCollections, setMyCollections] = useState<BookCollection[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loadingColls, setLoadingColls] = useState(false);
  const [volumeLabel, setVolumeLabel] = useState('');
  const [curatorNote, setCuratorNote] = useState('');
  const [newName, setNewName] = useState('');
  const [creatingNew, setCreatingNew] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Pick-book state
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogBooks, setCatalogBooks] = useState<Book[]>([]);
  const [searchingBooks, setSearchingBooks] = useState(false);
  const [addedBookSet, setAddedBookSet] = useState<Set<string>>(() => new Set(existingBookIds));

  const existingBookIdsKey = existingBookIds.join(',');
  useEffect(() => {
    setAddedBookSet(new Set(existingBookIdsKey ? existingBookIdsKey.split(',') : []));
    setErrorMsg(null);
  }, [existingBookIdsKey, isOpen]);

  useEffect(() => {
    if (!isOpen || !user || isPickBookMode || !book) return;
    let active = true;
    setLoadingColls(true);
    Promise.all([
      getMyCollections(user.id),
      getBookCollectionIds(user.id, book.id),
    ])
      .then(([mine, ids]) => {
        if (!active) return;
        setMyCollections(mine.owned);
        setSelectedIds(new Set(ids));
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(toUserFriendlyError(err, lang, t.states.errorDefault));
      })
      .finally(() => active && setLoadingColls(false));

    return () => {
      active = false;
    };
  }, [isOpen, user?.id, isPickBookMode, book?.id]);

  useEffect(() => {
    if (!isOpen || !isPickBookMode) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearchingBooks(true);
      try {
        const res = await searchBooks({
          q: searchQuery.trim(),
          sort: searchQuery.trim() ? 'relevance' : 'newest',
          limit: 12,
          offset: 0,
        });
        if (active) setCatalogBooks(res);
      } catch (err) {
        if (active) setErrorMsg(toUserFriendlyError(err, lang, t.states.errorDefault));
      } finally {
        if (active) setSearchingBooks(false);
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, isPickBookMode, searchQuery, lang, t.states.errorDefault]);

  const handleToggleCollection = async (collId: string) => {
    if (!user || !book || busyId) return;
    setBusyId(collId);
    setErrorMsg(null);
    const hasIt = selectedIds.has(collId);
    try {
      if (hasIt) {
        await removeBookFromCollection(collId, book.id, user.id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(collId);
          return next;
        });
      } else {
        await addBookToCollection(collId, book.id, user.id, {
          volume_label: volumeLabel.trim() || null,
          curator_note: curatorNote.trim() || null,
        });
        setSelectedIds((prev) => new Set(prev).add(collId));
      }
      onUpdated?.();
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !book || !newName.trim() || creatingNew) return;
    setCreatingNew(true);
    setErrorMsg(null);
    try {
      const created = await createCollection(user.id, {
        name: newName.trim(),
        kind: 'series',
        author_focus: book.author || null,
        is_public: true,
      });
      await addBookToCollection(created.id, book.id, user.id, {
        volume_label: volumeLabel.trim() || null,
        curator_note: curatorNote.trim() || null,
      });
      setMyCollections((prev) => [{ ...created, book_count: 1 }, ...prev]);
      setSelectedIds((prev) => new Set(prev).add(created.id));
      setNewName('');
      onUpdated?.();
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setCreatingNew(false);
    }
  };

  const handleAddBookToTarget = async (pickedBook: Book) => {
    if (!user || !targetCollection || busyId) return;
    setBusyId(pickedBook.id);
    setErrorMsg(null);
    try {
      await addBookToCollection(targetCollection.id, pickedBook.id, user.id, {
        volume_label: volumeLabel.trim() || null,
        curator_note: curatorNote.trim() || null,
      });
      setAddedBookSet((prev) => new Set(prev).add(pickedBook.id));
      setVolumeLabel('');
      setCuratorNote('');
      onUpdated?.();
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setBusyId(null);
    }
  };

  if (!user) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} title={t.collections.addToCollection} maxWidth="sm">
        <div className="flex flex-col items-center text-center gap-4 py-4">
          <p className="text-sm text-[var(--muted)]">{t.collections.loginRequired}</p>
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              openAuthModal('signin');
            }}
          >
            {t.profile.login}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isPickBookMode ? t.collections.addBookBtn : t.collections.addToCollection}
      maxWidth="md"
    >
      <div className="flex flex-col gap-4">
        {errorMsg && (
          <p role="alert" className="px-3 py-2 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] text-xs font-medium text-[var(--danger)]">
            {errorMsg}
          </p>
        )}

        {/* Optional Volume / Note inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t.collections.volumeLabel}
            value={volumeLabel}
            onChange={(e) => setVolumeLabel(e.target.value)}
            placeholder={t.collections.volumePlaceholder}
            maxLength={40}
          />
          <Input
            label={t.collections.curatorNoteLabel}
            value={curatorNote}
            onChange={(e) => setCuratorNote(e.target.value)}
            placeholder={t.collections.curatorNotePlaceholder}
            maxLength={280}
          />
        </div>

        {isPickBookMode ? (
          <>
            <div className="relative">
              <Search
                className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.collections.searchCatalogPlaceholder}
                aria-label={t.collections.searchCatalogPlaceholder}
                className="w-full min-h-[42px] pl-10 pr-4 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--text-muted)] text-sm focus:outline-hidden focus:border-[var(--brand)]"
              />
            </div>

            {searchingBooks ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--brand)]" />
              </div>
            ) : catalogBooks.length === 0 ? (
              <p className="text-sm text-[var(--muted)] text-center py-6">
                {t.browse.noResults}
              </p>
            ) : (
              <div className="rounded-lg border border-[var(--line)] divide-y divide-[var(--line)] max-h-[320px] overflow-y-auto">
                {catalogBooks.map((item) => {
                  const isAdded = addedBookSet.has(item.id);
                  const isBusy = busyId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 aspect-[2/3] rounded-r rounded-l-[2px] overflow-hidden border border-[var(--line)] shrink-0">
                          <BookCoverVisual book={item} size="sm" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-semibold text-[var(--ink)] truncate">
                            {item.title}
                          </span>
                          <span className="text-xs text-[var(--muted)] truncate">
                            {item.author || t.book.unknownAuthor}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isAdded || isBusy}
                        onClick={() => handleAddBookToTarget(item)}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                          isAdded
                            ? 'bg-[var(--surface-subtle)] text-[var(--ok)] border border-[var(--line)] cursor-default'
                            : 'bg-[var(--brand)] text-[var(--brand-ink)] hover:opacity-90'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t.collections.alreadyAdded}</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t.collections.addBookBtn}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Existing user collections list */}
            {loadingColls ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--brand)]" />
              </div>
            ) : myCollections.length > 0 ? (
              <div className="rounded-lg border border-[var(--line)] divide-y divide-[var(--line)] max-h-[240px] overflow-y-auto">
                {myCollections.map((c) => {
                  const checked = selectedIds.has(c.id);
                  const isBusy = busyId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleCollection(c.id)}
                      className="w-full p-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-subtle)]/60 transition-colors cursor-pointer"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-semibold text-[var(--ink)] truncate">
                          {c.name}
                        </span>
                        <span className="text-xs text-[var(--muted)] tabular-nums">
                          {t.collections.booksCount(formatNumber(c.book_count))}
                        </span>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[var(--brand)] border-[var(--brand)] text-[var(--brand-ink)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-transparent'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand)]" />
                        ) : (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Inline Quick Create */}
            <form
              onSubmit={handleQuickCreateAndAdd}
              className="pt-3 border-t border-[var(--line)] flex items-end gap-2"
            >
              <div className="flex-1">
                <Input
                  label={t.collections.newCollection}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t.collections.namePlaceholder}
                  maxLength={100}
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                loading={creatingNew}
                disabled={creatingNew || !newName.trim()}
                className="shrink-0"
              >
                + {t.collections.addBookBtn}
              </Button>
            </form>
          </>
        )}
      </div>
    </Modal>
  );
};
