import { LoadingText } from '@/components/ui/loading-indicator';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import type { DiscoverQuery, GenresResponse } from '@frame/contracts';
import type { ReactNode } from 'react';
import { CatalogRetry } from '@/features/movies/components/catalog-retry';
import { MovieResultsGrid } from '@/features/movies/components/movie-results-grid';
import { toMoviePreview } from '@/features/movies/data/catalog-adapter';
import { movieImageFallbacks } from '@/features/movies/data/image-fallbacks';
import { discoverSortLabels } from '@/features/movies/data/discover-params';
import { CatalogReadError, discoverMovies } from '@/lib/server/catalog';
import styles from './discover.module.css';
import { MoviePagination } from '@/features/movies/components/movie-pagination';
import { discoverPageUrl } from '@/features/movies/data/discover-params';

export function DiscoverResultsHeading({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <h2 id={id} className={styles.resultsHeading}>
      <span className={styles.resultsLabel}>{children}</span>
      <span className={styles.pendingIndicator} aria-hidden="true">
        <LoadingText>Updating films…</LoadingText>
      </span>
    </h2>
  );
}

export function DiscoverRetry({ query }: { query: DiscoverQuery }) {
  return <CatalogRetry action="/discover" values={query} />;
}
export async function DiscoverResults({
  query,
  dictionary,
}: {
  query: DiscoverQuery;
  dictionary: { current: GenresResponse | null };
}) {
  let page;
  try {
    page = await discoverMovies(query);
  } catch (error) {
    const status = error instanceof CatalogReadError ? error.status : 503;
    return (
      <section
        className={styles.state}
        aria-labelledby="discover-state-heading"
      >
        <DiscoverResultsHeading id="discover-state-heading">
          {status === 400
            ? 'Check your filters'
            : status === 429
              ? 'Discover is temporarily busy.'
              : 'Films are temporarily unavailable.'}
        </DiscoverResultsHeading>
        <p>
          {status === 400
            ? 'Choose an available genre. The requested filter has not been removed.'
            : 'Please try again shortly. If a genre was selected, it has been retained.'}
        </p>
        <div className={styles.recoveryActions}>
          {status !== 400 && <DiscoverRetry query={query} />}
          <Button variant="link" asChild>
            <Link href="/discover">Reset filters</Link>
          </Button>
        </div>
      </section>
    );
  }
  const genres = dictionary.current?.items ?? [];
  const genre = query.genreId
    ? (genres.find((g) => g.id === Number(query.genreId))?.name ??
      `Genre ID ${query.genreId}`)
    : null;
  const years =
    query.yearFrom && query.yearTo
      ? `${query.yearFrom}–${query.yearTo}`
      : query.yearFrom
        ? `From ${query.yearFrom}`
        : query.yearTo
          ? `Through ${query.yearTo}`
          : null;
  return (
    <section aria-labelledby="discover-results-heading">
      <DiscoverResultsHeading id="discover-results-heading">
        Films to discover{' '}
        <span className={styles.count}>
          — {page.items.length} {page.items.length === 1 ? 'film' : 'films'}
        </span>
      </DiscoverResultsHeading>
      <p className={styles.summary}>
        {[genre, years, discoverSortLabels[query.sort]]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {page.items.length ? (
        <>
          <MovieResultsGrid
            movies={page.items.map(
              (movie) =>
                toMoviePreview(
                  movie,
                  genres,
                  movieImageFallbacks,
                  undefined,
                  Number(query.genreId) || undefined,
                ).movie,
            )}
          />
        </>
      ) : (
        <div className={styles.state}>
          {page.page === 1 && page.totalResults === 0 ? (
            <>
              <p>No films match these filters.</p>
              <p>Try another genre or broaden the release years.</p>
              <a href="/discover">Reset filters</a>
            </>
          ) : (
            <>
              <p>
                {page.page > page.totalPages
                  ? 'This page is no longer available for these filters.'
                  : 'No films were returned on this page.'}
              </p>
              <a href={discoverPageUrl(query)}>Return to page 1</a>
            </>
          )}
        </div>
      )}
      {page.page <= page.totalPages && (
        <MoviePagination
          currentPage={page.page}
          totalPages={page.totalPages}
          pageUrl={(target) => discoverPageUrl(query, target)}
        />
      )}
    </section>
  );
}
