import { LoadingText } from '@/components/ui/loading-indicator';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { GenresResponse } from '@frame/contracts';
import { Suspense } from 'react';
import { StandardShell } from '@/components/layout/standard-shell';
import { MovieResultsSkeleton } from '@/features/movies/components/movie-results-grid';
import {
  parseDiscoverParams,
  discoverPageUrl,
} from '@/features/movies/data/discover-params';
import { getCatalogGenres } from '@/lib/server/catalog';
import { DiscoverResults, DiscoverResultsHeading } from './discover-results';
import styles from './discover.module.css';
import { DiscoverFilters } from './discover-filters';
import { CatalogAtmosphere } from '@/components/visual/catalog-atmosphere';

export const metadata: Metadata = {
  title: 'Discover films — FRAME',
  description: 'Explore films by genre, release year and sort order.',
  robots: { index: false, follow: true },
};

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { errors, query } = parseDiscoverParams(await searchParams);
  // Request-local snapshot: optional labels never delay movie results. The promise is observed immediately.
  const dictionary: { current: GenresResponse | null } = { current: null };
  const genresRequest = getCatalogGenres().then(
    (value) => {
      dictionary.current = value;
      return value;
    },
    () => null,
  );
  const enhanced = (await headers()).get('sec-fetch-dest') === 'empty';
  // Keep requests concurrent. A document waits for its bounded native form and
  // results; enhanced navigation retains independently streamed genre/results UI.
  const native = enhanced
    ? null
    : await Promise.all([
        genresRequest,
        query ? DiscoverResults({ query, dictionary }) : null,
      ]);
  return (
    <StandardShell context="discover">
      <CatalogAtmosphere mode="aurora" />
      <main id="main" className={`container-shell ${styles.main}`}>
        <h1 className={styles.title}>
          Discover <em>your next film.</em>
        </h1>
        <DiscoverFilters
          request={genresRequest}
          initialGenres={native ? native[0] : undefined}
          filterHref={query ? discoverPageUrl(query) : null}
        />
        <div className={styles.results}>
          {!query ? (
            <section
              className={styles.state}
              aria-labelledby="filter-validation"
            >
              <DiscoverResultsHeading id="filter-validation">
                Check your filters
              </DiscoverResultsHeading>
              <ul>
                {Object.entries(errors).map(([key, message]) => (
                  <li key={key}>
                    {['genreId', 'yearFrom', 'yearTo', 'sort'].includes(key) ? (
                      <a
                        href={`#discover-${key === 'genreId' ? 'genre' : key}`}
                      >
                        {message}
                      </a>
                    ) : (
                      message
                    )}
                  </li>
                ))}
              </ul>
              <a href="/discover">Reset filters</a>
            </section>
          ) : native ? (
            native[1]
          ) : (
            <Suspense
              fallback={
                <section aria-busy="true" aria-label="Discover results">
                  <DiscoverResultsHeading id="discover-loading-heading">
                    Films to discover
                  </DiscoverResultsHeading>
                  <p role="status" className={styles.summary}>
                    <LoadingText>Loading films…</LoadingText>
                  </p>
                  <MovieResultsSkeleton />
                </section>
              }
            >
              <DiscoverResults query={query} dictionary={dictionary} />
            </Suspense>
          )}
        </div>
      </main>
    </StandardShell>
  );
}
