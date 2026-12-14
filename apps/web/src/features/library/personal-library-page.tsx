'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  Search,
  ArrowUpRight,
  Film,
  RotateCcw,
  LockKeyhole,
} from 'lucide-react';
import {
  libraryCollectionQuerySchema,
  type Genre,
  type LibraryCollectionQuery,
} from '@frame/contracts';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { MovieArtwork } from '../movies/components/movie-artwork';
import { artwork } from '../movies/data/catalog-adapter';
import { movieImageFallbacks } from '../movies/data/image-fallbacks';
import { useAuth } from '../auth/provider';
import { useLibraryCollection } from './hooks';
import {
  collectionLabels,
  libraryHref,
  ordinaryLibraryHref,
  parseLibraryQuery,
  type Collection,
} from './navigation';
import { MembershipActions } from './membership-actions';
import { LibraryAtmosphere } from './library-atmosphere';
import styles from './personal-library.module.css';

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
  const params = useSearchParams();
  const { state, scope, revalidate } = useAuth();
  const { query } = parseLibraryQuery(params);
  const signInHref = `/login?next=${encodeURIComponent(query ? libraryHref(query) : '/library')}`;
  return (
    <div className={styles.page}>
      <div className={styles.stage}>
        <Header context="library" signInHref={signInHref} />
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
              <p className={styles.privacy}>
                <LockKeyhole size={12} aria-hidden="true" />
                Private to you
              </p>
            </nav>
            <div className={styles.body}>
              <div className={styles.masthead}>
                <h1>
                  My <em>library.</em>
                </h1>
              </div>
              <nav className={styles.tabs} aria-label="Library collections">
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
                  <button onClick={() => void revalidate()}>
                    Check account again
                  </button>
                </div>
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
                  genres={genres}
                />
              )}
            </div>
          </div>
        </main>
      </div>
      <Footer homeHref="/" showAssetCredits={false} />
    </div>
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
    <div className={styles.page}>
      <Header context="library" />
      <main id="main" className={styles.main}>
        <div className={styles.layout}>
          <div className={styles.sideNav} aria-hidden="true" />
          <div className={styles.body}>
            <div className={styles.masthead}>
              <h1>
                My <em>library.</em>
              </h1>
            </div>
            <LibrarySkeleton />
          </div>
        </div>
      </main>
    </div>
  );
}

function Controls({
  query,
  genres,
}: {
  query: LibraryCollectionQuery;
  genres: Genre[] | null;
}) {
  const router = useRouter();
  const [error, setError] = useState('');
  // Keep a selected fallback option's identity when the dictionary recovers.
  const genreOptions =
    query.genreId &&
    !genres?.some((genre) => String(genre.id) === query.genreId)
      ? [
          { id: Number(query.genreId), name: `Genre ${query.genreId}` },
          ...(genres ?? []),
        ]
      : (genres ?? []);
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const q = String(values.get('q') ?? '').trim();
    const genreId = String(values.get('genreId') ?? '');
    const result = libraryCollectionQuerySchema.safeParse({
      collection: query.collection,
      page: '1',
      sort: values.get('sort'),
      ...(q ? { q } : {}),
      ...(genreId ? { genreId } : {}),
    });
    if (!result.success) {
      setError(
        'Use a title of at most 200 characters and a valid genre and sort.',
      );
      return;
    }
    setError('');
    router.push(libraryHref(result.data), { scroll: false });
  }
  return (
    <>
      <form
        onSubmit={apply}
        className={styles.filters}
        aria-label="Collection controls"
      >
        <label className={styles.search}>
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search titles</span>
          <input
            type="search"
            name="q"
            defaultValue={query.q ?? ''}
            maxLength={200}
            placeholder="Search your collection"
          />
        </label>
        <label className={styles.genre}>
          <span className="sr-only">Genre</span>
          <select
            name="genreId"
            defaultValue={query.genreId ?? ''}
            aria-describedby={genres ? undefined : 'library-genres-unavailable'}
          >
            <option value="">All genres</option>
            {genreOptions.map((genre) => (
              <option key={genre.id} value={genre.id}>
                {genre.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Sort by</span>
          <select name="sort" defaultValue={query.sort}>
            <option value="updated">Recently updated</option>
            <option value="title">Title A–Z</option>
            <option value="release">Release date</option>
            {query.collection === 'watched' && (
              <option value="viewed">Viewing date</option>
            )}
          </select>
        </label>
        <button className={styles.apply} type="submit">
          Apply
        </button>
        {(query.q || query.genreId || query.sort !== 'updated') && (
          <Link
            className={styles.reset}
            href={ordinaryLibraryHref(query.collection)}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </Link>
        )}
      </form>
      {error && (
        <p role="alert" className={styles.outage}>
          {error}
        </p>
      )}
      {!genres && (
        <p id="library-genres-unavailable" className={styles.help}>
          Genre options are temporarily unavailable. Title search and sorting
          still work. Reload this page to retry genre options.
        </p>
      )}
    </>
  );
}

function CollectionView({
  query,
  genres,
}: {
  query: LibraryCollectionQuery;
  genres: Genre[] | null;
}) {
  const result = useLibraryCollection(query);
  const data = result.data;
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
      <LibraryAtmosphere empty={empty} />
      <div className={styles.collectionHeading}>
        <h2 id="library-heading" tabIndex={-1}>
          {collectionLabels[query.collection]}
          {data && <span className={styles.headingCount}>{data.total}</span>}
        </h2>
        <p>{descriptions[query.collection]}</p>
      </div>
      <Controls key={libraryHref(query)} query={query} genres={genres} />
      <div role="status" className={styles.fetchStatus}>
        {result.fetching && data ? 'Refreshing your collection…' : ''}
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
          <button onClick={() => void result.retry().catch(() => {})}>
            Try again <ArrowUpRight size={15} />
          </button>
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
            {data.items.map((item) => {
              const title = item.movie?.title ?? `Movie #${item.tmdbMovieId}`;
              return (
                <article
                  key={item.tmdbMovieId}
                  className={styles.card}
                  aria-label={title}
                >
                  <div className={styles.posterWrap}>
                    {item.movie ? (
                      <Link
                        className={styles.posterLink}
                        prefetch={false}
                        href={`/movies/${item.tmdbMovieId}`}
                        aria-label={`Explore ${title}`}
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
                  <MembershipActions
                    focusFallbackId="library-heading"
                    movieId={item.tmdbMovieId}
                    title={title}
                    primary={query.collection}
                  />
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
        <nav className={styles.pagination} aria-label="Collection pages">
          {data.page > 1 && (
            <Link href={libraryHref({ ...query, page: String(data.page - 1) })}>
              Previous
            </Link>
          )}
          <span>
            Page {data.page} of {pages}
          </span>
          {data.page < pages && (
            <Link href={libraryHref({ ...query, page: String(data.page + 1) })}>
              Next
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
