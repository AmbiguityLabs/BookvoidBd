import React, { useState, useEffect } from 'react';
import { Modal } from './Modal';
import { Input } from './Input';
import { Textarea } from './Textarea';
import { Select } from './Select';
import { Switch } from './Switch';
import { Button } from './Button';
import { useI18n } from '../../context/I18nContext';
import { toUserFriendlyError } from '../../utils/errorMessage';
import type {
  BookCollection,
  CollectionAccentTone,
  CollectionKind,
} from '../../types';

interface CollectionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCollection?: BookCollection | null;
  onSubmit: (values: {
    name: string;
    author_focus: string;
    description: string;
    kind: CollectionKind;
    accent_tone: CollectionAccentTone;
    is_public: boolean;
  }) => Promise<void>;
}

const TONE_SWATCHES: Array<{ value: CollectionAccentTone; hex: string }> = [
  { value: 'evergreen', hex: '#0F5E54' },
  { value: 'rust', hex: '#9A3412' },
  { value: 'indigo', hex: '#364FC7' },
  { value: 'amber', hex: '#B45309' },
  { value: 'crimson', hex: '#9F1239' },
];

export const CollectionFormModal: React.FC<CollectionFormModalProps> = ({
  isOpen,
  onClose,
  initialCollection,
  onSubmit,
}) => {
  const { t, lang } = useI18n();
  const [name, setName] = useState('');
  const [authorFocus, setAuthorFocus] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<CollectionKind>('series');
  const [accentTone, setAccentTone] = useState<CollectionAccentTone>('evergreen');
  const [isPublic, setIsPublic] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialCollection) {
      setName(initialCollection.name || '');
      setAuthorFocus(initialCollection.author_focus || '');
      setDescription(initialCollection.description || '');
      setKind(initialCollection.kind || 'series');
      setAccentTone(initialCollection.accent_tone || 'evergreen');
      setIsPublic(initialCollection.is_public);
    } else {
      setName('');
      setAuthorFocus('');
      setDescription('');
      setKind('series');
      setAccentTone('evergreen');
      setIsPublic(true);
    }
    setError(null);
  }, [isOpen, initialCollection]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        author_focus: authorFocus.trim(),
        description: description.trim(),
        kind,
        accent_tone: accentTone,
        is_public: isPublic,
      });
      onClose();
    } catch (err: any) {
      setError(toUserFriendlyError(err, lang, t.states.errorDefault));
    } finally {
      setSubmitting(false);
    }
  };

  const toneLabel = (tone: CollectionAccentTone) => {
    switch (tone) {
      case 'evergreen':
        return t.collections.toneEvergreen;
      case 'rust':
        return t.collections.toneRust;
      case 'indigo':
        return t.collections.toneIndigo;
      case 'amber':
        return t.collections.toneAmber;
      case 'crimson':
        return t.collections.toneCrimson;
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialCollection ? t.collections.editCollection : t.collections.newCollection}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label={t.collections.nameLabel}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.collections.namePlaceholder}
          maxLength={100}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label={t.collections.kindLabel}
            value={kind}
            onChange={(e) => setKind(e.target.value as CollectionKind)}
            options={[
              { value: 'series', label: t.collections.kindSeries },
              { value: 'curated', label: t.collections.kindCurated },
              { value: 'somogro', label: t.collections.kindSomogro },
              { value: 'reading_list', label: t.collections.kindReadingList },
            ]}
          />

          <Input
            label={t.collections.authorFocusLabel}
            value={authorFocus}
            onChange={(e) => setAuthorFocus(e.target.value)}
            placeholder={t.collections.authorFocusPlaceholder}
            maxLength={120}
          />
        </div>

        <Textarea
          label={t.collections.descLabel}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t.collections.descPlaceholder}
          rows={3}
          maxLength={500}
        />

        {/* Archival Spine Tone Picker */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-[var(--ink)]">
            {t.collections.toneLabel}
          </span>
          <div className="flex items-center gap-2.5 flex-wrap">
            {TONE_SWATCHES.map((swatch) => {
              const selected = accentTone === swatch.value;
              return (
                <button
                  key={swatch.value}
                  type="button"
                  onClick={() => setAccentTone(swatch.value)}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-2 min-h-[36px] px-3 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--brand)] bg-[var(--surface-subtle)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: swatch.hex }}
                    aria-hidden="true"
                  />
                  <span>{toneLabel(swatch.value)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-[var(--line-subtle)] pt-2">
          <Switch
            label={isPublic ? t.collections.visibilityPublic : t.collections.visibilityPrivate}
            checked={isPublic}
            onChange={setIsPublic}
          />
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-[var(--danger)]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t.states.cancel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            disabled={submitting || !name.trim()}
          >
            {t.states.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
