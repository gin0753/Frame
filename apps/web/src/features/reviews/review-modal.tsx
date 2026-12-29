'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { LockKeyhole, X } from 'lucide-react';
import { reviewInputSchema } from '@frame/contracts';
import { WatchedOffer } from '../ratings/rating-control';
import { reviewLength, type ReviewFilm, type ReviewRecord } from './model';
import s from './review.module.css';

type Props = ReviewFilm & {
  record: ReviewRecord | null;
  initialMode: 'read' | 'edit' | 'delete';
  pending: boolean;
  save: (body: string | null) => Promise<ReviewRecord | null>;
  close: () => void;
  opener: RefObject<HTMLButtonElement | null>;
  focusFallbackId?: string;
};
export function ReviewModal({
  record,
  initialMode,
  pending,
  save,
  close: finish,
  opener,
  focusFallbackId,
  movieId,
  title,
  artwork,
}: Props) {
  // A dialog-session snapshot: refetches never replace the user's draft.
  const [saved, setSaved] = useState(record);
  const [draft, setDraft] = useState(record?.body ?? '');
  const [editing, setEditing] = useState(initialMode === 'edit' || !record);
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(
    initialMode === 'delete' ? 'delete' : null,
  );
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [status, setStatus] = useState('');
  const [validation, setValidation] = useState('');
  const [offer, setOffer] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const fieldId = useId();
  const length = reviewLength(draft);
  const changed = draft !== (saved?.body ?? '');
  const disabled = busy || pending;
  useEffect(() => {
    if (confirm) keep.current?.focus();
  }, [confirm]);
  function requestClose() {
    if (lock.current || pending) return;
    if (editing && changed) setConfirm('discard');
    else finish();
  }
  async function submit(deleting = false) {
    if (lock.current || pending) return;
    const result = reviewInputSchema.safeParse({ body: draft });
    if (!deleting && !result.success) {
      setValidation(
        'Write 1–5,000 Unicode characters after trimming, using valid plain text.',
      );
      input.current?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setStatus(deleting ? 'Deleting…' : 'Saving…');
    try {
      const review = await save(
        deleting ? null : result.success ? result.data.body : '',
      );
      if (deleting) {
        finish();
        return;
      }
      if (!review) throw new Error('Unconfirmed review');
      setSaved(review);
      setDraft(review.body);
      setEditing(false);
      setConfirm(null);
      setStatus('Review saved.');
      setOffer(true);
      requestAnimationFrame(() => heading.current?.focus());
    } catch {
      setStatus(
        deleting
          ? 'Deletion could not be confirmed. Please check your journal and try again.'
          : 'Your save could not be confirmed. Your draft is still here. Check your saved review before trying again.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={s.overlay} />
        <Dialog.Content
          className={s.modal}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (confirm) keep.current?.focus();
            else if (editing) input.current?.focus({ preventScroll: true });
            else heading.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() => {
              if (opener.current?.isConnected) opener.current.focus();
              else if (focusFallbackId)
                document.getElementById(focusFallbackId)?.focus();
            });
          }}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            if (confirm) {
              if (!disabled) setConfirm(null);
            } else requestClose();
          }}
          onInteractOutside={(event) => {
            event.preventDefault();
            requestClose();
          }}
        >
          {artwork?.src && (
            <div className={s.art} aria-hidden="true">
              <div
                className={s.artImage}
                style={{
                  backgroundImage: `url(${JSON.stringify(artwork.src)})`,
                }}
              />
              <div className={s.veil} />
            </div>
          )}
          <div className={s.content}>
            <div className={s.top}>
              <span className={s.eyebrow}>
                YOUR JOURNAL / {title.toUpperCase()}
              </span>
              <button
                type="button"
                className={s.icon}
                aria-label="Close review"
                disabled={disabled}
                onClick={requestClose}
              >
                <X size={20} />
              </button>
            </div>
            <Dialog.Title ref={heading} tabIndex={-1} className={s.title}>
              {editing
                ? saved
                  ? 'Edit your review'
                  : 'A moment to reflect'
                : 'Your review'}
            </Dialog.Title>
            <Dialog.Description className={s.muted}>
              <LockKeyhole size={13} aria-hidden="true" /> Private to your
              account · {title}
            </Dialog.Description>
            {editing ? (
              <>
                <label className="sr-only" htmlFor={fieldId}>
                  Your review
                </label>
                <textarea
                  ref={input}
                  id={fieldId}
                  value={draft}
                  disabled={disabled}
                  aria-invalid={!!validation || length > 5000}
                  aria-describedby={`${fieldId}-count ${fieldId}-validation`}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setValidation('');
                  }}
                  placeholder="What stayed with you?"
                />
                <div
                  id={`${fieldId}-count`}
                  className={s.counter}
                  data-invalid={length > 5000 || undefined}
                >
                  {length.toLocaleString('en-US')} / 5,000 characters after
                  trimming
                </div>
                <p
                  id={`${fieldId}-validation`}
                  className={s.validation}
                  role={validation || length > 5000 ? 'alert' : undefined}
                >
                  {validation ||
                    (length > 5000
                      ? 'Your review is over the 5,000-character limit.'
                      : '')}
                </p>
              </>
            ) : (
              <p className={s.reviewText}>{saved?.body}</p>
            )}
            <p className={s.status} role="status" aria-live="polite">
              {status}
            </p>
            {confirm ? (
              <div
                className={s.confirm}
                role="alertdialog"
                aria-label={
                  confirm === 'discard'
                    ? 'Unsaved changes'
                    : 'Delete review confirmation'
                }
                aria-describedby={`${fieldId}-confirm`}
              >
                <p id={`${fieldId}-confirm`}>
                  {confirm === 'discard'
                    ? 'Discard your unsaved changes?'
                    : 'Delete this review? This cannot be undone.'}
                </p>
                <button
                  type="button"
                  ref={keep}
                  className={s.secondary}
                  disabled={disabled}
                  onClick={() => {
                    setConfirm(null);
                    requestAnimationFrame(() =>
                      (editing ? input.current : heading.current)?.focus(),
                    );
                  }}
                >
                  Keep {confirm === 'discard' ? 'editing' : 'review'}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    confirm === 'discard' ? finish() : void submit(true)
                  }
                  className={`${s.primary} ${s.destructive}`}
                >
                  {confirm === 'discard'
                    ? 'Discard changes'
                    : busy
                      ? 'Deleting…'
                      : 'Delete review'}
                </button>
              </div>
            ) : (
              <div className={s.actions}>
                {saved && (
                  <button
                    type="button"
                    className={`${s.textButton} ${s.destructiveText}`}
                    disabled={disabled}
                    onClick={() => {
                      setStatus('');
                      setConfirm('delete');
                    }}
                  >
                    Delete review
                  </button>
                )}
                <span className={s.spacer} />
                {editing ? (
                  <>
                    <button
                      type="button"
                      className={s.secondary}
                      disabled={disabled}
                      onClick={requestClose}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={s.primary}
                      disabled={disabled || !length || length > 5000}
                      onClick={() => void submit()}
                    >
                      {disabled ? 'Saving…' : 'Save review'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={s.primary}
                    disabled={disabled}
                    onClick={() => {
                      setEditing(true);
                      setDraft(saved?.body ?? '');
                      setStatus('');
                      setOffer(false);
                      requestAnimationFrame(() => input.current?.focus());
                    }}
                  >
                    Edit review
                  </button>
                )}
              </div>
            )}
            {offer && (
              <WatchedOffer
                movieId={movieId}
                savedLabel="Review"
                dismiss={() => setOffer(false)}
              />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
