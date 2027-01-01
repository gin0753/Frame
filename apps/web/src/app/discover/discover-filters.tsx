'use client';
import { Suspense, use, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import { genresResponseSchema, type GenresResponse } from '@frame/contracts';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/provider';
import { useReactiveFilters } from '@/features/movies/components/use-reactive-filters';
import {
  parseDiscoverParams,
  discoverPageUrl,
  discoverSortLabels,
} from '@/features/movies/data/discover-params';
import styles from './discover.module.css';

function GenreSelect({
  request,
  selected,
  invalid,
  change,
  initialGenres,
}: {
  request: Promise<GenresResponse | null>;
  selected: string;
  invalid: boolean;
  change: (value: string) => void;
  initialGenres?: GenresResponse | null;
}) {
  const initialDictionary =
    initialGenres === undefined ? use(request) : initialGenres;
  const [recovered, setRecovered] = useState<GenresResponse | null>(null);
  const [retry, setRetry] = useState<'idle' | 'pending' | 'failed'>('idle');
  const dictionary = recovered ?? initialDictionary;
  async function retryGenres() {
    setRetry('pending');
    try {
      const response = await fetch('/api/v1/genres', { cache: 'no-store' });
      if (!response.ok) throw new Error('Unavailable');
      const value = genresResponseSchema.parse(await response.json());
      if (!value.items.length) throw new Error('Unavailable');
      setRecovered(value);
      setRetry('idle');
    } catch {
      setRetry('failed');
    }
  }
  const unknown =
    !!selected &&
    !!dictionary &&
    !dictionary.items.some((genre) => String(genre.id) === selected);
  return (
    <>
      <select
        id="discover-genre"
        name="genreId"
        disabled={!dictionary}
        value={selected}
        onChange={(event) => change(event.target.value)}
        aria-invalid={invalid || unknown || undefined}
        aria-describedby={
          !dictionary
            ? 'genre-availability'
            : invalid
              ? 'genreId-error'
              : unknown
                ? 'genre-unknown'
                : undefined
        }
      >
        <option value="">
          {dictionary ? 'All genres' : 'Genres unavailable'}
        </option>
        {selected && (!dictionary || unknown) && (
          <option value={selected}>{`Unavailable genre (${selected})`}</option>
        )}
        {dictionary?.items.map((genre) => (
          <option value={genre.id} key={genre.id}>
            {genre.name}
          </option>
        ))}
      </select>
      {!dictionary && selected && (
        <input type="hidden" name="genreId" value={selected} />
      )}
      {!dictionary && (
        <div
          id="genre-availability"
          className={styles.genreWarning}
          role="status"
        >
          <p>
            Genre options are temporarily unavailable. Your selection is
            retained; year and sort filters still work.
          </p>
          {retry === 'failed' && <p>Genre options are still unavailable.</p>}
          <Button
            size="context"
            variant="secondary"
            type="button"
            disabled={retry === 'pending'}
            aria-busy={retry === 'pending'}
            onClick={() => void retryGenres()}
            loadingLabel={'Retrying…'}
          >
            {'Retry'}
          </Button>
        </div>
      )}
      {unknown && !invalid && (
        <p id="genre-unknown" className={styles.error}>
          Choose an available genre.
        </p>
      )}
    </>
  );
}

export function DiscoverFilters({
  request,
  filterHref,
  initialGenres,
}: {
  request: Promise<GenresResponse | null>;
  filterHref: string | null;
  initialGenres?: GenresResponse | null;
}) {
  const params = useSearchParams();
  const raw: Record<string, string | string[]> = {};
  for (const key of params.keys()) {
    const values = params.getAll(key);
    raw[key] = values.length === 1 ? values[0] : values;
  }
  const { fields: initial } = parseDiscoverParams(raw);
  const { scope } = useAuth();
  const location = '/discover' + (params.size ? '?' + params : '');
  const form = useReactiveFilters(
    initial,
    location,
    filterHref,
    (fields) => {
      const parsed = parseDiscoverParams(fields);
      return parsed.query
        ? { href: discoverPageUrl(parsed.query) }
        : { href: null, error: Object.values(parsed.errors).join(' ') };
    },
    scope?.generation ?? 0,
  );
  const fields = form.fields;
  const { errors } = parseDiscoverParams(fields);
  const [showYearErrors, setShowYearErrors] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShowYearErrors(true), 500);
    return () => clearTimeout(timer);
  }, [fields.yearFrom, fields.yearTo]);
  const yearError = showYearErrors && (errors.yearFrom || errors.yearTo);
  const canReset = !!(
    fields.genreId ||
    fields.yearFrom ||
    fields.yearTo ||
    fields.sort !== 'popular' ||
    filterHref !== '/discover' ||
    params.has('page')
  );
  const fieldError = (key: string) =>
    errors[key] && (
      <p id={`${key}-error`} className={styles.error}>
        {errors[key]}
      </p>
    );
  const genreSelect = (
    <GenreSelect
      request={request}
      initialGenres={initialGenres}
      selected={fields.genreId}
      invalid={!!errors.genreId}
      change={(genreId) => form.change({ ...fields, genreId }, true)}
    />
  );
  return (
    <form
      action="/discover"
      method="get"
      aria-label="Discover filters"
      className={styles.form}
      data-updating={form.updating && !form.error}
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <div className={styles.field}>
        <label htmlFor="discover-genre">Genre</label>
        <div>
          {/* Keep this boundary stable across document and enhanced navigation.
              Its native fallback is usable even if the completed slot stays hidden. */}
          <Suspense
            fallback={
              initialGenres !== undefined ? (
                genreSelect
              ) : (
                <>
                  <select
                    id="discover-genre"
                    disabled
                    value={fields.genreId}
                    aria-invalid={!!errors.genreId || undefined}
                    aria-describedby={
                      errors.genreId ? 'genreId-error' : undefined
                    }
                  >
                    <option value={fields.genreId}>
                      {fields.genreId
                        ? `Genre ID ${fields.genreId} — loading`
                        : 'Loading genres…'}
                    </option>
                  </select>
                  {fields.genreId && (
                    <input
                      type="hidden"
                      name="genreId"
                      value={fields.genreId}
                    />
                  )}
                </>
              )
            }
          >
            {genreSelect}
          </Suspense>
          {fieldError('genreId')}
        </div>
      </div>
      <fieldset>
        <legend>Release year</legend>
        <div className={styles.years}>
          {(['yearFrom', 'yearTo'] as const).map((key) => (
            <div key={key}>
              <input
                id={`discover-${key}`}
                name={key}
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={fields[key]}
                onChange={(event) => {
                  setShowYearErrors(false);
                  form.change({ ...fields, [key]: event.target.value }, false);
                }}
                onBlur={() => setShowYearErrors(true)}
                placeholder={key === 'yearFrom' ? 'From' : 'To'}
                aria-label={key === 'yearFrom' ? 'From year' : 'To year'}
                aria-invalid={
                  (!!yearError &&
                    (!!errors[key] ||
                      (!!errors.yearTo &&
                        !!fields.yearFrom &&
                        !!fields.yearTo))) ||
                  undefined
                }
                aria-describedby="year-help"
              />
            </div>
          ))}
          <p
            id="year-help"
            className={`${yearError ? styles.error : styles.help} ${styles.yearHelp}`}
            aria-live="polite"
          >
            {yearError
              ? errors.yearTo &&
                fields.yearFrom.length === 4 &&
                fields.yearTo.length === 4 &&
                Number(fields.yearFrom) > Number(fields.yearTo)
                ? 'Start year must not exceed end year.'
                : 'Enter a year between 1800 and 2100.'
              : 'Optional · 1800–2100'}
          </p>
        </div>
      </fieldset>
      <div className={styles.field}>
        <label htmlFor="discover-sort">Sort</label>
        <div>
          <select
            id="discover-sort"
            name="sort"
            value={fields.sort}
            onChange={(event) =>
              form.change({ ...fields, sort: event.target.value }, true)
            }
            aria-invalid={!!errors.sort || undefined}
            aria-describedby={
              errors.sort ? 'sort-error sort-help' : 'sort-help'
            }
          >
            {!Object.hasOwn(discoverSortLabels, fields.sort) && (
              <option value={fields.sort}>Unsupported sort</option>
            )}
            {Object.entries(discoverSortLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          <p id="sort-help" className={styles.help}>
            Newest includes upcoming films; Top Rated uses TMDB ratings with
            100+ votes.
          </p>
          {fieldError('sort')}
        </div>
      </div>
      <div className={styles.actions}>
        <noscript>
          <style>{`.${styles.actions} > button { display: none; } .${styles.actions} > noscript { display: contents; }`}</style>
          <Button
            variant="primary"
            type="submit"
            className="min-h-12 rounded-md text-base"
          >
            Apply filters
          </Button>
          <Button
            variant="secondary"
            asChild
            className="min-h-12 rounded-md text-base"
          >
            <a href="/discover">
              <RotateCcw size={16} aria-hidden="true" />
              Reset filters
            </a>
          </Button>
        </noscript>
        <Button
          variant="secondary"
          type="button"
          disabled={!canReset}
          onClick={() =>
            form.reset({
              genreId: '',
              yearFrom: '',
              yearTo: '',
              sort: 'popular',
            })
          }
        >
          <RotateCcw size={16} aria-hidden="true" />
          Reset
        </Button>
      </div>
      <p role="status" aria-atomic="true" className="sr-only">
        {form.updating && !form.error ? 'Updating films…' : ''}
      </p>
    </form>
  );
}
