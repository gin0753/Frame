'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowRight,
  Bookmark,
  Check,
  Compass,
  Heart,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Header } from '@/components/layout/header';
import { Sidebar } from '@/components/layout/sidebar';
import { MovieArtwork } from '@/features/movies/components/movie-artwork';
import { MovieCard } from '@/features/movies/components/movie-card';
import { movieFixtures } from '@/features/movies/data/fixtures';
import type { MoviePreview } from '@/features/movies/model';
import { useMotionPreference } from '@/state/motion-preference';
import s from './for-you-design.module.css';
import { GenrePreferenceStudy } from './genre-preference-study';

const reasons = [
  'Matches your interest in science fiction',
  'Based on your interest in fantasy adventures',
  'Related to Sintel, a film you favorited',
  'Related to Charge, a film you rated highly',
  'Trending this week',
  'Popular with TMDB audiences',
] as const;
const films = movieFixtures.map((movie, index) => ({
  ...movie,
  reason: reasons[index],
  rank: index + 1,
}));
type Film = MoviePreview & { reason: string; rank: number };
const extendedFilms: Film[] = [
  ...films,
  ...movieFixtures.map((movie, index) => ({
    ...movie,
    id: `study-${movie.id}`,
    title:
      index === 0
        ? 'The Long Journey Beyond the Last Light of the Distant Stars'
        : `${movie.title}: A visual study`,
    poster: index === 2 ? { ...movie.poster, src: '' } : movie.poster,
    reason:
      index === 0
        ? 'Because you enjoy science fiction stories about distant worlds, unexpected journeys and the people who find their way home'
        : index === 1
          ? 'Well received by TMDB audiences'
          : index === 2
            ? 'A film to explore'
            : 'Based on your interest in fantasy',
    rank: index + 7,
  })),
];
type Direction = 'A' | 'B' | 'B2' | 'C' | 'D' | 'D2' | 'E';

function Artwork({ film, poster = false }: { film: Film; poster?: boolean }) {
  const artwork = poster ? film.poster : film.backdrop;
  return (
    <MovieArtwork
      artwork={artwork}
      objectPosition={'position' in artwork ? artwork.position : undefined}
      sizes={
        poster
          ? '(max-width: 700px) 45vw, 240px'
          : '(max-width: 700px) 100vw, 70vw'
      }
    />
  );
}

function SaveButton({
  film,
  saved,
  toggle,
}: {
  film: Film;
  saved: boolean;
  toggle: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={s.save}
      aria-pressed={saved}
      aria-label={`${saved ? 'Remove' : 'Add'} ${film.title} ${saved ? 'from' : 'to'} mock watchlist`}
      onClick={() => toggle(film.id)}
    >
      {saved ? <Check size={16} /> : <Bookmark size={16} />}
      <span>{saved ? 'Saved' : 'Watchlist'}</span>
    </button>
  );
}

function FilmCard({
  film,
  saved,
  toggle,
  compact = false,
  landscape = false,
}: {
  film: Film;
  saved: boolean;
  toggle: (id: string) => void;
  compact?: boolean;
  landscape?: boolean;
}) {
  return (
    <article className={`${s.card} ${compact ? s.compact : ''}`}>
      <a
        href={film.exploreUrl}
        target="_blank"
        rel="noreferrer"
        className={s.cardImage}
        aria-label={`Explore ${film.title} on Blender Studio`}
      >
        <Artwork film={film} poster={!landscape} />
        <span className={s.cardArrow}>
          <ArrowDownRight size={17} />
        </span>
      </a>
      <div className={s.cardBody}>
        <div className={s.cardTitle}>
          <h3>{film.title}</h3>
          <span>{film.year}</span>
        </div>
        <p className={s.genre}>{film.genres.join(' · ')}</p>
        <p className={s.reason}>
          <Sparkles size={13} aria-hidden="true" />
          {film.reason}
        </p>
        <SaveButton film={film} saved={saved} toggle={toggle} />
      </div>
    </article>
  );
}

function Feature({
  film,
  saved,
  toggle,
  variant,
}: {
  film: Film;
  saved: boolean;
  toggle: (id: string) => void;
  variant: Direction;
}) {
  return (
    <article className={`${s.feature} ${s[`feature${variant}`]}`}>
      <div className={s.featureImage}>
        <Artwork film={film} />
      </div>
      <div className={s.featureShade} />
      <div className={s.featureContent}>
        <p className={s.eyebrow}>
          <span className={s.goldDot} /> YOUR FEATURED FILM{' '}
          {variant !== 'B2' && <span className={s.featureNumber}>01 / 06</span>}
        </p>
        <h2>{film.title}</h2>
        <p className={s.featureMeta}>
          {film.year} <span /> {film.genres.join('  ·  ')}
        </p>
        <p className={s.synopsis}>{film.synopsis}</p>
        <p className={s.featureReason}>
          <Sparkles size={15} />
          {film.reason}
        </p>
        <div className={s.featureActions}>
          <a
            className={s.primary}
            href={film.exploreUrl}
            target="_blank"
            rel="noreferrer"
          >
            Explore film <ArrowRight size={16} />
          </a>
          <SaveButton film={film} saved={saved} toggle={toggle} />
        </div>
      </div>
    </article>
  );
}

function NewDirections({
  direction,
  items: fixtureItems,
  saved,
  toggle,
  preferenceNote,
  setPreferenceNote,
}: {
  direction: 'D' | 'D2' | 'E';
  items: Film[];
  saved: string[];
  toggle: (id: string) => void;
  preferenceNote: boolean;
  setPreferenceNote: (value: boolean) => void;
}) {
  const [mockGenres, setMockGenres] = useState(['Science fiction', 'Fantasy']);
  const [previewState, setPreviewState] = useState('ready');
  const items = fixtureItems.map((film, index) =>
    direction === 'D2' && index === 0
      ? {
          ...film,
          reason: mockGenres.includes('Science fiction')
            ? 'Matches your selected interest in science fiction'
            : 'A film to explore',
        }
      : film,
  );
  const [selectedId, setSelectedId] = useState(items[0].id);
  const selected = items.find((film) => film.id === selectedId) ?? items[0];
  const reducedMotion = useReducedMotion();
  const { disabled: motionDisabled } = useMotionPreference();
  const transitionDuration = reducedMotion || motionDisabled ? 0 : 0.32;
  const lensDirection = direction === 'D' || direction === 'D2';
  return (
    <main
      id="main"
      className={`${s.curatedMain} ${motionDisabled ? s.motionOff : ''}`}
    >
      <div className={s.curatedHeader}>
        <div>
          {direction !== 'D2' && (
            <p className={s.eyebrow}>
              <Sparkles size={13} /> YOUR PERSONAL CINEFILE
            </p>
          )}
          <h1>
            {lensDirection ? (
              <>
                Through <em>your lens.</em>
              </>
            ) : (
              <>
                A little more <em>you.</em>
              </>
            )}
          </h1>
          <p>
            {lensDirection
              ? 'A closer look at the films picked for you.'
              : 'A collection of stories, shaped by your taste.'}
          </p>
        </div>
        {direction !== 'D2' && (
          <div className={s.taste}>
            <div>
              <span className={s.tasteLabel}>YOUR GENRE PREFERENCES</span>
              <div className={s.tasteChips}>
                <span>Science fiction</span>
                <span>Fantasy</span>
              </div>
            </div>
            <button
              type="button"
              className={s.editTaste}
              onClick={() => setPreferenceNote(!preferenceNote)}
              aria-expanded={preferenceNote}
              aria-controls="curated-taste-note"
            >
              <SlidersHorizontal size={15} /> Edit
              <span className="sr-only"> genre preferences</span>
            </button>
            {preferenceNote && (
              <p id="curated-taste-note" className={s.tasteNote}>
                Genre editing will be explored in the next design stage.
              </p>
            )}
          </div>
        )}
      </div>
      {direction === 'D2' && (
        <>
          <GenrePreferenceStudy onConfirmedChange={setMockGenres} />
          <label className={s.previewControls}>
            Review state
            <select
              value={previewState}
              onChange={(event) => setPreviewState(event.target.value)}
            >
              <option value="ready">Recommendations</option>
              <option value="loading">Loading</option>
              <option value="partial">Partial results</option>
              <option value="empty">No eligible films</option>
              <option value="partial_empty">Partial search, no results</option>
              <option value="unavailable">Provider unavailable</option>
            </select>
          </label>
          {previewState === 'partial' && (
            <p className={s.stateBanner} role="status">
              Some sources could not be loaded. You can explore the available
              films or{' '}
              <button type="button" onClick={() => setPreviewState('ready')}>
                try again
              </button>
              .
            </p>
          )}
        </>
      )}
      {direction === 'D2' && !['ready', 'partial'].includes(previewState) ? (
        <section
          className={s.previewState}
          aria-label="Recommendation status"
          aria-busy={previewState === 'loading'}
        >
          {previewState === 'loading' ? (
            <>
              <div className={s.previewSkeleton} aria-hidden="true" />
              <div role="status">
                <p className={s.eyebrow}>FOR YOU</p>
                <h2>Finding your next film.</h2>
                <p>Your selection is loading.</p>
              </div>
            </>
          ) : (
            <div
              role={
                previewState === 'unavailable' ||
                previewState === 'partial_empty'
                  ? 'alert'
                  : 'status'
              }
            >
              <p className={s.eyebrow}>FOR YOU</p>
              <h2>
                {previewState === 'empty'
                  ? 'A little more to discover.'
                  : previewState === 'partial_empty'
                    ? 'Your selection is incomplete.'
                    : 'The films can wait a moment.'}
              </h2>
              <p>
                {previewState === 'empty'
                  ? 'No eligible films were found in this selection. Explore Discover or adjust your optional genre preferences.'
                  : previewState === 'partial_empty'
                    ? 'Some sources could not be loaded, and no eligible films were found in the available results. Try again to refresh your selection.'
                    : 'Movie sources are unavailable right now. Please try again shortly.'}
              </p>
              <div className={s.featureActions}>
                {previewState !== 'empty' && (
                  <button
                    type="button"
                    className={s.primary}
                    onClick={() => setPreviewState('ready')}
                  >
                    Try again
                  </button>
                )}
                <Link className={s.save} href="/discover">
                  Explore Discover <ArrowRight size={15} />
                </Link>
              </div>
            </div>
          )}
        </section>
      ) : lensDirection ? (
        <section className={s.lens} aria-label="Browse recommendations">
          <div
            className={`${s.lensStage} ${selected.title.length > 40 || selected.reason.length > 100 ? s.longFilm : ''}`}
          >
            <AnimatePresence initial={false}>
              <motion.div
                key={selected.id}
                className={s.lensBackdrop}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: transitionDuration }}
                aria-hidden="true"
              >
                <Artwork film={selected} />
              </motion.div>
            </AnimatePresence>
            <div className={s.lensGradient} />
            <div aria-live="polite">
              <div key={selected.id} className={s.lensContent}>
                {direction !== 'D2' && (
                  <p className={s.eyebrow}>SELECTED FOR YOU</p>
                )}
                <h2>{selected.title}</h2>
                <p className={s.lensMeta}>
                  {selected.year} &nbsp;·&nbsp; {selected.genres.join(' · ')}
                </p>
                <p className={s.lensSynopsis}>{selected.synopsis}</p>
                <p className={s.lensReason}>
                  <Sparkles size={15} />
                  {selected.reason}
                </p>
                <div className={s.featureActions}>
                  <a
                    href={selected.exploreUrl}
                    className={s.primary}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Explore film <ArrowRight size={16} />
                  </a>
                  <SaveButton
                    film={selected}
                    saved={saved.includes(selected.id)}
                    toggle={toggle}
                  />
                </div>
              </div>
            </div>
          </div>
          <div className={s.lensPanel}>
            <div className={s.lensPanelHead}>
              <div>
                {direction !== 'D2' && (
                  <p className={s.eyebrow}>YOUR SELECTION</p>
                )}
                <h2>
                  {direction === 'D2'
                    ? 'Your selection'
                    : 'Take a closer look.'}
                </h2>
              </div>
              <span>
                {items.length} {items.length === 1 ? 'film' : 'films'}
              </span>
            </div>
            <p className={s.lensHint}>
              {direction === 'D2'
                ? 'Select to preview · Explore film opens its details'
                : 'Choose a film to explore'}
            </p>
            <div className={s.lensList}>
              {items.map((film) => (
                <button
                  key={film.id}
                  type="button"
                  aria-pressed={selected.id === film.id}
                  onClick={() => setSelectedId(film.id)}
                  className={s.lensOption}
                >
                  <span className={s.lensThumb}>
                    <Artwork film={film} poster />
                  </span>
                  <span className={s.lensOptionText}>
                    <strong>{film.title}</strong>
                    <small>
                      {film.year} · {film.genres[0]}
                    </small>
                    <span>{film.reason}</span>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section aria-labelledby="mosaic-title" className={s.mosaicSection}>
          <div className={s.mosaicHeading}>
            <div>
              <p className={s.eyebrow}>A PERSONAL EDITION</p>
              <h2 id="mosaic-title">Stories to stay with.</h2>
            </div>
            <p>{items.length} films, selected for you</p>
          </div>
          <div className={s.mosaic}>
            {items.map((film, index) => (
              <article
                key={film.id}
                className={`${s.mosaicTile} ${index === 0 ? s.mosaicLead : index === 1 ? s.mosaicSecond : ''}`}
              >
                <a
                  href={film.exploreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={s.mosaicArt}
                  aria-label={`Explore ${film.title} on Blender Studio`}
                >
                  <Artwork film={film} poster={index > 1} />
                  <span className={s.mosaicShade} />
                  <span className={s.mosaicCopy}>
                    <span className={s.mosaicReason}>
                      <Sparkles size={13} />
                      {film.reason}
                    </span>
                    <strong>{film.title}</strong>
                    <small>
                      {film.year} · {film.genres.join(' · ')}
                    </small>
                  </span>
                </a>
                <div className={s.mosaicAction}>
                  <SaveButton
                    film={film}
                    saved={saved.includes(film.id)}
                    toggle={toggle}
                  />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
      <footer className={s.footer}>
        FRAME <span>·</span> A LITTLE MORE TO DISCOVER{' '}
        <Link href="/">
          BACK TO FRAME <ArrowRight size={14} />
        </Link>
      </footer>
    </main>
  );
}

export function ForYouDesign() {
  const [direction, setDirection] = useState<Direction>('D2');
  const [dataset, setDataset] = useState<1 | 6 | 12>(12);
  const [preferenceNote, setPreferenceNote] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const toggle = (id: string) =>
    setSaved((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  const visibleFilms =
    ['B2', 'D', 'D2', 'E'].includes(direction) && dataset === 12
      ? extendedFilms
      : direction === 'D2' && dataset === 1
        ? films.slice(0, 1)
        : films;
  const featured = visibleFilms[0];
  return (
    <div className={`${s.page} ${s[`direction${direction}`]}`}>
      <Header context="account" />
      <div className={s.reviewBar}>
        <span>
          DESIGN PLAYGROUND <i /> FOR YOU
        </span>
        <div className={s.switcher} role="group" aria-label="Visual direction">
          {(['A', 'B', 'B2', 'C', 'D', 'D2', 'E'] as const).map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={direction === option}
              onClick={() => setDirection(option)}
            >
              {option}
              <span>
                {option === 'A'
                  ? 'Spotlight'
                  : option === 'B'
                    ? 'Editorial'
                    : option === 'B2'
                      ? 'Refined'
                      : option === 'C'
                        ? 'Collections'
                        : option === 'D'
                          ? 'Lens'
                          : option === 'D2'
                            ? 'Refined Lens'
                            : 'Mosaic'}
              </span>
            </button>
          ))}
        </div>
        {['B2', 'D', 'D2', 'E'].includes(direction) ? (
          <div className={s.dataset} role="group" aria-label="Fixture size">
            {(direction === 'D2'
              ? ([1, 6, 12] as const)
              : ([6, 12] as const)
            ).map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={dataset === count}
                onClick={() => setDataset(count)}
              >
                {count} {count === 1 ? 'film' : 'films'}
              </button>
            ))}
          </div>
        ) : (
          <span className={s.mockLabel}>MOCK DATA · LOCAL ONLY</span>
        )}
      </div>
      {['B2', 'D', 'D2', 'E'].includes(direction) && (
        <Sidebar className={s.sidebar} />
      )}
      {direction === 'D' || direction === 'D2' || direction === 'E' ? (
        <NewDirections
          key={direction}
          direction={direction}
          items={visibleFilms}
          saved={saved}
          toggle={toggle}
          preferenceNote={preferenceNote}
          setPreferenceNote={setPreferenceNote}
        />
      ) : (
        <main id="main" className={s.main}>
          <div className={s.masthead}>
            <div>
              <p className={s.eyebrow}>
                <Compass size={14} /> A MORE PERSONAL PERSPECTIVE
              </p>
              <h1>
                {direction === 'A' ? (
                  <>
                    A little closer <em>to your taste.</em>
                  </>
                ) : direction === 'B' || direction === 'B2' ? (
                  <>
                    A world of film, <em>picked for you.</em>
                  </>
                ) : (
                  <>
                    Follow what <em>moves you.</em>
                  </>
                )}
              </h1>
              {direction !== 'B2' && (
                <p className={s.intro}>
                  {direction === 'C'
                    ? 'A collection of stories shaped around the films and genres you love.'
                    : 'A thoughtful selection inspired by the stories you love and the ones waiting to be discovered.'}
                </p>
              )}
            </div>
            {direction === 'B2' ? (
              <div className={s.taste}>
                <div>
                  <span className={s.tasteLabel}>YOUR GENRE PREFERENCES</span>
                  <div className={s.tasteChips}>
                    <span>Science fiction</span>
                    <span>Fantasy</span>
                  </div>
                </div>
                <button
                  type="button"
                  className={s.editTaste}
                  onClick={() => setPreferenceNote(!preferenceNote)}
                  aria-expanded={preferenceNote}
                  aria-controls="taste-note"
                >
                  <SlidersHorizontal size={15} /> Edit
                  <span className="sr-only"> genre preferences</span>
                </button>
                {preferenceNote && (
                  <p id="taste-note" className={s.tasteNote}>
                    Genre editing will be explored in the next design stage.
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                className={s.preferences}
                onClick={() =>
                  window.alert(
                    'Genre preference design will be explored in the next stage.',
                  )
                }
              >
                <SlidersHorizontal size={16} /> Genre preferences{' '}
                <span>Optional</span>
              </button>
            )}
          </div>
          {direction === 'C' ? (
            <>
              <div className={s.collectionIntro}>
                <div>
                  <p className={s.eyebrow}>YOUR FIRST COLLECTION</p>
                  <h2>Beyond the familiar</h2>
                  <p>For the worlds you love to get lost in.</p>
                </div>
                <span>01 — 03</span>
              </div>
              <div className={s.collectionFeature}>
                <Feature
                  film={featured}
                  saved={saved.includes(featured.id)}
                  toggle={toggle}
                  variant={direction}
                />
                <div className={s.collectionSide}>
                  <span>THE THREAD</span>
                  <h3>Some stories open up new worlds.</h3>
                  <p>
                    From imagined futures to untamed landscapes, these films
                    share a sense of discovery.
                  </p>
                  <div className={s.collectionTags}>
                    <span>SCIENCE FICTION</span>
                    <span>ADVENTURE</span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <Feature
              film={featured}
              saved={saved.includes(featured.id)}
              toggle={toggle}
              variant={direction}
            />
          )}
          <section className={s.selection} aria-labelledby="selection-title">
            <div className={s.sectionHeading}>
              <div>
                <p className={s.eyebrow}>
                  {direction === 'C'
                    ? 'CONTINUE EXPLORING'
                    : 'CURATED FOR YOUR TASTE'}
                </p>
                <h2 id="selection-title">
                  {direction === 'A'
                    ? 'The next frame'
                    : direction === 'B' || direction === 'B2'
                      ? 'Your personal selection'
                      : 'More stories for you'}
                </h2>
                {direction !== 'B2' && (
                  <p>One selection, a few different ways to see it.</p>
                )}
              </div>
              <span className={s.count}>
                {visibleFilms.length} FILMS{' '}
                {direction !== 'B2' && <ArrowRight size={15} />}
              </span>
            </div>
            {direction === 'C' ? (
              <div className={s.collectionGroups}>
                <div className={s.collectionGrid}>
                  <div className={s.collectionLabel}>
                    <Heart size={18} />
                    <span>01 / YOUR TASTE</span>
                    <h3>
                      Stories worth
                      <br />
                      <em>getting lost in.</em>
                    </h3>
                    <p>
                      Selected from your personal collection of recommendations.
                    </p>
                  </div>
                  {films.slice(1, 3).map((film) => (
                    <FilmCard
                      key={film.id}
                      film={film}
                      saved={saved.includes(film.id)}
                      toggle={toggle}
                      compact
                    />
                  ))}
                </div>
                <div className={s.collectionGrid}>
                  <div className={s.collectionLabel}>
                    <Sparkles size={18} />
                    <span>02 / KEEP EXPLORING</span>
                    <h3>
                      Something <em>unexpected.</em>
                    </h3>
                    <p>Other discoveries from the same ranked selection.</p>
                  </div>
                  {films.slice(3).map((film) => (
                    <FilmCard
                      key={film.id}
                      film={film}
                      saved={saved.includes(film.id)}
                      toggle={toggle}
                      compact
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className={s.grid}>
                {visibleFilms.slice(1).map((film) =>
                  direction === 'B2' ? (
                    <div key={film.id} className={s.sharedCard}>
                      <MovieCard movie={film} variant="poster" labelMetadata />
                      <p className={s.reason}>
                        <Sparkles size={13} aria-hidden="true" />
                        {film.reason}
                      </p>
                      <SaveButton
                        film={film}
                        saved={saved.includes(film.id)}
                        toggle={toggle}
                      />
                    </div>
                  ) : (
                    <FilmCard
                      key={film.id}
                      film={film}
                      saved={saved.includes(film.id)}
                      toggle={toggle}
                      landscape={direction === 'A'}
                    />
                  ),
                )}
              </div>
            )}
          </section>
          <footer className={s.footer}>
            FRAME <span>·</span> A LITTLE MORE TO DISCOVER{' '}
            <Link href="/">
              BACK TO FRAME <ArrowRight size={14} />
            </Link>
          </footer>
        </main>
      )}
    </div>
  );
}
