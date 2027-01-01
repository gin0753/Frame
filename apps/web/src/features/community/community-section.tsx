'use client';
import { LoadingText, Spinner } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { useAuth } from '../auth/provider';
import { useJournalDeps } from '../ratings/hooks';
import { communityKeys, communityOptions } from './queries';
import { CommunityEditor } from './community-editor';
import { CommunityReviewCard } from './review-card';
import { CommunityConfirmation } from './community-confirmation';
import type { ReplyEditorHandle } from './reply-editor';
import s from './community.module.css';

type Props = {
  movieId: number;
  title: string;
  artwork?: string;
  tmdbAverage: number | null;
  tmdbCount: number;
};
export function CommunitySection(props: Props) {
  const { scope } = useAuth();
  return (
    <Section
      key={`${scope.userId}:${scope.generation}:${props.movieId}`}
      {...props}
    />
  );
}
function Section({ movieId, title, artwork, tmdbAverage, tmdbCount }: Props) {
  const { state, revalidate } = useAuth();
  const deps = useJournalDeps();
  const [sort, setSort] = useState<'top' | 'latest'>('top');
  const [editor, setEditor] = useState(false);
  const replyEditors = useRef(new Map<string, ReplyEditorHandle>());
  const [submissions, setSubmissions] = useState<Record<string, boolean>>({});
  const submitting = Object.values(submissions).some(Boolean);
  const [sortConfirmation, setSortConfirmation] = useState<{
    sort: 'top' | 'latest';
    button: HTMLButtonElement;
    editor: ReplyEditorHandle;
  } | null>(null);
  function changeSort(next: 'top' | 'latest', button: HTMLButtonElement) {
    if (next === sort || submitting) return;
    const editors = [...replyEditors.current.values()];
    if (editors.some((editor) => editor.isBusy())) return;
    const dirty = editors.find((editor) => editor.isDirty());
    if (dirty) setSortConfirmation({ sort: next, button, editor: dirty });
    else applySort(next, button);
  }
  function applySort(next: 'top' | 'latest', button: HTMLButtonElement) {
    for (const editor of replyEditors.current.values()) editor.discard();
    setSort(next);
    setSortConfirmation(null);
    requestAnimationFrame(() => button.focus({ preventScroll: true }));
  }
  const [disclosure, setDisclosure] = useState({
    all: false,
    overrides: {} as Record<string, boolean>,
  });
  const opener = useRef<HTMLButtonElement>(null);
  const authenticated = state.status === 'authenticated' && !!deps.scope.userId;
  const query = useInfiniteQuery({
    ...communityOptions(deps, movieId, sort),
    enabled: state.status === 'unauthenticated' || authenticated,
    placeholderData: (previous, previousQuery) =>
      (state.status === 'unauthenticated' || authenticated) &&
      communityKeys
        .movie(deps.scope, movieId)
        .every((part, index) => previousQuery?.queryKey[index] === part)
        ? previous
        : undefined,
  });
  const summary = query.data?.pages[0];
  const reviews = [
    ...new Map(
      query.data?.pages
        .flatMap((page) => page.items)
        .map((review) => [review.id, review]) ?? [],
    ).values(),
  ];
  async function refreshed() {
    await deps.client.resetQueries({
      queryKey: communityKeys.movie(deps.scope, movieId),
    });
  }
  return (
    <section className={s.section} aria-labelledby={`community-${movieId}`}>
      <div className={s.titleRow}>
        <h2 id={`community-${movieId}`} tabIndex={-1}>
          Community reviews
        </h2>
        {authenticated && (
          <Button
            size="context"
            variant="secondary"
            type="button"
            className={s.primary}
            disabled={
              !summary ||
              query.isError ||
              query.isPlaceholderData ||
              summary.viewerReviewHidden
            }
            aria-describedby={
              summary?.viewerReviewHidden
                ? `community-${movieId}-moderation`
                : undefined
            }
            onClick={(event) => {
              opener.current = event.currentTarget;
              setEditor(true);
            }}
          >
            {summary?.viewerReviewHidden
              ? 'Public review hidden'
              : summary?.viewerReview
                ? 'Edit your public review'
                : 'Write a public review'}
          </Button>
        )}
      </div>
      <div className={s.ratings}>
        <div>
          <span>
            FRAME COMMUNITY
            <span
              className={`ml-2 inline-flex align-middle ${query.isFetching && summary ? '' : 'invisible'}`}
              aria-hidden="true"
            >
              <Spinner />
            </span>
          </span>
          <strong>
            {summary ? (
              summary.average === null ? (
                'Not rated yet'
              ) : (
                <>
                  {summary.average.toFixed(1)}
                  <small> / 10</small>
                </>
              )
            ) : query.isError ? (
              'Unavailable'
            ) : (
              '—'
            )}
          </strong>
          <p>
            {summary
              ? `${summary.reviewCount.toLocaleString('en-US')} ${summary.reviewCount === 1 ? 'review' : 'reviews'}`
              : 'Community rating'}
          </p>
        </div>
        <div>
          <span>TMDB AUDIENCE</span>
          <strong>
            {tmdbAverage !== null && tmdbCount > 0 ? (
              <>
                {tmdbAverage.toFixed(1)}
                <small> / 10</small>
              </>
            ) : (
              'Not rated yet'
            )}
          </strong>
          <p>{tmdbCount.toLocaleString('en-US')} votes</p>
        </div>
      </div>
      <div className={s.entry}>
        {state.status === 'unauthenticated' ? (
          <p>
            <Link
              href={`/login?next=${encodeURIComponent(`/movies/${movieId}`)}`}
            >
              Sign in to write a review
            </Link>
          </p>
        ) : state.status === 'unavailable' ? (
          <p>
            Your account could not be checked.{' '}
            <Button
              size="context"
              variant="link"
              type="button"
              onClick={() => void revalidate()}
            >
              Check account again
            </Button>
          </p>
        ) : !authenticated ? (
          <p role="status">
            <LoadingText>Checking your account…</LoadingText>
          </p>
        ) : summary?.viewerReviewHidden ? (
          <p id={`community-${movieId}-moderation`}>
            Your public review is hidden by moderation. Another review for this
            movie cannot be published.
          </p>
        ) : null}
      </div>
      <div className={s.toolbar}>
        <button
          type="button"
          role="switch"
          className={s.spoilerToggle}
          aria-checked={disclosure.all}
          onClick={() =>
            setDisclosure((previous) => ({ all: !previous.all, overrides: {} }))
          }
        >
          <span className={s.switchTrack} aria-hidden="true" />
          Show spoilers
        </button>
        <div
          className={s.sorts}
          role="group"
          aria-label="Sort community reviews"
        >
          {(['top', 'latest'] as const).map((value) => (
            <Button
              size="context"
              variant="ghost"
              className="border-0! bg-transparent!"
              key={value}
              type="button"
              aria-pressed={sort === value}
              disabled={submitting}
              onClick={(event) => changeSort(value, event.currentTarget)}
            >
              {value === 'top' ? 'Top' : 'Latest'}
            </Button>
          ))}
        </div>
      </div>
      {query.isPending && state.status !== 'unavailable' && (
        <div
          className={s.skeleton}
          role="status"
          aria-label="Loading community reviews"
        >
          <span />
          <span />
          <span />
        </div>
      )}
      {query.isError && (
        <div className={s.feedback} role="alert">
          <p>
            Community reviews are temporarily unavailable. Your film details and
            private Journal are still available.
          </p>
          <Button
            size="context"
            variant="secondary"
            className="min-h-11 rounded-md px-4"
            type="button"
            onClick={() => void query.refetch()}
          >
            Try community again
          </Button>
        </div>
      )}
      {summary && !query.isError && reviews.length === 0 && (
        <div className={s.empty}>
          <h3>Be the first to review.</h3>
          <p>No community reviews yet. Share what stayed with you.</p>
        </div>
      )}
      <span className="sr-only" role="status">
        {query.isPlaceholderData && query.isFetching
          ? 'Updating community reviews…'
          : ''}
      </span>
      <div
        aria-busy={query.isFetching}
        inert={query.isPlaceholderData || undefined}
      >
        {reviews.map((review) => (
          <CommunityReviewCard
            key={review.id}
            review={review}
            movieId={movieId}
            disclosure={disclosure}
            editorRef={(handle) => {
              if (handle) replyEditors.current.set(review.id, handle);
              else replyEditors.current.delete(review.id);
            }}
            submissionChange={(busy) =>
              setSubmissions((previous) => ({
                ...previous,
                [review.id]: busy,
              }))
            }
            discloseReply={(id, revealed) =>
              setDisclosure((previous) => ({
                ...previous,
                overrides: { ...previous.overrides, [id]: revealed },
              }))
            }
            revealed={disclosure.overrides[review.id] ?? disclosure.all}
            disclose={(revealed) =>
              setDisclosure((previous) => ({
                ...previous,
                overrides: { ...previous.overrides, [review.id]: revealed },
              }))
            }
          />
        ))}
      </div>
      {query.hasNextPage && (
        <div className={s.loadMore}>
          <Button
            size="context"
            variant="secondary"
            type="button"
            className={s.secondary}
            disabled={query.isFetching}
            aria-busy={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
            loadingLabel={'Loading more…'}
          >
            {'Load more reviews'}
          </Button>
        </div>
      )}
      {editor && authenticated && (
        <CommunityEditor
          movieId={movieId}
          title={title}
          artwork={artwork}
          review={summary?.viewerReview ?? null}
          nameOnly={false}
          opener={opener}
          close={() => setEditor(false)}
          refreshed={refreshed}
        />
      )}
      {sortConfirmation && (
        <CommunityConfirmation
          kind="discard"
          busy={false}
          cancel={() => setSortConfirmation(null)}
          accept={() =>
            applySort(sortConfirmation.sort, sortConfirmation.button)
          }
          restoreFocus={() => sortConfirmation.editor.focus()}
        />
      )}
    </section>
  );
}
