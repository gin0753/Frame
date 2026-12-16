'use client';

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type MouseEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import { MotionConfig, motion } from 'motion/react';
import {
  Search,
  ArrowRight,
  SlidersHorizontal,
  Film,
  RotateCcw,
  X,
} from 'lucide-react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Button } from '@/components/ui/button';
import {
  MovieResultsGrid,
  MovieResultsSkeleton,
} from '@/features/movies/components/movie-results-grid';
import { MoviePagination } from '@/features/movies/components/movie-pagination';
import {
  parseSearchParams,
  searchPageUrl,
} from '@/features/movies/data/search-params';
import {
  parseDiscoverParams,
  discoverPageUrl,
  discoverSortLabels,
} from '@/features/movies/data/discover-params';
import {
  CinemaAtmosphere,
  type CinemaAtmosphereMode,
} from './cinema-atmosphere';
import { StudyLinks } from './study-links';
import { StudyRange } from './study-range';
import { goldenOrbDefaults } from './ambient-study-config';
import {
  approvedSearchSilkIntensity,
  approvedWideCatalogColumns,
} from '@/components/visual/cinematic-design-config';
import { studyMovies, studyGenres } from './study-data';
import styles from './cinema-design.module.css';

type Parameters = Record<string, string | string[] | undefined>;
type State = 'ready' | 'loading' | 'empty' | 'error' | 'busy';
const pageSize = 10;

export function CatalogDesign({
  kind,
  params,
}: {
  kind: 'search' | 'discover';
  params: Parameters;
}) {
  const search = kind === 'search';
  const path = `/dev/${kind}-design`;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [atmosphere, setAtmosphere] = useState<CinemaAtmosphereMode>('aurora');
  const [initialAtmosphere, setInitialAtmosphere] =
    useState<CinemaAtmosphereMode>('silk');
  const [silkVariant, setSilkVariant] = useState('softer');
  const [orb, setOrb] = useState(goldenOrbDefaults);
  const [discoverColumns, setDiscoverColumns] = useState<string>(
    approvedWideCatalogColumns,
  );
  const [quiet, setQuiet] = useState(false);
  const [state, setState] = useState<State>('ready');
  const [clean, setClean] = useState(false);
  const [controls, setControls] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const searchQuery = parseSearchParams(search ? params : {});
  const discover = parseDiscoverParams(search ? {} : params);
  const initial = search && searchQuery.status === 'initial';
  const selectedAtmosphere = initial ? initialAtmosphere : atmosphere;
  const invalid = search ? searchQuery.status === 'invalid' : !discover.query;
  const currentPage = Number(
    search
      ? searchQuery.status === 'valid'
        ? searchQuery.page
        : 1
      : (discover.query?.page ?? 1),
  );
  const submittedQ = search ? searchQuery.q : '';
  const fields = discover.fields;
  const fieldsKey = JSON.stringify(fields);
  useEffect(() => {
    if (input.current) input.current.value = submittedQ;
  }, [submittedQ, currentPage]);
  useEffect(() => {
    if (!search && form.current) {
      for (const [key, value] of Object.entries(
        JSON.parse(fieldsKey) as Record<string, string>,
      )) {
        const element = form.current.elements.namedItem(key);
        if (
          element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement
        )
          element.value = value;
      }
    }
  }, [fieldsKey, search, currentPage]);
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setClean((value) => !value);
      }
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, []);
  function navigate(url: string) {
    startTransition(() => router.push(url, { scroll: false }));
  }
  function submit(event: FormEvent<HTMLDivElement>) {
    const submitted = event.target;
    if (
      !(submitted instanceof HTMLFormElement) ||
      new URL(submitted.action).pathname !== path
    )
      return;
    event.preventDefault();
    const values = new URLSearchParams();
    new FormData(submitted).forEach((value, key) => {
      if (typeof value === 'string') values.append(key, value);
    });
    navigate(path + (values.size ? '?' + values : ''));
  }
  function localLink(event: MouseEvent<HTMLDivElement>) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = (event.target as HTMLElement).closest('a');
    if (
      link &&
      new URL(link.href).pathname === path &&
      new URL(link.href).origin === location.origin
    ) {
      event.preventDefault();
      navigate(link.pathname + link.search);
    }
  }
  const pageUrl = (page: number) => {
    const original = search
      ? searchPageUrl(submittedQ, page)
      : discover.query
        ? discoverPageUrl(discover.query, page)
        : '/discover';
    return original.replace(search ? '/search' : '/discover', path);
  };
  const genreName = studyGenres.find(
    (genre) => genre.id === discover.query?.genreId,
  )?.name;
  const unknownGenre =
    !search && Boolean(discover.query?.genreId && !genreName);
  const allMovies = studyMovies.filter((movie) =>
    search
      ? movie.title.toLocaleLowerCase().includes(submittedQ.toLocaleLowerCase())
      : (!genreName || movie.genres.includes(genreName)) &&
        (!discover.query?.yearFrom ||
          (movie.year !== null &&
            movie.year >= Number(discover.query.yearFrom))) &&
        (!discover.query?.yearTo ||
          (movie.year !== null && movie.year <= Number(discover.query.yearTo))),
  );
  if (!search && discover.query?.sort === 'newest')
    allMovies.sort((a, b) => (b.year ?? 2100) - (a.year ?? 2100));
  const totalPages = Math.ceil(allMovies.length / pageSize);
  const movies =
    state === 'empty'
      ? []
      : allMovies.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const loading = state === 'loading' || (pending && !initial);
  const error = state === 'error' || state === 'busy';
  const errorHeading =
    state === 'busy'
      ? `${search ? 'Search' : 'Discover'} is temporarily busy.`
      : search
        ? 'Film search is temporarily unavailable.'
        : 'Films are temporarily unavailable.';
  const help =
    fields.sort === 'newest'
      ? 'Newest includes upcoming films.'
      : fields.sort === 'rated'
        ? 'TMDB ratings · 100+ votes.'
        : '';
  const retry = () => {
    setState('ready');
    navigate(pageUrl(currentPage));
  };
  return (
    <MotionConfig reducedMotion="user">
      <div
        className={styles.page}
        data-catalog-study={kind}
        data-initial={initial}
        onSubmit={submit}
        onClick={localLink}
      >
        <CinemaAtmosphere
          mode={selectedAtmosphere}
          compact={!initial}
          quiet={quiet}
          silkIntensity={
            silkVariant === 'softer' ? approvedSearchSilkIntensity : 1
          }
          orb={orb}
        />
        <Header context={kind} />
        <main
          id="main"
          className={`container-shell ${styles.main} ${initial ? styles.initialMain : ''}`}
        >
          {search ? (
            <div
              className={`${styles.searchComposition} ${initial ? styles.initialComposition : ''}`}
            >
              <motion.div
                layout="position"
                transition={{
                  layout: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
                }}
                className={styles.searchCluster}
              >
                <h1 className={styles.searchHeading}>
                  {initial ? (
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
                  action={path}
                  method="get"
                  role="search"
                  aria-label="Film search"
                  className={styles.searchForm}
                >
                  <label className="sr-only" htmlFor="study-film-title">
                    Film title
                  </label>
                  <Search size={20} aria-hidden="true" />
                  <input
                    ref={input}
                    id="study-film-title"
                    name="q"
                    type="search"
                    defaultValue={submittedQ}
                    maxLength={200}
                    placeholder="Search films"
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? 'query-error' : undefined}
                  />
                  <button
                    type="submit"
                    aria-label="Search films"
                    disabled={pending}
                  >
                    <span>Search</span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                </form>
              </motion.div>
            </div>
          ) : (
            <>
              <h1 className={styles.discoverHeading}>
                Discover <em>your next film.</em>
              </h1>
              <form
                ref={form}
                action={path}
                method="get"
                aria-label="Discover filters"
                className={styles.filters}
              >
                <div className={styles.field}>
                  <label htmlFor="study-genre">Genre</label>
                  <select
                    id="study-genre"
                    name="genreId"
                    defaultValue={fields.genreId}
                    aria-invalid={
                      Boolean(discover.errors.genreId) ||
                      unknownGenre ||
                      undefined
                    }
                    aria-describedby={
                      discover.errors.genreId
                        ? 'genreId-error'
                        : unknownGenre
                          ? 'unknown-genre'
                          : undefined
                    }
                  >
                    <option value="">All genres</option>
                    {fields.genreId &&
                      !studyGenres.some(
                        (genre) => genre.id === fields.genreId,
                      ) && (
                        <option value={fields.genreId}>
                          Unavailable genre ({fields.genreId})
                        </option>
                      )}
                    {studyGenres.map((genre) => (
                      <option key={genre.id} value={genre.id}>
                        {genre.name}
                      </option>
                    ))}
                  </select>
                </div>
                <fieldset className={styles.yearField}>
                  <legend>Release year</legend>
                  <div className={styles.years}>
                    {(['yearFrom', 'yearTo'] as const).map((key) => (
                      <input
                        key={key}
                        name={key}
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        aria-label={
                          key === 'yearFrom' ? 'From year' : 'To year'
                        }
                        defaultValue={fields[key]}
                        placeholder={key === 'yearFrom' ? 'From' : 'To'}
                        aria-invalid={
                          Boolean(discover.errors[key]) || undefined
                        }
                        aria-describedby={
                          discover.errors[key]
                            ? `${key}-error`
                            : 'study-year-help'
                        }
                      />
                    ))}
                  </div>
                  <span id="study-year-help" className="sr-only">
                    Optional, 1800 to 2100.
                  </span>
                </fieldset>
                <div className={`${styles.field} ${styles.sortField}`}>
                  <label htmlFor="study-sort">Sort by</label>
                  <select
                    id="study-sort"
                    name="sort"
                    defaultValue={fields.sort}
                    aria-invalid={Boolean(discover.errors.sort) || undefined}
                    aria-describedby={
                      discover.errors.sort
                        ? 'sort-error'
                        : help
                          ? 'study-sort-help'
                          : undefined
                    }
                  >
                    {!Object.hasOwn(discoverSortLabels, fields.sort) && (
                      <option value={fields.sort}>Unsupported sort</option>
                    )}
                    {Object.entries(discoverSortLabels).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div className={styles.filterActions}>
                  <Button type="submit" disabled={pending}>
                    Apply
                  </Button>
                  <a href={path} className={styles.reset}>
                    <RotateCcw size={14} aria-hidden="true" />
                    Reset
                  </a>
                </div>
              </form>
              {help && (
                <p id="study-sort-help" className={styles.sortHelp}>
                  {help}
                </p>
              )}
            </>
          )}
          {!initial && (
            <section
              className={styles.results}
              aria-labelledby="study-results-heading"
              aria-busy={loading}
            >
              <div className={styles.resultHeading}>
                <h2 id="study-results-heading">
                  {search ? (
                    <>
                      Results for <span>“{submittedQ}”</span>
                    </>
                  ) : (
                    'Films to discover'
                  )}
                </h2>
                {!invalid && !unknownGenre && !error && !loading && (
                  <p>
                    {movies.length} {movies.length === 1 ? 'film' : 'films'}
                    {genreName ? ` · ${genreName}` : ''}
                  </p>
                )}
              </div>
              {invalid || unknownGenre ? (
                <div className={styles.state}>
                  <h3>
                    {search ? 'Check your search.' : 'Check your filters.'}
                  </h3>
                  {search ? (
                    <p id="query-error">
                      Use one film title of up to 200 characters and a whole
                      page number from 1 to 500. Use supported parameters once
                      each.
                    </p>
                  ) : (
                    <>
                      {Object.entries(discover.errors).map(([key, message]) => (
                        <p key={key} id={`${key}-error`}>
                          {message}
                        </p>
                      ))}
                      {unknownGenre && (
                        <p id="unknown-genre">
                          Choose an available genre. Your selected genre has
                          been retained.
                        </p>
                      )}
                    </>
                  )}
                  <a href={path}>Start again</a>
                </div>
              ) : loading ? (
                <>
                  <p className="sr-only" role="status">
                    {search ? 'Searching films…' : 'Loading films…'}
                  </p>
                  <div
                    className={styles.movieGrid}
                    data-wide-columns={discoverColumns}
                  >
                    <MovieResultsSkeleton />
                  </div>
                </>
              ) : error ? (
                <div className={styles.state}>
                  <Film size={28} strokeWidth={1} aria-hidden="true" />
                  <h3>{errorHeading}</h3>
                  <p>
                    Your {search ? 'search' : 'filters'} are still here. Please
                    try again shortly.
                  </p>
                  <Button variant="secondary" onClick={retry}>
                    Try again
                  </Button>
                </div>
              ) : movies.length ? (
                <div
                  className={styles.movieGrid}
                  data-wide-columns={discoverColumns}
                >
                  <MovieResultsGrid movies={movies} />
                </div>
              ) : (
                <div className={styles.state}>
                  <Search size={28} strokeWidth={1} aria-hidden="true" />
                  <h3>
                    {currentPage > 1
                      ? 'This page has no films.'
                      : search
                        ? 'A different title, perhaps.'
                        : 'A little more room to discover.'}
                  </h3>
                  <p>
                    {currentPage > 1
                      ? 'Return to the first page to see the available films.'
                      : search
                        ? `No films found for “${submittedQ}”. Try another title or check the spelling.`
                        : 'No films match these filters. Try another genre or broaden the release years.'}
                  </p>
                  {currentPage > 1 && <a href={pageUrl(1)}>Return to page 1</a>}
                  {!search && currentPage === 1 && (
                    <a href={path}>Reset filters</a>
                  )}
                </div>
              )}
              {!invalid &&
                !unknownGenre &&
                !loading &&
                !error &&
                state !== 'empty' && (
                  <MoviePagination
                    key={currentPage}
                    currentPage={currentPage}
                    totalPages={totalPages}
                    pageUrl={pageUrl}
                  />
                )}
            </section>
          )}
        </main>
        <Footer homeHref="/#discover" />
        <aside
          className={styles.dock}
          aria-label="Cinema design controls"
          hidden={clean}
        >
          {controls ? (
            <>
              <div className={styles.dockHeading}>
                <span>
                  <SlidersHorizontal size={14} />
                  DESIGN STUDY
                </span>
                <button
                  onClick={() => setControls(false)}
                  aria-label="Collapse design controls"
                >
                  <X size={16} />
                </button>
              </div>
              <StudyLinks />
              <label>
                Atmosphere
                <select
                  value={selectedAtmosphere}
                  onChange={(event) =>
                    (initial ? setInitialAtmosphere : setAtmosphere)(
                      event.target.value as CinemaAtmosphereMode,
                    )
                  }
                >
                  {initial && (
                    <>
                      <option value="silk">Golden Silk · approved</option>
                      <option value="orb">Golden Orb · comparison</option>
                      <option value="rings">Magic Rings · optional</option>
                      <option value="galaxy">Galaxy · optional</option>
                    </>
                  )}
                  <option value="aurora">Subtle golden Aurora</option>
                  <option value="static">Premium Static Gradient</option>
                </select>
              </label>
              {initial && selectedAtmosphere === 'silk' && (
                <label>
                  Silk intensity
                  <select
                    value={silkVariant}
                    onChange={(event) => setSilkVariant(event.target.value)}
                  >
                    <option value="current">Original comparison · 100%</option>
                    <option value="softer">Approved · 87.5%</option>
                  </select>
                </label>
              )}
              {initial && selectedAtmosphere === 'orb' && (
                <>
                  {(
                    [
                      ['size', 'Orb size', 0.6, 1.8],
                      ['glow', 'Orb glow', 0.1, 1.5],
                      ['highlight', 'Orb highlights', 0, 1.2],
                      ['speed', 'Orb motion speed', 0.1, 1],
                      ['wobble', 'Orb flow variation', 0, 1.5],
                    ] as const
                  ).map(([key, label, min, max]) => (
                    <StudyRange
                      key={key}
                      label={label}
                      value={orb[key]}
                      min={min}
                      max={max}
                      onChange={(value) =>
                        setOrb((current) => ({ ...current, [key]: value }))
                      }
                    />
                  ))}
                  <button onClick={() => setOrb(goldenOrbDefaults)}>
                    Reset Golden Orb
                  </button>
                </>
              )}
              {!initial && (
                <label>
                  <span id="wide-grid-label">Wide desktop grid</span>
                  <select
                    value={discoverColumns}
                    onChange={(event) => setDiscoverColumns(event.target.value)}
                    aria-labelledby="wide-grid-label"
                    aria-describedby="wide-grid-help"
                  >
                    <option value="5">Five columns · comparison</option>
                    <option value="6">Six columns · approved</option>
                  </select>
                  <span id="wide-grid-help">
                    Applies at 1600px and above. Smaller layouts stay unchanged.
                  </span>
                </label>
              )}
              <label>
                Result state
                <select
                  value={state}
                  onChange={(event) => setState(event.target.value as State)}
                >
                  <option value="ready">
                    Ready · local title / filter matches
                  </option>
                  <option value="loading">Loading</option>
                  <option value="empty">No results</option>
                  <option value="error">Catalog error</option>
                  <option value="busy">Rate limited</option>
                </select>
              </label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={quiet}
                  onChange={(event) => setQuiet(event.target.checked)}
                />
                Preview reduced motion / static
              </label>
              <button className={styles.clean} onClick={() => setClean(true)}>
                Clean view · Alt+D or reload to restore
              </button>
              <details>
                <summary>Study context &amp; artwork</summary>
                <p>
                  Visual study only. Existing Stage 4 URL parsers, GET forms,
                  pagination and production cards; 19 local licensed fixtures.
                  Ten-card preview pages exercise pagination. Search “e” to
                  compare multiple pages. No catalog requests.
                </p>
                <p>
                  Most Popular and Top Rated retain editorial fixture order; no
                  popularity or rating data is fabricated. Newest includes the
                  labelled in-development projects.
                </p>
                <p>
                  Imagery © Blender Foundation / Blender Studio. Existing
                  asset-specific licensing, shader provenance, provider
                  retention and production-release gates remain open.
                </p>
                <p>
                  Silk, Orb, Magic Rings and Galaxy reuse the existing local
                  React Bits ports. MIT + Commons Clause notices and the
                  outstanding shader-provenance release gate still apply. Rings
                  and Galaxy are optional comparisons, not selections.
                </p>
                <a href="/dev/library-design">
                  Full artwork sources in Library study credits
                </a>
              </details>
            </>
          ) : (
            <button onClick={() => setControls(true)}>
              <SlidersHorizontal size={15} />
              Design controls
            </button>
          )}
        </aside>
      </div>
    </MotionConfig>
  );
}
