'use client';
import { LoadingText, Spinner } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import Link from 'next/link';
import { Film } from 'lucide-react';
import type { ReviewHistoryQuery } from '@frame/contracts';
import { MovieArtwork } from '../movies/components/movie-artwork';
import { artwork } from '../movies/data/catalog-adapter';
import { movieImageFallbacks } from '../movies/data/image-fallbacks';
import library from '../library/personal-library.module.css';
import { useReviewsHistory } from './hooks';
import { ReviewControl } from './review-control';
import { reviewsHref } from './navigation';
import s from './review.module.css';

export function ReviewsHistory({ query }: { query: ReviewHistoryQuery }) {
  const result = useReviewsHistory(query);
  const data = result.data;
  return (
    <section aria-labelledby="reviews-heading" aria-busy={result.isFetching}>
      <div className={library.collectionHeading}>
        <div>
          <h2 id="reviews-heading" tabIndex={-1}>
            Reviews{' '}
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
          <p>The moments that stayed with you.</p>
        </div>
      </div>
      <span role="status" className="sr-only">
        {result.isPlaceholderData && result.isFetching
          ? 'Updating your reviews. Previous results remain visible.'
          : ''}
      </span>
      <div className={s.toolbar}>
        <span>YOUR PRIVATE JOURNAL</span>
        <span>Recently updated</span>
      </div>
      {result.isPending ? (
        <div role="status" aria-label="Loading reviews">
          <LoadingText>Loading your reviews…</LoadingText>
        </div>
      ) : result.isError && !data ? (
        <div className={library.message} role="alert">
          <h3>Your reviews are taking a moment.</h3>
          <p>We could not load your journal.</p>
          <Button
            size="context"
            variant="link"
            type="button"
            onClick={() => void result.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : data ? (
        <>
          {result.isError && (
            <p role="alert">
              We could not refresh your reviews.{' '}
              <Button
                size="context"
                variant="link"
                type="button"
                onClick={() => void result.refetch()}
              >
                Try again
              </Button>
            </p>
          )}
          {!data.items.length ? (
            <div className={library.empty}>
              <div>
                <p className={library.eyebrow}>YOUR JOURNAL</p>
                <h3>
                  {data.totalResults
                    ? 'This page has no reviews.'
                    : 'A space for your reflections.'}
                </h3>
                <p>
                  {data.totalResults
                    ? 'Return to the first page to see your reviews.'
                    : 'Your thoughts on the films you discover will find a home here.'}
                </p>
                {data.totalResults > 0 && (
                  <Link href={reviewsHref()}>First page</Link>
                )}
              </div>
            </div>
          ) : (
            <div
              className={s.editorial}
              inert={result.isPlaceholderData || undefined}
            >
              {data.items.map((item) => {
                const title = item.movie?.title ?? `Movie #${item.tmdbMovieId}`;
                const poster = item.movie
                  ? artwork(
                      item.movie.posterUrl,
                      'w500',
                      movieImageFallbacks.poster,
                    )
                  : undefined;
                return (
                  <article key={item.tmdbMovieId}>
                    {item.movie ? (
                      <Link
                        href={`/movies/${item.tmdbMovieId}`}
                        prefetch={false}
                        className={s.poster}
                        aria-label={`Explore ${title}`}
                      >
                        <MovieArtwork
                          artwork={poster!}
                          sizes="120px"
                          loading="lazy"
                        />
                      </Link>
                    ) : (
                      <div
                        className={s.poster}
                        aria-label="Film artwork unavailable"
                      >
                        <Film size={26} aria-hidden="true" />
                      </div>
                    )}
                    <div>
                      <p className={s.meta}>
                        {item.movie
                          ? (item.movie.releaseDate?.slice(0, 4) ??
                            'Year unknown')
                          : item.catalogStatus === 'removed'
                            ? 'No longer in the catalog'
                            : 'Film details temporarily unavailable'}
                      </p>
                      <h3>
                        {item.movie ? (
                          <Link
                            href={`/movies/${item.tmdbMovieId}`}
                            prefetch={false}
                          >
                            {title}
                          </Link>
                        ) : (
                          title
                        )}
                      </h3>
                      <p className={s.excerpt}>{item.body}</p>
                      <p className={s.meta}>
                        <time dateTime={item.updatedAt}>
                          {new Intl.DateTimeFormat('en', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            timeZone: 'UTC',
                          }).format(new Date(item.updatedAt))}
                        </time>
                        {item.rating &&
                          ` · Your rating · ${item.rating.score}/10`}
                      </p>
                      <ReviewControl
                        movieId={item.tmdbMovieId}
                        title={title}
                        artwork={poster}
                        historyRecord={item}
                        focusFallbackId="reviews-heading"
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {data.totalPages > 1 && (
            <nav
              className={library.pagination}
              aria-label="Review pages"
              inert={result.isPlaceholderData || undefined}
            >
              {data.page > 1 && (
                <Link
                  href={reviewsHref({ ...query, page: String(data.page - 1) })}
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
                  href={reviewsHref({ ...query, page: String(data.page + 1) })}
                  scroll={false}
                >
                  Next
                </Link>
              )}
            </nav>
          )}
        </>
      ) : (
        <p role="status">
          <LoadingText>Loading your reviews…</LoadingText>
        </p>
      )}
    </section>
  );
}
