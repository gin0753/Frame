'use client';
import { LoadingText } from '@/components/ui/loading-indicator';

import { Button } from '@/components/ui/button';

import { Search, RotateCcw, AlertTriangle } from 'lucide-react';
import {
  libraryCollectionQuerySchema,
  type Genre,
  type LibraryCollectionQuery,
} from '@frame/contracts';
import { useReactiveFilters } from '../movies/components/use-reactive-filters';
import { libraryHref } from './navigation';
import styles from './personal-library.module.css';

export function CollectionControls({
  query,
  genres,
  genreRetry = 'idle',
  retryGenres,
  disabled = false,
}: {
  query: LibraryCollectionQuery;
  genres: Genre[] | null;
  genreRetry?: 'idle' | 'pending' | 'failed';
  retryGenres?: () => Promise<void>;
  disabled?: boolean;
}) {
  const initial = {
    q: query.q ?? '',
    genreId: query.genreId ?? '',
    sort: query.sort,
  };
  const form = useReactiveFilters(
    initial,
    libraryHref(query),
    libraryHref({ ...query, page: '1' }),
    (fields) => {
      const parsed = libraryCollectionQuerySchema.safeParse({
        collection: query.collection,
        page: '1',
        sort: fields.sort,
        ...(fields.q.trim() ? { q: fields.q.trim() } : {}),
        ...(fields.genreId ? { genreId: fields.genreId } : {}),
      });
      return parsed.success
        ? { href: libraryHref(parsed.data) }
        : {
            href: null,
            error:
              'Use a title of at most 200 characters and a valid genre and sort.',
          };
    },
    disabled ? 1 : 0,
  );
  const fields = form.fields;
  const genreOptions =
    fields.genreId &&
    !genres?.some((genre) => String(genre.id) === fields.genreId)
      ? [
          { id: Number(fields.genreId), name: `Genre ${fields.genreId}` },
          ...(genres ?? []),
        ]
      : (genres ?? []);
  return (
    <>
      <form
        className={styles.filters}
        aria-label="Collection controls"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) form.submit();
        }}
      >
        <label className={styles.search}>
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search titles</span>
          <input
            disabled={disabled}
            type="search"
            name="q"
            value={fields.q}
            maxLength={200}
            placeholder="Search your collection"
            onChange={(event) =>
              form.change({ ...fields, q: event.target.value }, false)
            }
          />
        </label>
        <label className={styles.genre}>
          <span className="sr-only">Genre</span>
          <select
            disabled={disabled || !genres?.length}
            name="genreId"
            value={fields.genreId}
            aria-describedby={
              genres?.length ? undefined : 'library-genres-unavailable'
            }
            onChange={(event) =>
              form.change({ ...fields, genreId: event.target.value }, true)
            }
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
          <select
            disabled={disabled}
            name="sort"
            value={fields.sort}
            onChange={(event) =>
              form.change(
                { ...fields, sort: event.target.value as typeof fields.sort },
                true,
              )
            }
          >
            <option value="updated">Recently updated</option>
            <option value="title">Title A–Z</option>
            <option value="release">Release date</option>
            {query.collection === 'watched' && (
              <option value="viewed">Viewing date</option>
            )}
          </select>
        </label>
        {(fields.q ||
          fields.genreId ||
          fields.sort !== 'updated' ||
          query.page !== '1') && (
          <Button
            size="context"
            variant="link"
            disabled={disabled}
            className={styles.reset}
            type="button"
            onClick={() => form.reset({ q: '', genreId: '', sort: 'updated' })}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </Button>
        )}
      </form>
      <p role="status" className={styles.fetchStatus}>
        {form.updating && !form.error ? (
          <LoadingText>Updating collection filters…</LoadingText>
        ) : (
          ''
        )}
      </p>
      {form.error && (
        <p role="alert" className={styles.outage}>
          {form.error}
        </p>
      )}
      {!genres?.length && (
        <div
          id="library-genres-unavailable"
          className={styles.genreWarning}
          role="status"
        >
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <p>
              Genre filtering is temporarily unavailable. You can still search
              and sort your films.
            </p>
            {genreRetry === 'failed' && (
              <p>Genre options are still unavailable.</p>
            )}
          </div>
          {retryGenres && (
            <Button
              size="context"
              variant="secondary"
              type="button"
              disabled={genreRetry === 'pending'}
              aria-busy={genreRetry === 'pending'}
              onClick={() => void retryGenres()}
              loadingLabel={'Retrying…'}
            >
              {'Retry'}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
