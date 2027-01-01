import { LoadingText } from '@/components/ui/loading-indicator';
import { MovieResultsSkeleton } from '@/features/movies/components/movie-results-grid';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { StandardShell } from '@/components/layout/standard-shell';
import { Button } from '@/components/ui/button';
import { CatalogAtmosphere } from '@/components/visual/catalog-atmosphere';
import { Search, ArrowRight } from 'lucide-react';

import { parseSearchParams } from '@/features/movies/data/search-params';

import styles from './search.module.css';
import { SearchResults } from './search-results';
import { SearchField } from './search-field';

export const metadata: Metadata = {
  title: 'Search films — FRAME',
  description: 'Find a film by its title on FRAME.',
  robots: { index: false, follow: true },
};

function LoadingResults() {
  return (
    <section aria-busy="true" aria-label="Search results">
      <p role="status">
        <LoadingText>Searching films…</LoadingText>
      </p>
      <MovieResultsSkeleton />
    </section>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = parseSearchParams(await searchParams);
  const invalid = query.status === 'invalid';
  // Native documents must contain the completed results: streamed Suspense
  // swaps require JavaScript. Enhanced fetch navigations keep the existing shell.
  const enhanced = (await headers()).get('sec-fetch-dest') === 'empty';
  const results =
    !enhanced && query.status === 'valid'
      ? await SearchResults({ q: query.q, requestedPage: query.page })
      : null;
  return (
    <StandardShell context="search">
      <CatalogAtmosphere
        mode={query.status === 'initial' ? 'silk' : 'aurora'}
      />
      <main
        id="main"
        className={`container-shell ${styles.main} ${query.status === 'initial' ? styles.initialMain : ''}`}
      >
        <div
          className={
            query.status === 'initial' ? styles.initialComposition : undefined
          }
        >
          <div className={styles.searchCluster}>
            <h1 className={styles.title}>
              {query.status === 'initial' ? (
                <>
                  Find your <em>next film.</em>
                </>
              ) : (
                <>
                  Search <em>films.</em>
                </>
              )}
            </h1>
            <form
              key={`${query.q}:${query.page ?? ''}`}
              action="/search"
              method="get"
              role="search"
              aria-label="Film search"
              className={styles.form}
            >
              <label htmlFor="film-title" className="sr-only">
                Film title
              </label>
              <div className={styles.controls}>
                <Search size={20} aria-hidden="true" />
                <SearchField value={query.q} invalid={invalid} />
                <Button
                  variant="primary"
                  type="submit"
                  aria-busy={false}
                  aria-label="Search"
                  className={styles.submit}
                >
                  <span>Search</span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Button>
              </div>
            </form>
          </div>
        </div>
        <div className={styles.results}>
          {query.status === 'initial' ? null : invalid ? (
            <div className={styles.state}>
              <h2>Check your search</h2>
              <p id="search-validation">
                Use one film title of up to 200 characters. Use supported
                parameters once each and a whole page number from 1 to 500
                without padding.
              </p>
              <a href="/search">Start a new search</a>
            </div>
          ) : !enhanced ? (
            results
          ) : (
            <Suspense
              key={JSON.stringify([query.q, query.page])}
              fallback={<LoadingResults />}
            >
              <SearchResults q={query.q} requestedPage={query.page} />
            </Suspense>
          )}
        </div>
      </main>
    </StandardShell>
  );
}
