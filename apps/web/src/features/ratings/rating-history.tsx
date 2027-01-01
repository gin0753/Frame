'use client';
import { LoadingText, Spinner } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Film, ArrowUpRight } from 'lucide-react';
import type { JournalHistoryQuery } from '@frame/contracts';
import { MovieArtwork } from '../movies/components/movie-artwork';
import { artwork } from '../movies/data/catalog-adapter';
import { movieImageFallbacks } from '../movies/data/image-fallbacks';
import library from '../library/personal-library.module.css';
import { RatingControl } from './rating-control';
import { useRatingsHistory } from './hooks';
import { ratingsHref } from './navigation';
import styles from './rating-history.module.css';
export function RatingsHistory({ query }: { query: JournalHistoryQuery }) {
  const router = useRouter();
  const result = useRatingsHistory(query);
  const data = result.data;
  return (
    <section aria-labelledby="ratings-heading" aria-busy={result.isFetching}>
      <div className={library.collectionHeading}>
        <div>
          <h2 id="ratings-heading" tabIndex={-1}>
            Ratings{' '}
            {data && (
              <span className={library.headingCount}>{data.totalResults}</span>
            )}
            <span
              className={`ml-2 inline-flex align-middle ${result.isFetching && data ? '' : 'invisible'}`}
              aria-hidden="true"
            >
              <Spinner />
            </span>
          </h2>
          <p>The films you have scored, all in one place.</p>
        </div>
      </div>
      <span role="status" className="sr-only">
        {result.isPlaceholderData && result.isFetching
          ? 'Updating your ratings. Previous results remain visible.'
          : ''}
      </span>
      <div className={styles.toolbar}>
        <span>YOUR PRIVATE JOURNAL</span>
        <label>
          Sort by{' '}
          <select
            value={query.sort}
            onChange={(event) =>
              router.push(
                ratingsHref({
                  page: '1',
                  sort: event.target.value as JournalHistoryQuery['sort'],
                }),
                { scroll: false },
              )
            }
          >
            <option value="updated">Recently updated</option>
            <option value="score">Highest rated</option>
          </select>
        </label>
      </div>
      {result.isPending ? (
        <div
          className={library.grid}
          role="status"
          aria-label="Loading ratings"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <div className={library.skeleton} key={i} />
          ))}
        </div>
      ) : result.isError ? (
        <div role="alert" className={library.message}>
          <h3>Your ratings are taking a moment.</h3>
          <p>We could not load your journal.</p>
          <Button
            size="context"
            variant="link"
            onClick={() => void result.refetch()}
          >
            Try again <ArrowUpRight size={15} />
          </Button>
        </div>
      ) : !data ? (
        <div role="status">
          <LoadingText>Loading ratings…</LoadingText>
        </div>
      ) : data.items.length === 0 ? (
        <div className={library.empty}>
          <div>
            <p className={library.eyebrow}>YOUR JOURNAL</p>
            <h3>
              {data.totalResults
                ? 'This page has no films.'
                : 'Your story starts here.'}
            </h3>
            <p>
              {data.totalResults
                ? 'Return to the first page to see your ratings.'
                : 'Ratings you give films will find a home here.'}
            </p>
            {data.totalResults > 0 && (
              <Link href={ratingsHref()}>First page</Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div
            className={`${library.grid} ${styles.ratingsGrid}`}
            inert={result.isPlaceholderData || undefined}
          >
            {data.items.map((item) => {
              const title = item.movie?.title ?? `Movie #${item.tmdbMovieId}`;
              return (
                <article
                  className={`${library.card} ${styles.ratingCard}`}
                  key={item.tmdbMovieId}
                >
                  <div className={library.posterWrap}>
                    {item.movie ? (
                      <Link
                        href={`/movies/${item.tmdbMovieId}`}
                        prefetch={false}
                        className={library.posterLink}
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
                        <span className={library.posterShade} />
                      </Link>
                    ) : (
                      <div className={library.posterFallback}>
                        <Film size={30} aria-hidden="true" />
                        <span>FRAME / {item.tmdbMovieId}</span>
                      </div>
                    )}
                  </div>
                  <div className={`${library.cardMeta} ${styles.ratingMeta}`}>
                    {item.movie ? (
                      <Link
                        className={library.titleLink}
                        href={`/movies/${item.tmdbMovieId}`}
                        prefetch={false}
                      >
                        {title}
                      </Link>
                    ) : (
                      <h3 className={library.titleLink}>{title}</h3>
                    )}
                    <p>
                      {item.movie
                        ? (item.movie.releaseDate?.slice(0, 4) ??
                          'Year unknown')
                        : item.catalogStatus === 'removed'
                          ? 'No longer in the catalog'
                          : 'Film details temporarily unavailable'}
                    </p>
                  </div>
                  <RatingControl
                    movieId={item.tmdbMovieId}
                    title={title}
                    historyScore={item.score}
                    focusFallbackId="ratings-heading"
                  />
                </article>
              );
            })}
          </div>
          {data.totalPages > 1 && (
            <nav
              className={library.pagination}
              aria-label="Rating pages"
              inert={result.isPlaceholderData || undefined}
            >
              {data.page > 1 && (
                <Link
                  href={ratingsHref({ ...query, page: String(data.page - 1) })}
                  scroll={false}
                >
                  Previous
                </Link>
              )}
              <span>
                Page {data.page} of {data.totalPages}
              </span>
              {data.page < Math.min(data.totalPages, 500) && (
                <Link
                  href={ratingsHref({ ...query, page: String(data.page + 1) })}
                  scroll={false}
                >
                  Next
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
