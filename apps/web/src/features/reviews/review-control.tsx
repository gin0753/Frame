'use client';
import { Spinner } from '@/components/ui/loading-indicator';
import { Button } from '@/components/ui/button';

import { useRef, useState, useSyncExternalStore } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { PenLine } from 'lucide-react';
import { useAuth } from '../auth/provider';
import { authReturnDestination } from '../auth/return-destination';
import rating from '../ratings/rating.module.css';
import { useReview } from './hooks';
import { ReviewModal } from './review-modal';
import type { ReviewFilm, ReviewRecord } from './model';
import s from './review.module.css';
const subscribe = () => () => {};
type Props = ReviewFilm & {
  historyRecord?: ReviewRecord;
  focusFallbackId?: string;
};
export function ReviewControl(props: Props) {
  const { scope } = useAuth();
  return (
    <Control
      key={`${scope.userId}:${scope.generation}:${props.movieId}`}
      {...props}
    />
  );
}
function Control({ historyRecord, focusFallbackId, ...film }: Props) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const { state, revalidate } = useAuth();
  const result = useReview(film.movieId, historyRecord === undefined);
  const record = historyRecord ?? result.data?.review ?? null;
  const [mode, setMode] = useState<'read' | 'edit' | 'delete' | null>(null);
  const [guidance, setGuidance] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const anonymous = hydrated && state.status === 'unauthenticated';
  const unavailable = hydrated && state.status === 'unavailable';
  const loading = !historyRecord && result.isPending;
  const failed = !historyRecord && result.isError;
  function start(
    event: React.MouseEvent<HTMLButtonElement>,
    intent: 'read' | 'edit' | 'delete',
  ) {
    opener.current = event.currentTarget;
    if (anonymous || unavailable) setGuidance(true);
    else setMode(intent);
  }
  return (
    <div className={historyRecord ? s.historyActions : s.control}>
      {historyRecord ? (
        <>
          <Button
            size="context"
            variant="link"
            type="button"
            className={s.historyRead}
            aria-label={`Read full review of ${film.title}`}
            onClick={(event) => start(event, 'read')}
          >
            Read full review
          </Button>
          <Button
            size="context"
            variant="link"
            type="button"
            aria-label={`Edit review of ${film.title}`}
            onClick={(event) => start(event, 'edit')}
          >
            Edit review
          </Button>
          <Button
            size="context"
            variant="destructive-ghost"
            type="button"
            aria-label={`Delete review of ${film.title}`}
            onClick={(event) => start(event, 'delete')}
          >
            Delete review
          </Button>
        </>
      ) : (
        <Button
          size="context"
          variant="secondary"
          type="button"
          className={rating.action}
          disabled={
            !hydrated ||
            (!anonymous &&
              !unavailable &&
              (!result.available || loading || failed))
          }
          onClick={(event) => start(event, record ? 'read' : 'edit')}
        >
          {loading && !anonymous && !unavailable ? (
            <Spinner />
          ) : (
            <PenLine size={16} aria-hidden="true" />
          )}
          {anonymous || unavailable
            ? 'Write a review'
            : loading
              ? 'Loading review…'
              : record
                ? 'Your review'
                : 'Write a review'}
        </Button>
      )}
      {failed && result.available && (
        <div className={rating.feedback} role="alert">
          <p>Your review is unavailable.</p>
          <Button
            size="context"
            variant="secondary"
            className={rating.recoveryAction}
            type="button"
            onClick={() => void result.refetch()}
          >
            Try again
          </Button>
        </div>
      )}
      {mode && (
        <ReviewModal
          {...film}
          record={record}
          initialMode={mode}
          pending={result.pending}
          save={result.save}
          close={() => setMode(null)}
          opener={opener}
          focusFallbackId={focusFallbackId}
        />
      )}
      {guidance && (
        <Dialog.Root open onOpenChange={setGuidance}>
          <Dialog.Portal>
            <Dialog.Overlay className={rating.overlay} />
            <Dialog.Content
              className={rating.guidance}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                opener.current?.focus();
              }}
            >
              <Dialog.Title>
                {unavailable ? 'Let’s reconnect.' : 'Keep your thoughts close.'}
              </Dialog.Title>
              <Dialog.Description>
                {unavailable
                  ? 'Check your account again to manage your private reviews.'
                  : 'Sign in to write a private review. Nothing will be saved automatically.'}
              </Dialog.Description>
              {unavailable ? (
                <Button
                  size="context"
                  variant="link"
                  type="button"
                  onClick={() => void revalidate()}
                >
                  Check account again
                </Button>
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
