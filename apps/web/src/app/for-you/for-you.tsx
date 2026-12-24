'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useQuery } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Aperture,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Compass,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { Genre, RecommendationResponse } from '@frame/contracts';
import { Header } from '@/components/layout/header';
import { Button } from '@/components/ui/button';
import atmosphere from '@/components/visual/catalog-atmosphere.module.css';
import { LibraryError } from '@/features/library/client';
import { useAuth } from '@/features/auth/provider';
import {
  useRecommendations,
  useGenrePreferences,
} from '@/features/recommendations/hooks';
import {
  type DiscoverySelection,
  readDiscovery,
  discoverySelection,
  readGenres,
  recommendationReason,
} from '@/features/recommendations/presentation';
import { toMoviePreview } from '@/features/movies/data/catalog-adapter';
import { movieImageFallbacks } from '@/features/movies/data/image-fallbacks';
import { MovieArtwork } from '@/features/movies/components/movie-artwork';
import { useMotionPreference } from '@/state/motion-preference';
import s from './for-you.module.css';

function Preferences({ genres }: { genres: readonly Genre[] }) {
  const preferences = useGenrePreferences();
  const ids = preferences.data?.genreIds;
  return (
    <Dialog.Root>
      <div className={s.preferenceAnchor}>
        <div className={`${s.taste} ${s.preferences}`}>
          <div>
            <span className={s.tasteLabel}>
              YOUR GENRE PREFERENCES · OPTIONAL
            </span>
            <div className={s.tasteChips}>
              {ids?.map((id) => (
                <span key={id}>
                  {genres.find((genre) => genre.id === id)?.name ??
                    `Genre ID ${id}`}
                </span>
              ))}
            </div>
            {(!ids?.length || preferences.isPending || preferences.isError) && (
              <p className={s.preferenceSummary}>
                {preferences.isPending
                  ? 'Loading saved genres…'
                  : preferences.isError
                    ? 'Saved genres could not be loaded.'
                    : 'No genres selected.'}
              </p>
            )}
          </div>
          <Dialog.Trigger className={s.editTaste}>
            <SlidersHorizontal size={15} aria-hidden="true" /> Genre preferences
          </Dialog.Trigger>
        </div>
        <Dialog.Content className={s.preferencePanel}>
          <Dialog.Title>Your genre preferences</Dialog.Title>
          <Dialog.Description>
            Your saved interests help shape your selection. Genre preferences
            are optional.
          </Dialog.Description>
          <p>
            {ids?.length
              ? ids
                  .map(
                    (id) =>
                      genres.find((genre) => genre.id === id)?.name ??
                      `Genre ID ${id}`,
                  )
                  .join(' · ')
              : preferences.isError
                ? 'Your saved preferences are temporarily unavailable.'
                : preferences.isPending
                  ? 'Loading saved genres…'
                  : 'No genres selected.'}
          </p>
          <p>Editing preferences will be available soon.</p>
          <div className={s.preferenceActions}>
            {preferences.isError && (
              <Button
                type="button"
                className="rounded-md"
                onClick={() => void preferences.refetch()}
                disabled={preferences.isFetching}
              >
                {preferences.isFetching ? 'Retrying' : 'Try again'}
              </Button>
            )}
            <Button variant="secondary" className="rounded-md" asChild>
              <Link href="/discover">
                Explore genres in Discover{' '}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </Button>
          </div>
          <Dialog.Close
            className={s.preferenceClose}
            aria-label="Close genre preferences"
          >
            <X size={18} />
          </Dialog.Close>
        </Dialog.Content>
      </div>
    </Dialog.Root>
  );
}

export function ForYou() {
  const { state, scope } = useAuth();
  // History and pending work belong only to this mounted identity generation.
  return (
    <ForYouContent
      key={`${state.status}:${scope.userId ?? ''}:${scope.generation}`}
    />
  );
}

type SelectionStatus =
  'idle' | 'pending' | 'error' | 'exhausted' | 'partial_empty' | 'window_empty';

function ForYouContent() {
  const { state, scope, revalidate } = useAuth();
  const [discoveryPool, setDiscoveryPool] = useState<DiscoverySelection | null>(
    null,
  );
  const [excludeIds, setExcludeIds] = useState<readonly number[]>([]);
  const recent = useRef<number[][]>([]);
  const [sourcePage, setSourcePage] = useState(1);
  const window = useRef({ page: 1, successes: 0 });
  const initialized = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const attempt = useRef<{
    revision: number;
    ids: number[];
    page: number;
  } | null>(null);
  const [selection, setSelection] = useState<{
    state: SelectionStatus;
    revision: number;
  }>({ state: 'idle', revision: 0 });
  const [selectionVersion, setSelectionVersion] = useState(0);
  useEffect(() => () => pending.current?.abort(), []);
  const dictionary = useQuery({
    queryKey: ['catalog', 'genres'],
    queryFn: ({ signal }) => readGenres(signal),
    staleTime: 30_000,
    retry: false,
  });
  const recommendations = useRecommendations(24, excludeIds, sourcePage);
  const discovery = useQuery({
    queryKey: ['catalog', 'for-you-discovery', 24],
    queryFn: ({ signal }) => readDiscovery(signal),
    enabled: state.status === 'unauthenticated',
    staleTime: 120_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const pool = discoveryPool ?? discovery.data;
  const authenticated = state.status === 'authenticated' && !!scope.userId;
  const query = authenticated ? recommendations : discovery;
  // Never reveal stale private content while identity is loading, retired or unavailable.
  const identityReady = authenticated || state.status === 'unauthenticated';
  const checkingSession =
    state.status === 'loading' ||
    (state.status === 'authenticated' && !scope.userId);
  const data = identityReady
    ? authenticated
      ? recommendations.data
      : pool
        ? discoverySelection(pool, excludeIds)
        : undefined
    : undefined;
  const revision = query.dataUpdatedAt ?? 0;
  const selectionStatus =
    selection.state === 'pending' || selection.revision === revision
      ? selection.state
      : 'idle';
  useEffect(() => {
    if (!initialized.current && data?.items.length) {
      initialized.current = true;
      window.current.successes = 1;
    }
  }, [data]);
  const newSelection = async () => {
    if (
      !data?.items.length ||
      pending.current ||
      query.isFetching ||
      selectionStatus === 'exhausted'
    )
      return;
    const ids =
      attempt.current?.revision === revision
        ? attempt.current.ids
        : [
            ...new Set([
              ...recent.current.flat(),
              ...data.items.map((item) => item.movie.id),
            ]),
          ].sort((a, b) => a - b);
    const page =
      attempt.current?.revision === revision
        ? attempt.current.page
        : window.current.successes >= 3
          ? window.current.page + 1
          : window.current.page !== sourcePage
            ? window.current.page
            : data.nextSourcePage;
    if (page === null || page > 3) {
      setSelection({ state: 'exhausted', revision });
      return;
    }
    attempt.current = { revision, ids, page };
    const controller = new AbortController();
    pending.current = controller;
    setSelection({ state: 'pending', revision });
    try {
      const nextDiscovery = authenticated
        ? undefined
        : page === pool!.sourcePage && selectionStatus !== 'partial_empty'
          ? pool!
          : await readDiscovery(controller.signal, page);
      const next = authenticated
        ? await recommendations.requestSelection(ids, controller.signal, page)
        : discoverySelection(nextDiscovery!, ids);
      if (controller.signal.aborted) return;
      if (!next.items.length) {
        const canAdvance =
          next.completeness === 'complete' &&
          next.nextSourcePage !== null &&
          next.nextSourcePage > page;
        if (canAdvance) {
          window.current = { page: next.nextSourcePage!, successes: 0 };
          attempt.current = null;
        }
        setSelection({
          state:
            next.completeness === 'partial'
              ? 'partial_empty'
              : canAdvance
                ? 'window_empty'
                : 'exhausted',
          revision,
        });
        return;
      }
      window.current = {
        page,
        successes:
          window.current.page === page ? window.current.successes + 1 : 1,
      };
      if (!authenticated) setDiscoveryPool(nextDiscovery!);
      setSourcePage(page);
      recent.current = [
        ...recent.current,
        data.items.map((item) => item.movie.id),
      ].slice(-2);
      attempt.current = null;
      setExcludeIds(ids);
      setSelectionVersion((value) => value + 1);
      setSelection({ state: 'idle', revision });
    } catch {
      if (!controller.signal.aborted)
        setSelection({ state: 'error', revision });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  };
  const loading = checkingSession || (identityReady && query.isPending);
  const providerUnavailable =
    !authenticated ||
    (query.error instanceof LibraryError &&
      query.error.code === 'CATALOG_UNAVAILABLE');
  const StateIcon = loading
    ? Aperture
    : state.status === 'unavailable'
      ? ShieldAlert
      : query.isError
        ? Clapperboard
        : Compass;
  const canRetry =
    query.isError ||
    state.status === 'unavailable' ||
    data?.completeness === 'partial';
  const retry = () => {
    if (state.status === 'unavailable') void revalidate();
    else void query.refetch();
  };
  return (
    <div className={`${s.page} ${s.directionD2}`}>
      <Header context="for-you" signInHref="/login?next=%2Ffor-you" />
      <main id="main" className={`container-shell ${s.curatedMain}`}>
        <div className={s.curatedHeader}>
          <div>
            <h1>
              Through <em>your lens.</em>
            </h1>
            <p>
              {!authenticated
                ? 'A closer look at films to discover.'
                : data?.mode === 'personalized'
                  ? 'A closer look at the films picked for you.'
                  : data?.mode === 'negative_only'
                    ? 'New films to explore, with your preferences in mind.'
                    : 'Start exploring. Your taste can shape what comes next.'}
            </p>
          </div>
          {authenticated ? (
            <Preferences
              key={`preferences:${scope.userId}:${scope.generation}`}
              genres={dictionary.data?.items ?? []}
            />
          ) : state.status === 'unauthenticated' ? (
            <p className={`${s.preferenceSummary} ${s.preferences}`}>
              <Link href="/login?next=%2Ffor-you">Sign in</Link> to shape your
              selection with your library and optional genre preferences.
            </p>
          ) : null}
        </div>
        {data && query.isFetching && (
          <p className={s.stateBanner} role="status">
            Refreshing your selection…
          </p>
        )}
        {data && data.items.length > 0 && query.isError && (
          <p className={s.stateBanner} role="alert">
            Your selection could not be refreshed. Showing the last available
            films. <button onClick={retry}>Try again</button>.
          </p>
        )}
        {data?.completeness === 'partial' && data.items.length > 0 && (
          <p className={s.stateBanner} role="status">
            Some sources could not be loaded. Explore the available films or{' '}
            <button onClick={retry}>try again</button>.
          </p>
        )}
        {data?.items.length ? (
          <Lens
            key={
              authenticated
                ? `lens:${scope.userId}:${scope.generation}`
                : 'public'
            }
            data={data}
            genres={dictionary.data?.items ?? []}
            onNewSelection={() => void newSelection()}
            selectionPending={selectionStatus === 'pending'}
            selectionVersion={selectionVersion}
            selectionDisabled={
              query.isFetching ||
              selectionStatus === 'pending' ||
              selectionStatus === 'exhausted'
            }
          />
        ) : (
          <section
            className={s.previewState}
            aria-label="Recommendation status"
            aria-busy={loading}
          >
            <div
              className={`${atmosphere.gradient} ${s.stateAtmosphere}`}
              aria-hidden="true"
            />
            <div
              className={s.stateContent}
              role={
                state.status === 'unavailable' ||
                query.isError ||
                data?.completeness === 'partial'
                  ? 'alert'
                  : 'status'
              }
            >
              <span className={s.stateIcon}>
                <StateIcon size={25} strokeWidth={1.4} aria-hidden="true" />
              </span>
              <h2>
                {checkingSession
                  ? 'Checking your session.'
                  : identityReady && query.isPending
                    ? 'Finding your next film.'
                    : state.status === 'unavailable'
                      ? 'Reconnect to your selection.'
                      : query.isError
                        ? providerUnavailable
                          ? 'The films can wait a moment.'
                          : 'Your selection is unavailable.'
                        : data?.completeness === 'partial'
                          ? 'Your selection is incomplete.'
                          : 'A little more to discover.'}
              </h2>
              <p>
                {checkingSession
                  ? 'Checking your session before loading your selection.'
                  : identityReady && query.isPending
                    ? 'Looking for films to explore.'
                    : state.status === 'unavailable'
                      ? 'Your session could not be verified. Reconnect to load your selection.'
                      : query.isError
                        ? providerUnavailable
                          ? 'Movie sources are unavailable right now. Please try again shortly.'
                          : 'Your recommendations could not be loaded. Try again, or explore Discover while we reconnect.'
                        : data?.completeness === 'partial'
                          ? 'We could only check part of the catalog, and found no eligible films. Try again for a fresh selection.'
                          : 'No eligible films in this selection. Explore Discover for a wider view.'}
              </p>
              {!loading && (
                <div className={s.stateActions}>
                  {canRetry && (
                    <Button
                      type="button"
                      className="rounded-md"
                      onClick={retry}
                      disabled={query.isFetching}
                    >
                      Try again
                    </Button>
                  )}
                  <Button
                    variant={canRetry ? 'secondary' : 'default'}
                    className="rounded-md"
                    asChild
                  >
                    <Link href="/discover">
                      Explore Discover{' '}
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </section>
        )}
        {data?.items.length && selectionStatus !== 'idle' ? (
          <p
            className={s.selectionNotice}
            role={
              selectionStatus === 'error' || selectionStatus === 'partial_empty'
                ? 'alert'
                : 'status'
            }
          >
            {selectionStatus === 'pending'
              ? 'Finding a different selection. Your current films are still available.'
              : selectionStatus === 'error'
                ? 'New films could not be loaded. Your current selection is still available. Try New Selection again.'
                : selectionStatus === 'partial_empty'
                  ? authenticated
                    ? 'Some movie sources were unavailable. No new films were found in this partial selection. Your current films are still available; try New Selection again.'
                    : 'Some discovery sources were unavailable. Your current films are still available; try New Selection again.'
                  : selectionStatus === 'window_empty'
                    ? 'No new films in this window. Try New Selection to explore the next source page. Your current films are still available.'
                    : 'Bounded exploration is exhausted. Your current films are still available.'}
          </p>
        ) : null}
        <p className={s.attribution}>
          Movie data and artwork from{' '}
          <a
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noreferrer"
          >
            <Image
              src="/images/brands/tmdb.svg"
              alt="TMDB - The Movie Database"
              width={120}
              height={10}
              unoptimized
              className={s.attributionLogo}
            />
          </a>
          . This product uses the TMDB API but is not endorsed or certified by
          TMDB.
        </p>
      </main>
    </div>
  );
}

function Lens({
  data,
  genres,
  onNewSelection,
  selectionPending,
  selectionDisabled,
  selectionVersion,
}: {
  data: RecommendationResponse;
  genres: readonly Genre[];
  onNewSelection: () => void;
  selectionPending: boolean;
  selectionDisabled: boolean;
  selectionVersion: number;
}) {
  const [selectedId, setSelectedId] = useState(data.items[0]?.movie.id);
  const [batchIndex, setBatchIndex] = useState(0);
  const [version, setVersion] = useState(selectionVersion);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [selectionVersion]);
  const replaced = version !== selectionVersion;
  const selectedIndex = replaced
    ? -1
    : data.items.findIndex((item) => item.movie.id === selectedId);
  const lastBatch = Math.floor((data.items.length - 1) / 12);
  const batch = replaced
    ? 0
    : selectedIndex >= 0
      ? Math.floor(selectedIndex / 12)
      : Math.min(batchIndex, lastBatch);
  const start = batch * 12;
  const selected = data.items[selectedIndex >= 0 ? selectedIndex : start];
  // Reconcile same-account refreshes without retaining a removed film or batch.
  if (replaced || selectedId !== selected.movie.id || batchIndex !== batch) {
    setVersion(selectionVersion);
    setSelectedId(selected.movie.id);
    setBatchIndex(batch);
  }
  const changeBatch = (next: number) => {
    setBatchIndex(next);
    setSelectedId(data.items[next * 12].movie.id);
    if (listRef.current) listRef.current.scrollTop = 0;
  };
  const reducedMotion = useReducedMotion();
  const { disabled } = useMotionPreference();
  const duration = reducedMotion || disabled ? 0 : 0.32;
  const items = data.items.map((item) => ({
    ...item,
    preview: toMoviePreview(item.movie, genres, movieImageFallbacks).movie,
    reasonText: recommendationReason(item.reason, genres),
  }));
  const film = items.find((item) => item.movie.id === selected.movie.id)!;
  return (
    <section
      className={`${s.lens} ${disabled ? s.motionOff : ''}`}
      aria-label="Browse recommendations"
    >
      <div className={s.lensStage}>
        <AnimatePresence initial={false}>
          <motion.div
            key={film.movie.id}
            className={s.lensBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration }}
            aria-hidden="true"
          >
            <MovieArtwork
              artwork={film.preview.backdrop}
              loading="eager"
              sizes="(max-width: 1023px) 100vw, 65vw"
            />
          </motion.div>
        </AnimatePresence>
        <div className={s.lensGradient} />
        <div aria-live="polite" className={s.lensContent}>
          <div className={s.filmCopy} key={film.movie.id}>
            <h2>{film.movie.title}</h2>
            <p className={s.lensMeta}>
              {[
                film.movie.releaseDate
                  ? film.movie.releaseDate.slice(0, 4)
                  : 'Release date unavailable',
                ...film.preview.genres,
              ].join(' · ')}
            </p>
            {film.movie.overview && (
              <p className={s.lensSynopsis}>{film.movie.overview}</p>
            )}
            <p className={s.lensReason}>
              <Sparkles size={15} aria-hidden="true" />
              {film.reasonText}
            </p>
            <div className={s.featureActions}>
              <Link
                className={s.primary}
                prefetch={false}
                href={`/movies/${film.movie.id}`}
              >
                Explore film <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
      <div className={s.lensPanel}>
        <div className={s.lensPanelHead}>
          <h2>Your selection</h2>
          <span role="status">
            {start + 1}–{Math.min(start + 12, items.length)} of {items.length}
          </span>
        </div>
        <div
          className={s.lensList}
          ref={listRef}
          role="region"
          aria-label="Recommendation films"
          tabIndex={0}
        >
          {items.slice(start, start + 12).map((item) => (
            <button
              key={item.movie.id}
              type="button"
              aria-pressed={film.movie.id === item.movie.id}
              onClick={() => setSelectedId(item.movie.id)}
              className={s.lensOption}
            >
              <span className={s.lensThumb}>
                <MovieArtwork artwork={item.preview.poster} sizes="47px" />
              </span>
              <span className={s.lensOptionText}>
                <strong>{item.movie.title}</strong>
                <small>
                  {[item.movie.releaseDate?.slice(0, 4), item.preview.genres[0]]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <span>{item.reasonText}</span>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
        <footer className={s.batchActions}>
          <nav aria-label="Recommendation batches">
            <Button
              variant="ghost"
              size="icon"
              type="button"
              className="size-11 min-w-11 rounded-md"
              aria-label="Previous"
              title="Previous batch"
              disabled={batch === 0}
              onClick={() => changeBatch(batch - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              className="size-11 min-w-11 rounded-md"
              aria-label="Next"
              title="Next batch"
              disabled={batch === lastBatch}
              onClick={() => changeBatch(batch + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </nav>
          <Button
            variant="secondary"
            type="button"
            className="rounded-md px-3 text-xs"
            onClick={onNewSelection}
            disabled={selectionDisabled}
            aria-busy={selectionPending}
          >
            {selectionPending ? 'Finding films…' : 'New Selection'}
          </Button>
        </footer>
      </div>
    </section>
  );
}
