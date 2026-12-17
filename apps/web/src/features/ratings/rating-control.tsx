'use client';
import { useRef, useState, useSyncExternalStore } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { useAuth } from '../auth/provider';
import { authReturnDestination } from '../auth/return-destination';
import { useLibraryMembership } from '../library/hooks';
import { useRating } from './hooks';
import styles from './rating.module.css';

const subscribe = () => () => {};
export function RatingControl({
  movieId,
  title,
  focusFallbackId,
  historyScore,
}: {
  movieId: number;
  title: string;
  focusFallbackId?: string;
  historyScore?: number;
}) {
  const { scope } = useAuth();
  return (
    <Control
      key={`${scope.userId}:${scope.generation}:${movieId}`}
      movieId={movieId}
      title={title}
      focusFallbackId={focusFallbackId}
      historyScore={historyScore}
    />
  );
}
function Control({
  movieId,
  title,
  focusFallbackId,
  historyScore,
}: {
  movieId: number;
  title: string;
  focusFallbackId?: string;
  historyScore?: number;
}) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const { state, revalidate } = useAuth();
  // History already owns the confirmed score; never invent a partial Journal.
  const fromHistory = historyScore !== undefined;
  const rating = useRating(movieId, !fromHistory);
  const [open, setOpen] = useState(false);
  const segments = useRef<Array<HTMLButtonElement | null>>([]);
  const removeButton = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [guidance, setGuidance] = useState(false);
  const [offer, setOffer] = useState(false);
  const anonymous = hydrated && state.status === 'unauthenticated';
  const unavailable = hydrated && state.status === 'unavailable';
  const record = rating.data?.rating;
  const score = fromHistory ? historyScore : (record?.score ?? null);
  const loading = !fromHistory && rating.isPending;
  const readError = !fromHistory && rating.isError;
  const displayed = preview ?? score ?? 0;
  async function save(value: number | null) {
    setMessage('Saving…');
    setOffer(false);
    try {
      await rating.save(value);
      setPreview(null);
      setMessage(
        value === null ? 'Rating removed.' : `Saved ${value} out of 10.`,
      );
      if (value !== null) setOffer(true);
      setOpen(false);
      if (value === null && focusFallbackId)
        requestAnimationFrame(() =>
          document.getElementById(focusFallbackId)?.focus(),
        );
    } catch {
      setPreview(null);
      setMessage('Your rating could not be confirmed. Please try again.');
    }
  }
  return (
    <div className={styles.control}>
      {anonymous || unavailable ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => setGuidance(true)}
        >
          <Star size={16} aria-hidden="true" /> Rate this film
        </button>
      ) : (
        <Menu.Root
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next)
              requestAnimationFrame(() =>
                segments.current[(score ?? 1) - 1]?.focus(),
              );
          }}
        >
          <Menu.Trigger asChild>
            <button
              type="button"
              className={styles.action}
              disabled={!hydrated || !rating.available || loading || readError}
              aria-label={
                score
                  ? `Your rating for ${title}: ${score} out of 10. Edit rating`
                  : `Rate ${title}`
              }
            >
              <Star size={16} aria-hidden="true" />
              {loading
                ? 'Loading rating…'
                : score
                  ? `Your rating · ${score}/10`
                  : 'Rate this film'}
            </button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              className={styles.popover}
              align="start"
              sideOffset={9}
              onCloseAutoFocus={() => setPreview(null)}
              onKeyDown={(event) => {
                const buttons = [
                  ...segments.current,
                  ...(removeButton.current ? [removeButton.current] : []),
                ].filter(
                  (button): button is HTMLButtonElement =>
                    !!button && !button.disabled,
                );
                const index = buttons.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                if (
                  event.key === 'Tab' ||
                  event.key === 'ArrowRight' ||
                  event.key === 'ArrowLeft' ||
                  event.key === 'Home' ||
                  event.key === 'End'
                ) {
                  event.preventDefault();
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? buttons.length - 1
                        : (index +
                            (event.key === 'ArrowLeft' ||
                            (event.key === 'Tab' && event.shiftKey)
                              ? -1
                              : 1) +
                            buttons.length) %
                          buttons.length;
                  buttons[next]?.focus();
                }
              }}
            >
              <div className={styles.heading}>
                <div>
                  <span className={styles.eyebrow}>YOUR PRIVATE RATING</span>
                  <h3>{score ? 'Change your rating' : 'How was it?'}</h3>
                </div>
                <strong>
                  {displayed || '—'}
                  <small> / 10</small>
                </strong>
              </div>
              <div
                className={styles.scale}
                role="group"
                aria-label="Choose a rating out of 10"
                onMouseLeave={() => setPreview(null)}
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <button
                    type="button"
                    key={i}
                    ref={(element) => {
                      segments.current[i] = element;
                    }}
                    disabled={rating.pending}
                    className={i < displayed ? styles.selected : ''}
                    aria-label={`Rate ${i + 1} out of 10`}
                    aria-pressed={score === i + 1}
                    onMouseEnter={() => setPreview(i + 1)}
                    onFocus={() => setPreview(i + 1)}
                    onBlur={() => setPreview(null)}
                    onClick={() => void save(i + 1)}
                  >
                    <span>{i + 1}</span>
                  </button>
                ))}
              </div>
              <div className={styles.scaleFoot}>
                <span>Not for me</span>
                <span>Exceptional</span>
              </div>
              <div className={styles.bottom}>
                <span role="status">{message || 'Select a score to save'}</span>
                {score !== null && (
                  <button
                    type="button"
                    disabled={rating.pending}
                    ref={removeButton}
                    onClick={() => void save(null)}
                  >
                    Remove rating
                  </button>
                )}
              </div>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      )}
      {!open && message && (
        <div role="status" className={styles.feedback}>
          {message}
        </div>
      )}
      {readError && rating.available && (
        <div role="alert" className={styles.feedback}>
          Your rating is unavailable.{' '}
          <button onClick={() => void rating.refetch()}>Try again</button>
        </div>
      )}
      {offer && (
        <WatchedOffer movieId={movieId} dismiss={() => setOffer(false)} />
      )}
      {guidance && (
        <Dialog.Root open onOpenChange={setGuidance}>
          <Dialog.Portal>
            <Dialog.Overlay className={styles.overlay} />
            <Dialog.Content className={styles.guidance}>
              <Dialog.Title>
                {unavailable ? 'Let’s reconnect.' : 'Keep your ratings close.'}
              </Dialog.Title>
              <Dialog.Description>
                {unavailable
                  ? 'We could not confirm your account. Check it again to manage your ratings.'
                  : 'Sign in to rate this film privately. Your rating will not be saved automatically.'}
              </Dialog.Description>
              {unavailable ? (
                <button onClick={() => void revalidate()}>
                  Check account again
                </button>
              ) : (
                <Link
                  href={`/login?next=${encodeURIComponent(authReturnDestination('?next=' + encodeURIComponent(window.location.pathname + window.location.search)))}`}
                >
                  Sign in
                </Link>
              )}
              <Dialog.Close>Cancel</Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}

/** Mount only after a successful save, when membership is actually needed. */
export function WatchedOffer({
  movieId,
  dismiss,
  savedLabel = 'Rating',
}: {
  movieId: number;
  dismiss: () => void;
  savedLabel?: 'Rating' | 'Review';
}) {
  const membership = useLibraryMembership(movieId);
  const [message, setMessage] = useState('');
  async function markWatched() {
    setMessage('Saving…');
    try {
      await membership.mutate({ isWatched: true });
      setMessage('Marked as watched.');
    } catch {
      setMessage(
        `Could not mark as watched. Your ${savedLabel.toLowerCase()} is saved.`,
      );
    }
  }
  return (
    <>
      {membership.value &&
        !membership.value.isWatched &&
        !membership.readError && (
          <div className={styles.feedback} role="status">
            {savedLabel} saved.{' '}
            <button
              type="button"
              disabled={membership.status === 'pending' || membership.locked}
              onClick={() => void markWatched()}
            >
              Mark as watched
            </button>
            <button type="button" onClick={dismiss}>
              Dismiss
            </button>
          </div>
        )}
      {message && (
        <div className={styles.feedback} role="status">
          {message}
        </div>
      )}
    </>
  );
}
