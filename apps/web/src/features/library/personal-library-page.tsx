'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Film, LockKeyhole, Check } from 'lucide-react';
import {
  type Genre,
  type LibraryCollectionQuery,
  type LibraryRemoval,
  genresResponseSchema,
} from '@frame/contracts';
import { StandardShell } from '@/components/layout/standard-shell';
import { MovieArtwork } from '../movies/components/movie-artwork';
import { artwork } from '../movies/data/catalog-adapter';
import { movieImageFallbacks } from '../movies/data/image-fallbacks';
import { useAuth } from '../auth/provider';
import { useLibraryCollection, useLibraryRemoval } from './hooks';
import {
  collectionLabels,
  libraryHref,
  ordinaryLibraryHref,
  parseLibraryQuery,
  type Collection,
} from './navigation';
import { MembershipActions } from './membership-actions';
import { CollectionControls } from './collection-controls';
import { RemovalDialog } from './removal-dialog';
import { LibraryAtmosphere } from './library-atmosphere';
import styles from './personal-library.module.css';
import { RatingsHistory } from '../ratings/rating-history';
import { parseRatingsQuery, ratingsHref } from '../ratings/navigation';
import { ReviewsHistory } from '../reviews/reviews-history';
import { parseReviewsQuery, reviewsHref } from '../reviews/navigation';

const descriptions = {
  watchlist: 'A little collection of what comes next.',
  favorites: 'The films that stay with you.',
  watched: 'A record of the stories you have seen.',
};
const emptyTitles = {
  watchlist: 'Your next story starts here.',
  favorites: 'Keep the films you love.',
  watched: 'Every film leaves a trace.',
};

export function PersonalLibraryPage({ genres }: { genres: Genre[] | null }) {
  const [recoveredGenres, setRecoveredGenres] = useState<Genre[] | null>(null);
  const availableGenres = genres?.length ? genres : recoveredGenres;
  const [genreRetry, setGenreRetry] = useState<'idle' | 'pending' | 'failed'>(
    'idle',
  );
  async function retryGenres() {
    setGenreRetry('pending');
    try {
      const response = await fetch('/api/v1/genres', { cache: 'no-store' });
      if (!response.ok) throw new Error('Genre request failed');
      const result = genresResponseSchema.parse(await response.json());
      if (!result.items.length) throw new Error('No genres available');
      setRecoveredGenres(result.items);
      setGenreRetry('idle');
    } catch {
      setGenreRetry('failed');
    }
  }
  const params = useSearchParams();
  const { state, scope, revalidate } = useAuth();
  const ratingsView = params.get('view') === 'ratings';
  const ratingsQuery = ratingsView ? parseRatingsQuery(params) : null;
  const reviewsView = params.get('view') === 'reviews';
  const reviewsQuery = reviewsView ? parseReviewsQuery(params) : null;
  const { query } =
    ratingsView || reviewsView ? { query: null } : parseLibraryQuery(params);
  const signInHref = `/login?next=${encodeURIComponent(reviewsQuery ? reviewsHref(reviewsQuery) : ratingsQuery ? ratingsHref(ratingsQuery) : query ? libraryHref(query) : '/library')}`;
  const tabs = useRef<HTMLElement>(null);
  const selectedView = reviewsQuery
    ? 'reviews'
    : ratingsQuery
      ? 'ratings'
      : query?.collection;
  useLayoutEffect(() => {
    function revealSelectedTab() {
      const nav = tabs.current;
      const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!nav?.clientWidth || !active) return;
      const container = nav.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.right > container.right)
        nav.scrollLeft += item.right - container.right;
      else if (item.left < container.left)
        nav.scrollLeft += item.left - container.left;
    }
    revealSelectedTab();
    window.addEventListener('resize', revealSelectedTab);
    return () => window.removeEventListener('resize', revealSelectedTab);
  }, [selectedView]);
  return (
    <StandardShell context="library" signInHref={signInHref}>
      <div className={styles.stage}>
        <main id="main" className={styles.main}>
          <div className={styles.layout}>
            <nav className={styles.sideNav} aria-label="Your collections">
              <span>YOUR COLLECTIONS</span>
              {(Object.keys(collectionLabels) as Collection[]).map(
                (collection) => (
                  <Link
                    key={collection}
                    href={ordinaryLibraryHref(collection)}
                    aria-current={
                      query?.collection === collection ? 'page' : undefined
                    }
                  >
                    {collectionLabels[collection]}
                  </Link>
                ),
              )}
              <span className={styles.journalLabel}>JOURNAL</span>
              <Link
                href={ratingsHref()}
                aria-current={ratingsQuery ? 'page' : undefined}
              >
                Ratings
              </Link>
              <Link
                href={reviewsHref()}
                aria-current={reviewsQuery ? 'page' : undefined}
              >
                Reviews
              </Link>
              <p className={styles.privacy}>
                <LockKeyhole size={12} aria-hidden="true" />
                Private to you
              </p>
            </nav>
            <div className={styles.body}>
              <div className={styles.masthead}>
                <h1>
                  My <em>Library.</em>
                </h1>
              </div>
              <nav
                ref={tabs}
                className={styles.tabs}
                aria-label="Library collections"
              >
                {(Object.keys(collectionLabels) as Collection[]).map(
                  (collection) => (
                    <Link
                      key={collection}
                      href={ordinaryLibraryHref(collection)}
                      aria-current={
                        query?.collection === collection ? 'page' : undefined
                      }
                    >
                      {collectionLabels[collection]}
                    </Link>
                  ),
                )}
                <Link
                  href={ratingsHref()}
                  aria-current={ratingsQuery ? 'page' : undefined}
                >
                  Ratings
                </Link>
                <Link
                  href={reviewsHref()}
                  aria-current={reviewsQuery ? 'page' : undefined}
                >
                  Reviews
                </Link>
              </nav>
              {state.status === 'loading' ? (
                <LibrarySkeleton />
              ) : state.status === 'unauthenticated' ? (
                <div className={styles.message}>
                  <h2>A space for your stories.</h2>
                  <p>Sign in to open your personal library.</p>
                  <Link href={signInHref}>
                    Sign in <ArrowUpRight size={15} />
                  </Link>
                </div>
              ) : state.status === 'unavailable' || !scope.userId ? (
                <div className={styles.message} role="alert">
                  <h2>Let’s reconnect.</h2>
                  <p>
                    We couldn’t confirm your account. Your library stays
                    private.
                  </p>
                  <Button
                    size="context"
                    variant="link"
                    onClick={() => void revalidate()}
                  >
                    Check account again
                  </Button>
                </div>
              ) : reviewsQuery ? (
                <ReviewsHistory
                  key={`${scope.userId}:${scope.generation}`}
                  query={reviewsQuery}
                />
              ) : ratingsQuery ? (
                <RatingsHistory
                  key={`${scope.userId}:${scope.generation}`}
                  query={ratingsQuery}
                />
              ) : !query ? (
                <div className={styles.message} role="alert">
                  <h2>This view is out of frame.</h2>
                  <p>
                    One of the collection controls is invalid. Return to your
                    Watchlist to continue.
                  </p>
                  <Link href={ordinaryLibraryHref('watchlist')}>
                    Open Watchlist
                  </Link>
                </div>
              ) : (
                <CollectionView
                  key={`${scope.userId}:${scope.generation}`}
                  query={query}
                  genres={availableGenres}
                  genreRetry={genreRetry}
                  retryGenres={retryGenres}
                />
              )}
            </div>
          </div>
        </main>
      </div>
    </StandardShell>
  );
}

export function LibrarySkeleton() {
  return (
    <div role="status" aria-label="Loading collection" aria-busy="true">
      <span className="sr-only">Loading your films…</span>
      <div className={styles.grid}>
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={styles.skeleton} />
        ))}
      </div>
    </div>
  );
}

export function LibraryOpening() {
  return (
    <StandardShell context="library">
      <main id="main" className={styles.main}>
        <div className={styles.layout}>
          <div className={styles.sideNav} aria-hidden="true" />
          <div className={styles.body}>
            <div className={styles.masthead}>
              <h1>
                My <em>Library.</em>
              </h1>
            </div>
            <LibrarySkeleton />
          </div>
        </div>
      </main>
    </StandardShell>
  );
}

function CollectionView({
  query,
  genres,
  genreRetry,
  retryGenres,
}: {
  query: LibraryCollectionQuery;
  genres: Genre[] | null;
  genreRetry: 'idle' | 'pending' | 'failed';
  retryGenres: () => Promise<void>;
}) {
  const result = useLibraryCollection(query);
  const router = useRouter();
  const bulk = useLibraryRemoval();
  const location = libraryHref(query);
  const currentLocation = useRef(location);
  useLayoutEffect(() => {
    currentLocation.current = location;
  }, [location]);
  const [selection, setSelection] = useState<{
    location: string;
    ids: number[];
  } | null>(null);
  const [confirmation, setConfirmation] = useState<LibraryRemoval | null>(null);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const selectTrigger = useRef<HTMLButtonElement>(null);
  const firstSelection = useRef<HTMLInputElement>(null);
  const confirmationTrigger = useRef<HTMLElement | null>(null);
  const [observed, setObserved] = useState(location);
  if (observed !== location) {
    setObserved(location);
    setSelection(null);
    setConfirmation(null);
    setNotice('');
    setFailed(false);
  }
  const data = result.data;
  const selecting = selection?.location === location;
  const selected = selecting
    ? selection.ids.filter((id) =>
        data?.items.some((item) => item.tmdbMovieId === id),
      )
    : [];
  const ready =
    result.status === 'confirmed' &&
    !result.placeholder &&
    !result.fetching &&
    !bulk.busy;
  const pageIds = data?.items.map((item) => item.tmdbMovieId) ?? [];
  const allSelected =
    pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const focusHeading = () =>
    document.getElementById('library-heading')?.focus();
  function toggle(id: number) {
    if (!ready) return;
    setSelection({
      location,
      ids: selected.includes(id)
        ? selected.filter((value) => value !== id)
        : [...selected, id],
    });
  }
  function ask(removal: LibraryRemoval) {
    confirmationTrigger.current = document.activeElement as HTMLElement;
    setConfirmation(removal);
  }
  async function remove() {
    if (!confirmation || bulk.pending) return;
    setNotice('');
    setFailed(false);
    try {
      const removal = confirmation;
      const result = await bulk.remove(removal);
      if (currentLocation.current !== location) return;
      setSelection(null);
      setConfirmation(null);
      confirmationTrigger.current = null;
      setNotice(
        `${result.removedCount} ${result.removedCount === 1 ? 'film removed' : 'films removed'} from ${collectionLabels[removal.collection]}.`,
      );
      if (removal.scope === 'all')
        router.push(ordinaryLibraryHref(query.collection), { scroll: false });
      else if (query.page !== '1')
        router.push(libraryHref({ ...query, page: '1' }), { scroll: false });
      requestAnimationFrame(focusHeading);
    } catch {
      if (currentLocation.current !== location) return;
      setConfirmation(null);
      setFailed(true);
      setNotice(
        'The removal could not be confirmed. Some changes may have completed. Refresh your collection before trying again.',
      );
    }
  }
  const filtered = !!(query.q || query.genreId);
  const global = filtered || query.sort === 'title' || query.sort === 'release';
  // Freshness governs revalidation, not the presentation of confirmed data
  // for this account/query. Errors and scope changes still retire this view.
  const empty =
    result.status === 'confirmed' &&
    data?.total === 0 &&
    !filtered &&
    data.items.length === 0;
  const pages = data ? Math.min(500, Math.ceil(data.total / data.pageSize)) : 0;
  return (
    <>
      <LibraryAtmosphere
        empty={empty}
        populated={
          (result.status === 'confirmed' || result.status === 'updating') &&
          !!data &&
          (data.items.length > 0 || data.total > 0 || filtered)
        }
        failed={result.status === 'error'}
      />
      <div className={styles.collectionHeading}>
        <h2 id="library-heading" tabIndex={-1}>
          {collectionLabels[query.collection]}
          {data && <span className={styles.headingCount}>{data.total}</span>}
        </h2>
        <div className={styles.headingActions}>
          {!selecting && !!data?.items.length && (
            <Button
              size="context"
              variant="secondary"
              ref={selectTrigger}
              type="button"
              disabled={!ready}
              onClick={() => {
                setSelection({ location, ids: [] });
                setNotice('');
                setFailed(false);
                requestAnimationFrame(() => firstSelection.current?.focus());
              }}
            >
              Select
            </Button>
          )}
          {!selecting && (filtered || (data && data.total > 0)) && (
            <Button
              size="context"
              variant="destructive-outline"
              className={styles.destructiveAction}
              type="button"
              disabled={bulk.busy || result.placeholder}
              onClick={() =>
                ask({ collection: query.collection, scope: 'all' })
              }
            >
              Clear collection
            </Button>
          )}
        </div>
        <p>{descriptions[query.collection]}</p>
      </div>
      {selecting ? (
        <div
          className={styles.selectionToolbar}
          role="group"
          aria-label="Collection selection"
        >
          <span role="status">{selected.length} selected on this page</span>
          <label className={styles.selectAll}>
            <input
              type="checkbox"
              checked={allSelected}
              ref={(input) => {
                if (input)
                  input.indeterminate = selected.length > 0 && !allSelected;
              }}
              disabled={!ready || !pageIds.length}
              onChange={() =>
                setSelection({ location, ids: allSelected ? [] : pageIds })
              }
            />
            Select all on this page
          </label>
          <Button
            size="context"
            variant="destructive-ghost"
            className={styles.destructiveAction}
            type="button"
            disabled={!ready || !selected.length}
            onClick={() =>
              ask({
                collection: query.collection,
                scope: 'selected',
                movieIds: selected,
              })
            }
          >
            Remove selected
          </Button>
          <Button
            size="context"
            variant="secondary"
            className={styles.doneSelection}
            type="button"
            disabled={bulk.pending}
            onClick={() => {
              setSelection(null);
              requestAnimationFrame(() => {
                if (selectTrigger.current?.isConnected)
                  selectTrigger.current.focus();
                else focusHeading();
              });
            }}
          >
            Done
          </Button>
        </div>
      ) : (
        <CollectionControls
          key={query.collection}
          query={query}
          genres={genres}
          genreRetry={genreRetry}
          retryGenres={retryGenres}
          disabled={bulk.busy || !!confirmation}
        />
      )}
      {notice && (
        <div
          className={failed ? styles.outage : styles.operationNotice}
          role={failed ? 'alert' : 'status'}
        >
          {notice}
          {failed && (
            <Button
              size="context"
              variant="secondary"
              type="button"
              disabled={bulk.pending || result.fetching}
              onClick={() =>
                void result
                  .retry()
                  .then(() => {
                    setFailed(false);
                    setNotice(
                      'Collection refreshed. Review your selection before trying again.',
                    );
                  })
                  .catch(() => {})
              }
            >
              Refresh collection
            </Button>
          )}
        </div>
      )}
      <div role="status" className={styles.fetchStatus}>
        {bulk.pending ? (
          <LoadingText>
            Removing films and refreshing your collection…
          </LoadingText>
        ) : result.fetching && data ? (
          result.placeholder ? (
            <LoadingText>
              Updating your collection… Previous results are shown.
            </LoadingText>
          ) : (
            <LoadingText>Refreshing your collection…</LoadingText>
          )
        ) : (
          ''
        )}
      </div>
      {result.status === 'loading' ? (
        <LibrarySkeleton />
      ) : result.status === 'error' ? (
        <div role="alert" className={styles.message}>
          <p className={styles.eyebrow}>A MOMENT OUT OF FRAME</p>
          <h3>
            {result.error?.code === 'CATALOG_UNAVAILABLE'
              ? 'Film details need a moment.'
              : 'Your library is taking a moment.'}
          </h3>
          <p>
            {global
              ? 'We couldn’t complete this collection query. Title and genre filters and title or release sorting depend on film details. Ordinary browsing is still available.'
              : 'We couldn’t refresh your collection. Your saved films have not been cleared.'}
          </p>
          <Button
            size="context"
            variant="link"
            onClick={() => void result.retry().catch(() => {})}
          >
            Try again <ArrowUpRight size={15} />
          </Button>
          {global && (
            <Link href={ordinaryLibraryHref(query.collection)}>
              Browse collection without filters
            </Link>
          )}
        </div>
      ) : data && data.items.length > 0 ? (
        <>
          {data.items.some((item) => item.catalogStatus !== 'live') && (
            <p className={styles.outage} role="status">
              Some film details are unavailable. You can still manage every
              saved membership.
            </p>
          )}
          <div className={styles.grid}>
            {data.items.map((item, index) => {
              const title = item.movie?.title ?? `Movie #${item.tmdbMovieId}`;
              return (
                <article
                  key={item.tmdbMovieId}
                  className={styles.card}
                  aria-label={title}
                  data-selected={
                    selecting ? selected.includes(item.tmdbMovieId) : undefined
                  }
                >
                  <div className={styles.posterWrap}>
                    {item.movie ? (
                      <Link
                        className={styles.posterLink}
                        prefetch={false}
                        href={`/movies/${item.tmdbMovieId}`}
                        aria-label={`Explore ${title}`}
                        inert={selecting || undefined}
                        aria-hidden={selecting || undefined}
                        tabIndex={selecting ? -1 : undefined}
                      >
                        <MovieArtwork
                          artwork={artwork(
                            item.movie.posterUrl,
                            'w500',
                            movieImageFallbacks.poster,
                          )}
                          sizes="(max-width: 700px) 44vw, (max-width: 1100px) 20vw, 16vw"
                          loading="lazy"
                        />
                        <span className={styles.posterShade} />
                      </Link>
                    ) : (
                      <div className={styles.posterFallback}>
                        <Film size={30} aria-hidden="true" />
                        <span>FRAME / {item.tmdbMovieId}</span>
                      </div>
                    )}
                  </div>
                  <div className={styles.cardMeta}>
                    {item.movie ? (
                      <Link
                        className={styles.titleLink}
                        prefetch={false}
                        href={`/movies/${item.tmdbMovieId}`}
                        inert={selecting || undefined}
                        aria-hidden={selecting || undefined}
                        tabIndex={selecting ? -1 : undefined}
                      >
                        {title}
                      </Link>
                    ) : (
                      <h3 className={styles.titleLink}>{title}</h3>
                    )}
                    <p>
                      {item.movie
                        ? [
                            item.movie.releaseDate?.slice(0, 4) ??
                              'Year unknown',
                            ...item.movie.genreIds.flatMap(
                              (id) =>
                                genres?.find((genre) => genre.id === id)
                                  ?.name ?? [],
                            ),
                          ].join(' · ')
                        : item.catalogStatus === 'removed'
                          ? 'No longer in the catalog'
                          : 'Film details temporarily unavailable'}
                    </p>
                  </div>
                  {selecting && (
                    <label
                      className={styles.selectionTarget}
                      data-library-selection
                    >
                      <input
                        ref={index === 0 ? firstSelection : undefined}
                        type="checkbox"
                        checked={selected.includes(item.tmdbMovieId)}
                        disabled={!ready}
                        onChange={() => toggle(item.tmdbMovieId)}
                        aria-label={`Select ${title}`}
                      />
                      <span aria-hidden="true">
                        {selected.includes(item.tmdbMovieId) && (
                          <Check size={17} />
                        )}
                      </span>
                    </label>
                  )}
                  <div
                    className={selecting ? styles.selectionHidden : undefined}
                    inert={selecting || undefined}
                    aria-hidden={selecting || undefined}
                  >
                    <MembershipActions
                      focusFallbackId="library-heading"
                      movieId={item.tmdbMovieId}
                      title={title}
                      primary={query.collection}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </>
      ) : data ? (
        <div
          className={`${styles.empty} ${empty ? styles.collectionEmpty : ''}`}
        >
          {empty && (
            <div className={styles.emptyArt} aria-hidden="true">
              <span>F</span>
              <i>✳</i>
            </div>
          )}
          <div>
            <p className={styles.eyebrow}>
              {filtered
                ? 'NOTHING IN THIS FRAME'
                : data.total > 0
                  ? 'BEYOND THIS FRAME'
                  : 'A COLLECTION WAITING TO BEGIN'}
            </p>
            <h3>
              {filtered
                ? 'No films found.'
                : data.total > 0
                  ? 'This page has no films.'
                  : emptyTitles[query.collection]}
            </h3>
            <p>
              {filtered
                ? 'Try another title or genre, or clear your filters.'
                : data.total > 0
                  ? 'Your collection may have changed. Return to its first page.'
                  : 'Discover films, then save the stories you want to return to.'}
            </p>
            <Link
              href={
                !empty && (filtered || data.total > 0 || global)
                  ? ordinaryLibraryHref(query.collection)
                  : '/discover'
              }
            >
              {empty
                ? 'Discover films'
                : filtered || global
                  ? 'Browse collection without filters'
                  : data.total > 0
                    ? 'Back to first page'
                    : 'Discover films'}{' '}
              <ArrowUpRight size={15} />
            </Link>
          </div>
        </div>
      ) : null}
      {data && result.status !== 'error' && pages > 1 && (
        <nav
          className={styles.pagination}
          aria-label="Collection pages"
          inert={result.placeholder || bulk.pending}
          aria-hidden={result.placeholder || bulk.pending || undefined}
          data-pending={result.placeholder || bulk.pending || undefined}
        >
          {data.page > 1 && (
            <Link
              href={libraryHref({ ...query, page: String(data.page - 1) })}
              scroll={false}
            >
              Previous
            </Link>
          )}
          <span>
            Page {data.page} of {pages}
          </span>
          {data.page < pages && (
            <Link
              href={libraryHref({ ...query, page: String(data.page + 1) })}
              scroll={false}
            >
              Next
            </Link>
          )}
        </nav>
      )}
      {confirmation && (
        <RemovalDialog
          removal={confirmation}
          total={
            !filtered && data && !result.placeholder ? data.total : undefined
          }
          pending={bulk.pending}
          disabled={bulk.busy}
          close={() => setConfirmation(null)}
          confirm={() => void remove()}
          restoreFocus={() => {
            if (confirmationTrigger.current?.isConnected)
              confirmationTrigger.current.focus();
            else focusHeading();
          }}
        />
      )}
    </>
  );
}
