/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bookmark,
  Eye,
  Heart,
  Check,
  Search,
  SlidersHorizontal,
  X,
  ArrowUpRight,
  Play,
  CalendarDays,
  Film,
  RotateCcw,
  MoreHorizontal,
} from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import styles from './library-design.module.css';
import {
  LibraryBackdrop,
  defaultMotionTuning,
  type MotionTuning,
} from './library-backdrop';
import { SingleBackdrop } from './single-backdrop';
import { CollectionAtmosphere } from './collection-atmosphere';
import { SideRayControls } from './side-ray-controls';
import { approvedPersonalLibrarySideRay } from '@/components/visual/personal-library-side-ray-config';
import { ViewingDateDialog, formatViewingDate } from './viewing-date-dialog';
import detailStyles from '../../movies/[id]/detail.module.css';
import { Avatar } from '@/components/identity/avatar';
import {
  expandedMovieFixtures,
  expandedArtworkCredits,
} from './expanded-movie-fixtures';
import { selectCollectionArtwork } from './library-artwork';
import { useArtworkComposition } from './use-artwork-composition';
import { DetailsBackdrop } from './details-backdrop';
import { StudyLinks } from '../cinema-design/study-links';
import { useStudyMotionDisabled } from '../cinema-design/use-study-motion-preference';
import {
  DetailsDistortionControls,
  type DetailsVariant,
} from './details-distortion-controls';
import { detailsDistortionPresets } from './details-distortion-config';

type Collection = 'watchlist' | 'favorites' | 'watched';
type Movie = {
  id: number;
  movieId: string;
  title: string;
  year: number | null;
  genre: string;
  poster: string;
  backdrop: string;
  watchlist: boolean;
  favorites: boolean;
  watched: boolean;
  date: string | null;
};
const base: Movie[] = [
  {
    id: 1,
    title: 'Sintel',
    movieId: 'blender:sintel',
    year: 2010,
    genre: 'Fantasy',
    poster: 'sintel',
    backdrop: 'sintel',
    watchlist: true,
    favorites: true,
    watched: true,
    date: '2024-10-14',
  },
  {
    id: 2,
    title: 'Spring',
    movieId: 'blender:spring',
    year: 2019,
    genre: 'Fantasy',
    poster: 'spring',
    backdrop: 'spring',
    watchlist: true,
    favorites: true,
    watched: false,
    date: null,
  },
  {
    id: 3,
    title: 'Tears of Steel',
    movieId: 'blender:tears-of-steel',
    year: 2012,
    genre: 'Science fiction',
    poster: 'tears-of-steel',
    backdrop: 'tears-of-steel',
    watchlist: true,
    favorites: false,
    watched: true,
    date: null,
  },
  {
    id: 4,
    title: 'Sprite Fright',
    movieId: 'blender:sprite-fright',
    year: 2021,
    genre: 'Adventure',
    poster: 'sprite-fright',
    backdrop: 'sprite-fright',
    watchlist: true,
    favorites: true,
    watched: true,
    date: '2023-06-12',
  },
  {
    id: 5,
    title: 'Charge',
    movieId: 'blender:charge',
    year: 2022,
    genre: 'Science fiction',
    poster: 'charge',
    backdrop: 'charge',
    watchlist: true,
    favorites: false,
    watched: false,
    date: null,
  },
  {
    id: 6,
    title: 'Cosmos Laundromat',
    movieId: 'blender:cosmos-laundromat',
    year: 2015,
    genre: 'Drama',
    poster: 'cosmos-laundromat',
    backdrop: 'cosmos-laundromat',
    watchlist: true,
    favorites: true,
    watched: true,
    date: '2022-02-05',
  },
];
const labels: Record<Collection, string> = {
  watchlist: 'Watchlist',
  favorites: 'Favorites',
  watched: 'Watched',
};
const descriptions: Record<Collection, string> = {
  watchlist: 'A little collection of what comes next.',
  favorites: 'The films that stay with you.',
  watched: 'A record of the stories you have seen.',
};
const icons = { watchlist: Bookmark, favorites: Heart, watched: Eye };
const asset = (name: string, kind: 'poster' | 'backdrop') =>
  name.startsWith('/') ? name : `/images/films/${name}-${kind}.webp`;
const initial = (): Movie[] =>
  [...base, ...expandedMovieFixtures].map((movie, i) => ({
    ...movie,
    id: i + 1,
  }));
type Scenario =
  'ready' | 'loading' | 'error' | 'partial' | 'outage' | 'guest' | 'failure';
export function LibraryDesign() {
  const [concept, setConcept] = useState('CB2tuned');
  const [collection, setCollection] = useState<Collection>('watchlist');
  const [size, setSize] = useState('large');
  const [scenario, setScenario] = useState<Scenario>('ready');
  const [variant, setVariant] = useState('menu');
  const [atmosphere, setAtmosphere] = useState('warm');
  const motionDisabled = useStudyMotionDisabled();
  const still = atmosphere === 'static' || motionDisabled;
  const [emptyAtmosphere, setEmptyAtmosphere] = useState('rays');
  const [rayTuning, setRayTuning] = useState(approvedPersonalLibrarySideRay);
  const [galleryAtmosphere, setGalleryAtmosphere] = useState('single');
  const [motionTuning, setMotionTuning] =
    useState<MotionTuning>(defaultMotionTuning);
  const [smallerCells, setSmallerCells] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [backdrop, setBackdrop] = useState('spring');
  const [intensity, setIntensity] = useState(0.72);
  const [strength, setStrength] = useState(0.035);
  const [controls, setControls] = useState(true);
  const [clean, setClean] = useState(false);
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
  const [movies, setMovies] = useState<Movie[]>(initial);
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('all');
  const [sort, setSort] = useState('title');
  const [pending, setPending] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState<number | null>(null);
  const [detailsVariant, setDetailsVariant] =
    useState<DetailsVariant>('subtle');
  const [detailsConfig, setDetailsConfig] = useState(
    detailsDistortionPresets.subtle,
  );
  const [detailsArtwork, setDetailsArtwork] = useState('selected');
  const lastDetail = useRef<number | null>(null);
  useEffect(() => {
    if (detail !== null) document.getElementById('design-film-title')?.focus();
    else if (lastDetail.current !== null) {
      (
        document.querySelector<HTMLButtonElement>(
          `[data-design-movie="${lastDetail.current}"]`,
        ) ?? document.getElementById('library-heading')
      )?.focus();
      lastDetail.current = null;
    }
  }, [detail]);
  const [editing, setEditing] = useState<number | null>(null);
  const lastDate = useRef<number | null>(null);
  useEffect(() => {
    if (editing === null && lastDate.current !== null) {
      const id = lastDate.current;
      lastDate.current = null;
      const timer = window.setTimeout(() => {
        (
          document.querySelector<HTMLButtonElement>(
            `[data-menu-movie="${id}"]`,
          ) ?? document.getElementById('library-heading')
        )?.focus();
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [editing]);
  const limit =
    size === 'empty'
      ? 0
      : size === 'small'
        ? 2
        : size === 'large'
          ? movies.length
          : 6;
  const pool = movies.slice(0, limit);
  const counts = Object.fromEntries(
    (Object.keys(labels) as Collection[]).map((k) => [
      k,
      pool.filter((m) => m[k]).length,
    ]),
  ) as Record<Collection, number>;
  const filtered = useMemo(
    () =>
      pool
        .filter(
          (m) =>
            m[collection] &&
            m.title.toLowerCase().includes(query.toLowerCase()) &&
            (genre === 'all' || m.genre === genre),
        )
        .sort((a, b) =>
          sort === 'release'
            ? (b.year ?? -1) - (a.year ?? -1)
            : sort === 'viewed'
              ? a.date && b.date
                ? b.date.localeCompare(a.date)
                : a.date
                  ? -1
                  : b.date
                    ? 1
                    : a.title.localeCompare(b.title)
              : a.title.localeCompare(b.title),
        ),
    [pool, collection, query, genre, sort],
  );
  const study = [
    'B1',
    'B1plus',
    'B2',
    'Cplus',
    'Cplusplus',
    'CB2',
    'CB2tuned',
  ].includes(concept);
  const gallery =
    concept === 'C' ||
    concept === 'Cplus' ||
    concept === 'Cplusplus' ||
    concept === 'CB2' ||
    concept === 'CB2tuned';
  const artwork =
    scenario === 'outage'
      ? []
      : pool
          .filter((m) => m[collection])
          .filter((_, i) => scenario !== 'partial' || i % 2 === 0)
          .map((m) => asset(m.poster, 'poster'));
  const localArtwork =
    scenario === 'outage' ||
    !pool.some((m) => m.watchlist || m.favorites || m.watched)
      ? []
      : selectCollectionArtwork(
          pool
            .filter((m) => m.watchlist || m.favorites || m.watched)
            .filter((_, i) => scenario !== 'partial' || i % 2 === 0)
            .map((m) => ({
              movieId: m.movieId,
              backdrop: m.backdrop ? asset(m.backdrop, 'backdrop') : undefined,
              poster: m.poster ? asset(m.poster, 'poster') : undefined,
              watchlist: m.watchlist,
              favorites: m.favorites,
              watched: m.watched,
            })),
        );
  const composition = useArtworkComposition(
    localArtwork,
    concept === 'CB2tuned'
      ? 9 - motionTuning.tileSize + (smallerCells ? 1 : 0)
      : 3,
  );
  const selected = movies.find((m) => m.id === detail);
  const localGallery = concept === 'CB2' || concept === 'CB2tuned';
  // Membership, not filtered results, determines a genuinely empty collection.
  const emptyCollectionAtmosphere =
    counts[collection] === 0 &&
    scenario !== 'loading' &&
    scenario !== 'error' &&
    scenario !== 'outage' &&
    scenario !== 'guest';
  const genuinelyEmpty =
    localGallery &&
    counts[collection] === 0 &&
    scenario !== 'loading' &&
    scenario !== 'error';
  const dateMovie = movies.find((m) => m.id === editing);
  function change(id: number, key: Collection) {
    if (scenario === 'guest') {
      setNotice('Sign in to keep your personal collection with you.');
      return;
    }
    if (pending !== null) return;
    const before = movies.find((m) => m.id === id);
    if (!before) return;
    setPending(id);
    setNotice('Saving your change...');
    setMovies((old) =>
      old.map((m) =>
        m.id === id
          ? {
              ...m,
              [key]: !m[key],
              ...(key === 'watched' && m.watched ? { date: null } : {}),
            }
          : m,
      ),
    );
    window.setTimeout(() => {
      if (scenario === 'failure') {
        setMovies((old) => old.map((m) => (m.id === id ? before : m)));
        setNotice('That change could not be saved. Please try again.');
      } else setNotice(`${labels[key]} updated.`);
      setPending(null);
    }, 650);
  }
  function openDate(m: Movie) {
    lastDate.current = m.id;
    setEditing(m.id);
  }
  function renderActions({
    movie,
    mode = variant,
  }: {
    movie: Movie;
    mode?: string;
  }) {
    const one = (key: Collection) => {
      const Icon = icons[key];
      return (
        <button
          key={key}
          type="button"
          disabled={pending === movie.id}
          aria-label={`${movie[key] ? 'Remove from' : 'Add to'} ${labels[key]}: ${movie.title}`}
          aria-pressed={movie[key]}
          onClick={() => change(movie.id, key)}
        >
          <Icon
            size={16}
            fill={movie[key] && key === 'favorites' ? 'currentColor' : 'none'}
          />
          <span>{labels[key]}</span>
        </button>
      );
    };
    if (mode === 'menu' || mode === 'final')
      return (
        <div
          className={`${styles.actions} ${mode === 'final' ? styles.finalActions : ''}`}
        >
          {one(mode === 'final' ? collection : 'watchlist')}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                aria-label={`More collection actions: ${movie.title}`}
                data-menu-movie={movie.id}
                disabled={pending === movie.id}
              >
                <MoreHorizontal size={18} />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className={styles.menu}
                sideOffset={6}
                align="end"
              >
                {(mode === 'final'
                  ? (['watchlist', 'favorites', 'watched'] as Collection[])
                  : (['favorites', 'watched'] as Collection[])
                ).map((key) => {
                  const Icon = icons[key];
                  return (
                    <DropdownMenu.CheckboxItem
                      key={key}
                      className={styles.menuItem}
                      checked={movie[key]}
                      onSelect={(e) => e.preventDefault()}
                      onCheckedChange={() => change(movie.id, key)}
                    >
                      <Icon size={16} />
                      {labels[key]}{' '}
                      <DropdownMenu.ItemIndicator>
                        <Check size={15} />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.CheckboxItem>
                  );
                })}
                {movie.watched && (
                  <DropdownMenu.Item
                    className={styles.menuItem}
                    onSelect={() => openDate(movie)}
                  >
                    <CalendarDays size={16} />
                    Viewing date
                  </DropdownMenu.Item>
                )}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      );
    return (
      <div
        className={`${styles.actions} ${mode === 'overlay' ? styles.overlayActions : ''}`}
      >
        {(['watchlist', 'favorites', 'watched'] as Collection[]).map(one)}
        {movie.watched && (
          <button
            aria-label={`Edit viewing date: ${movie.title}`}
            onClick={() => openDate(movie)}
          >
            <CalendarDays size={16} />
          </button>
        )}
      </div>
    );
  }
  const emptyTitle = {
    watchlist: 'Your next great story awaits.',
    favorites: 'Keep the ones that stay with you.',
    watched: 'Every film leaves a trace.',
  };
  return (
    <div
      className={`${styles.page} ${styles[`concept${concept}`]} ${concept === 'B1plus' ? styles.conceptB1 : ''} ${concept === 'Cplusplus' || concept === 'CB2' || concept === 'CB2tuned' ? styles.conceptCplus : ''} ${still ? styles.static : ''}`}
      data-composition-seed={composition.seed ?? 'pending'}
    >
      <div className={styles.ambient} aria-hidden="true" />
      {!selected && localGallery && (
        <CollectionAtmosphere
          mode={
            emptyCollectionAtmosphere
              ? emptyAtmosphere === 'original'
                ? 'original'
                : 'rays'
              : 'grid'
          }
          images={composition.seed === null ? [] : localArtwork}
          rowArtwork={composition.rows}
          still={still}
          rayStatic={emptyAtmosphere === 'ray-static'}
          rayOriginal={emptyAtmosphere === 'ray-original'}
          rayTuning={rayTuning}
          tuning={concept === 'CB2tuned' ? motionTuning : undefined}
          smallerCells={concept === 'CB2tuned' && smallerCells}
          intensity={concept === 'CB2' ? 0.7 : 1}
        />
      )}
      {!selected &&
        !localGallery &&
        (concept === 'B1' ||
          concept === 'B2' ||
          (concept === 'Cplusplus' && galleryAtmosphere === 'motion') ||
          concept === 'CB2' ||
          concept === 'CB2tuned') && (
          <LibraryBackdrop
            variant={concept === 'B1' ? 'B1' : 'B2'}
            images={artwork}
            still={still}
            tuning={concept === 'CB2tuned' ? motionTuning : undefined}
            smallerCells={concept === 'CB2tuned' && smallerCells}
            diverse={concept === 'CB2' || concept === 'CB2tuned'}
            intensity={
              concept === 'Cplusplus' ? intensity : concept === 'CB2' ? 0.7 : 1
            }
          />
        )}
      {!selected &&
        (concept === 'B1plus' ||
          (concept === 'Cplusplus' && galleryAtmosphere === 'single')) && (
          <SingleBackdrop
            src={asset(backdrop, 'backdrop')}
            enabled={counts[collection] > 0 && scenario !== 'outage'}
            still={still}
            strength={strength}
            intensity={intensity}
          />
        )}
      <header
        className={`${styles.header} ${selected ? styles.detailsHeader : ''}`}
      >
        <Link href="/" className={styles.brand}>
          FRAME<span>.</span>
        </Link>
        <nav aria-label="Main navigation">
          <a href="/discover">Discover</a>
          <a href="/search">Search</a>
          <a href="#library" aria-current="page">
            My library
          </a>
        </nav>
        <Link href="/profile" className={styles.avatar} aria-label="My profile">
          <Avatar name="A" avatarUrl={null} small />
        </Link>
      </header>
      <main
        id="library"
        className={`${styles.main} ${selected ? styles.detailsMain : ''}`}
      >
        {selected ? (
          <section
            className={styles.detailStudy}
            aria-label="Movie Details design study"
          >
            <button
              className={styles.detailBack}
              onClick={() => setDetail(null)}
            >
              {'\u2190'} Back to library
            </button>
            <div className={detailStyles.hero}>
              <div className={detailStyles.backdrop}>
                <DetailsBackdrop
                  key={
                    detailsArtwork === 'selected'
                      ? selected.backdrop
                      : detailsArtwork
                  }
                  src={asset(
                    detailsArtwork === 'selected'
                      ? selected.backdrop
                      : detailsArtwork,
                    'backdrop',
                  )}
                  animated={detailsVariant !== 'static'}
                  still={still}
                  config={detailsConfig}
                />
              </div>
              <div className={detailStyles.shade} />
              <div className={detailStyles.heroContent}>
                <p className={detailStyles.eyebrow}>FRAME / FILM DETAILS</p>
                <h1 id="design-film-title" tabIndex={-1}>
                  {selected.title}
                </h1>
                <p className={detailStyles.meta}>
                  {selected.year ?? 'In development'} {'\u00b7'}{' '}
                  {selected.genre}
                </p>
                <p className={detailStyles.rating}>No TMDB rating available</p>
                <div className={styles.detailStudyActions}>
                  <button
                    className={detailStyles.action}
                    disabled
                    title="Trailer is not available in this mock study"
                  >
                    <Play size={16} aria-hidden="true" /> Watch official trailer{' '}
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </button>
                  {renderActions({ movie: selected, mode: 'final' })}
                </div>
              </div>
            </div>
            <div className={styles.detailStudyText}>
              <p className={detailStyles.eyebrow}>THE STORY</p>
              <h2>About this film</h2>
              <p>
                A cinematic journey, told in images. Keep the films that matter
                to you close.
              </p>
            </div>
          </section>
        ) : (
          <>
            {concept === 'B' && (
              <div
                className={styles.backdrop}
                style={{
                  backgroundImage: `linear-gradient(90deg, #101113 4%, #101113a8 48%, #10111355), linear-gradient(0deg, #101113 1%, transparent 65%), url('${asset(pool.find((m) => m[collection])?.backdrop ?? 'spring', 'backdrop')}')`,
                }}
                aria-hidden="true"
              />
            )}
            <div className={styles.topline}>
              <span>
                YOUR FRAME <span className={styles.dot}>/</span> PERSONAL
                COLLECTION
              </span>
              <span>
                PRIVATE TO YOU <span className={styles.dot}>✦</span>
              </span>
            </div>
            <div className={styles.layout}>
              {gallery && (
                <nav className={styles.sideNav} aria-label="Your collections">
                  <span>YOUR COLLECTIONS</span>
                  {(Object.keys(labels) as Collection[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => {
                        setCollection(k);
                        setSort('title');
                      }}
                      aria-current={collection === k ? 'page' : undefined}
                    >
                      {labels[k]}{' '}
                      <small>{String(counts[k]).padStart(2, '0')}</small>
                    </button>
                  ))}
                </nav>
              )}
              <div className={styles.body}>
                <section className={styles.masthead}>
                  <div>
                    <p className={styles.eyebrow}>
                      {concept === 'B'
                        ? 'THE PERSONAL SCREENING ROOM'
                        : concept === 'C'
                          ? 'A COLLECTION, CURATED BY YOU'
                          : 'A SPACE FOR YOUR STORIES'}
                    </p>
                    <h1>
                      {study ? (
                        <>
                          My <em>library.</em>
                        </>
                      ) : concept === 'B' ? (
                        <>
                          Your cinema,
                          <br />
                          <em>your story.</em>
                        </>
                      ) : concept === 'C' ? (
                        <>
                          The Collector&apos;s <em>Gallery.</em>
                        </>
                      ) : (
                        <>
                          Your personal <em>library.</em>
                        </>
                      )}
                    </h1>
                    <p className={styles.intro}>
                      {concept === 'B'
                        ? 'A place for the films you love, the ones you remember, and the ones still waiting.'
                        : 'A home for the films that move you, and the stories you want to return to.'}
                    </p>
                  </div>
                  <div className={styles.mastNote}>
                    <span>AN ARCHIVE OF YOURS</span>
                    <strong>
                      {String(
                        counts.watchlist + counts.favorites + counts.watched,
                      ).padStart(2, '0')}
                    </strong>
                    <small>moments collected</small>
                  </div>
                </section>
                <nav className={styles.tabs} aria-label="Library collections">
                  {(Object.keys(labels) as Collection[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => {
                        setCollection(k);
                        setSort('title');
                      }}
                      aria-current={collection === k ? 'page' : undefined}
                    >
                      {labels[k]}{' '}
                      <span>{String(counts[k]).padStart(2, '0')}</span>
                    </button>
                  ))}
                </nav>
                <div className={styles.collectionHeading}>
                  <div>
                    <p className={styles.eyebrow}>
                      YOUR COLLECTION /{' '}
                      {String(
                        (Object.keys(labels) as Collection[]).indexOf(
                          collection,
                        ) + 1,
                      ).padStart(2, '0')}
                    </p>
                    <h2 id="library-heading" tabIndex={-1}>
                      {labels[collection]}
                      <span className={styles.headingCount}>
                        {counts[collection]}
                      </span>
                    </h2>
                    <p>{descriptions[collection]}</p>
                  </div>
                  <span className={styles.ruleMark}>✳</span>
                </div>
                {scenario === 'error' ? (
                  <div className={styles.message}>
                    <p className={styles.eyebrow}>A MOMENT OUT OF FRAME</p>
                    <h3>Your library is taking a moment.</h3>
                    <p>
                      We couldn&apos;t open your collection. Your films are
                      still yours.
                    </p>
                    <button onClick={() => setScenario('ready')}>
                      Try again <ArrowUpRight size={15} />
                    </button>
                  </div>
                ) : (
                  <>
                    {scenario === 'guest' && (
                      <p className={styles.outage} role="status">
                        Sign in to keep your collection with you.{' '}
                        <Link href="/login">Sign in</Link>
                      </p>
                    )}
                    {(scenario === 'partial' || scenario === 'outage') && (
                      <p className={styles.outage} role="status">
                        {scenario === 'partial'
                          ? 'Some film details are unavailable. Your collection is safe.'
                          : 'Film details are temporarily unavailable. Your collection is safe.'}
                      </p>
                    )}
                    {size !== 'empty' && !(localGallery && genuinelyEmpty) && (
                      <div className={styles.filters}>
                        <label className={styles.search}>
                          <Search size={17} />
                          <span className="sr-only">Search titles</span>
                          <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search your collection"
                          />
                        </label>
                        <label>
                          <span className="sr-only">Genre</span>
                          <select
                            value={genre}
                            onChange={(e) => setGenre(e.target.value)}
                          >
                            <option value="all">All genres</option>
                            <option>Fantasy</option>
                            <option>Adventure</option>
                            <option>Drama</option>
                            <option>Science fiction</option>
                          </select>
                        </label>
                        <label>
                          <span className="sr-only">Sort by</span>
                          <select
                            value={sort}
                            onChange={(e) => setSort(e.target.value)}
                          >
                            <option value="title">Title A–Z</option>
                            <option value="release">Release date</option>
                            {collection === 'watched' && (
                              <option value="viewed">
                                Viewing date (unknown last)
                              </option>
                            )}
                          </select>
                        </label>
                        {(query || genre !== 'all' || sort !== 'title') && (
                          <button
                            className={styles.reset}
                            onClick={() => {
                              setQuery('');
                              setGenre('all');
                              setSort('title');
                            }}
                          >
                            <RotateCcw size={14} /> Clear
                          </button>
                        )}
                      </div>
                    )}
                    {scenario === 'loading' ? (
                      <div
                        className={styles.grid}
                        aria-label="Loading collection"
                        aria-busy="true"
                      >
                        {Array.from({ length: 6 }, (_, i) => (
                          <div className={styles.card} key={i}>
                            <div className={styles.skeleton} />
                            <div className={styles.skeletonMeta}>
                              <span />
                              <span />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : filtered.length ? (
                      <div className={styles.grid}>
                        {filtered.map((m, i) => {
                          const missing =
                            scenario === 'outage' ||
                            (scenario === 'partial' && i % 2 === 1);
                          return (
                            <article key={m.id} className={styles.card}>
                              <div className={styles.posterWrap}>
                                <button
                                  className={styles.posterLink}
                                  data-design-movie={m.id}
                                  onClick={() => {
                                    lastDetail.current = m.id;
                                    setDetail(m.id);
                                  }}
                                  aria-label={`Explore ${missing ? `Movie #${m.id}` : m.title}`}
                                >
                                  {!missing ? (
                                    <img
                                      src={asset(m.poster, 'poster')}
                                      alt=""
                                    />
                                  ) : (
                                    <div className={styles.posterFallback}>
                                      <Film size={30} />
                                      <span>
                                        FRAME / {String(m.id).padStart(3, '0')}
                                      </span>
                                    </div>
                                  )}
                                  <span className={styles.posterShade} />
                                  {concept !== 'CB2tuned' && (
                                    <span className={styles.explore}>
                                      <ArrowUpRight size={18} />
                                    </span>
                                  )}
                                </button>
                                {concept === 'CB2tuned'
                                  ? renderActions({ movie: m, mode: 'final' })
                                  : variant === 'overlay' &&
                                    renderActions({ movie: m })}
                              </div>
                              <div className={styles.cardMeta}>
                                <button
                                  className={styles.titleButton}
                                  onClick={() => {
                                    lastDetail.current = m.id;
                                    setDetail(m.id);
                                  }}
                                >
                                  {missing
                                    ? `Movie #${m.id} — details unavailable`
                                    : m.title}
                                </button>
                                <p>
                                  {missing
                                    ? 'Details unavailable'
                                    : `${m.year ?? 'In development'}  ·  ${m.genre}`}
                                </p>
                                {collection === 'watched' && (
                                  <button
                                    className={styles.dateLink}
                                    onClick={() => openDate(m)}
                                  >
                                    {m.date
                                      ? `Watched ${formatViewingDate(m.date)}`
                                      : 'Add viewing date'}
                                  </button>
                                )}
                              </div>
                              {concept !== 'CB2tuned' &&
                                variant !== 'overlay' &&
                                renderActions({ movie: m })}
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        className={`${styles.empty} ${localGallery && genuinelyEmpty ? styles.collectionEmpty : ''}`}
                      >
                        <div className={styles.emptyArt}>
                          <span>F</span>
                          <i>✳</i>
                        </div>
                        <div>
                          <p className={styles.eyebrow}>
                            {!genuinelyEmpty && (query || genre !== 'all')
                              ? 'NOTHING IN THIS FRAME'
                              : 'A COLLECTION WAITING TO BEGIN'}
                          </p>
                          <h3>
                            {!genuinelyEmpty && (query || genre !== 'all')
                              ? 'No films found.'
                              : emptyTitle[collection]}
                          </h3>
                          <p>
                            {!genuinelyEmpty && (query || genre !== 'all')
                              ? 'Try another title or genre, or clear your filters.'
                              : collection === 'watchlist'
                                ? 'Save films you are curious about and find them here when the moment is right.'
                                : collection === 'favorites'
                                  ? 'Gather the stories you love most, all in one place.'
                                  : 'Mark a film watched to begin your personal cinema archive.'}
                          </p>
                          {!genuinelyEmpty && (query || genre !== 'all') ? (
                            <button
                              onClick={() => {
                                setQuery('');
                                setGenre('all');
                              }}
                            >
                              Clear filters <ArrowUpRight size={15} />
                            </button>
                          ) : (
                            <a href="/discover">
                              Discover films <ArrowUpRight size={15} />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
                <div className={styles.endnote}>
                  <span>FRAME / YOUR PERSONAL COLLECTION</span>
                  <span>
                    MADE FOR THE LOVE OF FILM{' '}
                    <span className={styles.dot}>✦</span>
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </main>
      <p role="status" className={styles.notice}>
        {notice}
      </p>
      {dateMovie && (
        <ViewingDateDialog
          key={dateMovie.id}
          title={dateMovie.title}
          value={dateMovie.date}
          onClose={() => setEditing(null)}
          onSave={(date) => {
            setMovies((old) =>
              old.map((m) => (m.id === dateMovie.id ? { ...m, date } : m)),
            );
            setEditing(null);
            setNotice(date ? 'Viewing date saved.' : 'Viewing date cleared.');
          }}
        />
      )}
      <aside
        className={styles.panel}
        aria-label="Design playground controls"
        hidden={clean}
      >
        {controls ? (
          <>
            <div className={styles.panelTitle}>
              <span>
                <SlidersHorizontal size={15} /> DESIGN PLAYGROUND
              </span>
              <button
                onClick={() => setControls(false)}
                aria-label="Hide design controls"
              >
                <X size={16} />
              </button>
            </div>
            <button
              className={styles.cleanButton}
              onClick={() => setClean(true)}
            >
              Clean view (Alt+D to restore; reload on touch)
            </button>
            <StudyLinks />
            {selected && (
              <DetailsDistortionControls
                variant={detailsVariant}
                onVariant={setDetailsVariant}
                value={detailsConfig}
                onChange={setDetailsConfig}
                backdrop={detailsArtwork}
                onBackdrop={setDetailsArtwork}
              />
            )}
            {!selected &&
              localGallery &&
              emptyCollectionAtmosphere &&
              emptyAtmosphere === 'rays' && (
                <SideRayControls value={rayTuning} onChange={setRayTuning} />
              )}
            {!selected && concept === 'CB2tuned' && (
              <section
                className={styles.tuning}
                aria-label="Motion atmosphere tuning"
              >
                <div className={styles.tuningHead}>
                  <span>ATMOSPHERE TUNING</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMotionTuning(defaultMotionTuning);
                      setSmallerCells(false);
                      setCopyStatus('');
                    }}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          JSON.stringify(
                            { ...motionTuning, smallerCells },
                            null,
                            2,
                          ),
                        );
                        setCopyStatus('Configuration copied.');
                      } catch {
                        setCopyStatus(
                          'Copy unavailable. Select the configuration below.',
                        );
                      }
                    }}
                  >
                    Copy configuration
                  </button>
                </div>
                <label className={styles.cellComparison}>
                  Grid cell comparison
                  <select
                    value={smallerCells ? 'smaller' : 'current'}
                    onChange={(e) =>
                      setSmallerCells(e.target.value === 'smaller')
                    }
                  >
                    <option value="current">Current size</option>
                    <option value="smaller">Approximately 17% smaller</option>
                  </select>
                </label>
                <div className={styles.tuningGrid}>
                  {(
                    [
                      ['width', 'Coverage width', 50, 130, 1, '%'],
                      ['height', 'Coverage height', 180, 700, 10, 'px'],
                      [
                        'x',
                        'Horizontal position',
                        -400,
                        400,
                        10,
                        'px from right',
                      ],
                      ['y', 'Vertical position', -200, 200, 10, 'px from top'],
                      ['opacity', 'Artwork opacity', 0.1, 1, 0.05, ''],
                      [
                        'fadeStrength',
                        'Gradient fade strength',
                        0,
                        1,
                        0.05,
                        '',
                      ],
                      [
                        'fadeStart',
                        'Gradient fade distribution',
                        0,
                        90,
                        5,
                        '%',
                      ],
                      ['rotation', 'Grid rotation', -30, 30, 1, 'deg'],
                      ['tileSize', 'Artwork tile size', 1, 8, 1, ' / 8'],
                      ['spacing', 'Tile spacing', 0, 40, 1, 'px'],
                      ['speed', 'Motion speed', 0, 30, 1, ''],
                    ] as [
                      keyof MotionTuning,
                      string,
                      number,
                      number,
                      number,
                      string,
                    ][]
                  ).map(([key, label, min, max, step, unit]) => (
                    <label key={key}>
                      {label}{' '}
                      <output>
                        {motionTuning[key]}
                        {unit}
                      </output>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={motionTuning[key]}
                        onChange={(e) =>
                          setMotionTuning((old) => ({
                            ...old,
                            [key]: Number(e.target.value),
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <p role="status">{copyStatus}</p>
                {copyStatus.startsWith('Copy unavailable') && (
                  <textarea
                    readOnly
                    aria-label="Current configuration"
                    value={JSON.stringify(
                      { ...motionTuning, smallerCells },
                      null,
                      2,
                    )}
                  />
                )}
              </section>
            )}
            <div className={styles.panelGrid}>
              {!selected && (
                <button
                  type="button"
                  onClick={() => setDetail(pool[0]?.id ?? movies[0].id)}
                >
                  Open Movie Details study
                </button>
              )}
              <label>
                Concept
                <select
                  value={concept}
                  onChange={(e) => setConcept(e.target.value)}
                >
                  <option value="A">A · Private Archive</option>
                  <option value="B">B · Screening Room</option>
                  <option value="C">C · Collector&apos;s Gallery</option>
                  <option value="B1">B1 - Grid Distortion</option>
                  <option value="B1plus">B1+ - Single Artwork</option>
                  <option value="B2">B2 - Grid Motion</option>
                  <option value="Cplus">C+ - Refined Gallery</option>
                  <option value="Cplusplus">C++ - Cinematic Gallery</option>
                  <option value="CB2">C+B2 - Local Grid Motion</option>
                  <option value="CB2tuned">
                    C+B2 — Cinematic Collector&apos;s Gallery · approved
                  </option>
                </select>
              </label>
              <label>
                Collection
                <select
                  value={collection}
                  onChange={(e) => {
                    setCollection(e.target.value as Collection);
                    setSort('title');
                  }}
                >
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Collection size
                <select value={size} onChange={(e) => setSize(e.target.value)}>
                  <option value="empty">Empty</option>
                  <option value="small">Small</option>
                  <option value="normal">Normal</option>
                  <option value="large">
                    Large · 19 unique movie projects
                  </option>
                </select>
              </label>
              <label>
                Product state
                <select
                  value={scenario}
                  onChange={(e) => {
                    setScenario(e.target.value as Scenario);
                    setNotice('');
                  }}
                >
                  <option value="ready">Ready</option>
                  <option value="loading">Loading</option>
                  <option value="error">Library API error</option>
                  <option value="partial">Partial catalog outage</option>
                  <option value="outage">Full catalog outage</option>
                  <option value="guest">Guest</option>
                  <option value="failure">Simulate failed update</option>
                </select>
              </label>
              {concept === 'Cplusplus' && (
                <label>
                  Gallery atmosphere
                  <select
                    value={galleryAtmosphere}
                    onChange={(e) => setGalleryAtmosphere(e.target.value)}
                  >
                    <option value="single">Single artwork</option>
                    <option value="motion">Collection Grid Motion</option>
                    <option value="gradient">Static gradient</option>
                  </select>
                </label>
              )}
              {(concept === 'B1plus' || concept === 'Cplusplus') && (
                <>
                  <label>
                    Background artwork
                    <select
                      value={backdrop}
                      onChange={(e) => setBackdrop(e.target.value)}
                    >
                      <option value="spring">Spring</option>
                      <option value="sintel">Sintel</option>
                      <option value="charge">Charge</option>
                      <option value="tears-of-steel">Tears of Steel</option>
                      <option value="sprite-fright">Sprite Fright</option>
                      <option value="cosmos-laundromat">
                        Cosmos Laundromat
                      </option>
                    </select>
                  </label>
                  <label>
                    Background intensity
                    <input
                      type="range"
                      min="0.2"
                      max="1"
                      step="0.05"
                      value={intensity}
                      onChange={(e) => setIntensity(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Distortion strength
                    <input
                      type="range"
                      min="0"
                      max="0.09"
                      step="0.005"
                      value={strength}
                      onChange={(e) => setStrength(Number(e.target.value))}
                    />
                  </label>
                </>
              )}
              <label>
                Movie actions
                <select
                  value={variant}
                  onChange={(e) => setVariant(e.target.value)}
                >
                  <option value="menu">Quick action + menu</option>
                  <option value="strip">Direct action strip</option>
                  <option value="overlay">Poster overlay</option>
                </select>
              </label>
              {(concept === 'CB2' || concept === 'CB2tuned') && (
                <label>
                  Empty collection atmosphere
                  <select
                    value={emptyAtmosphere}
                    onChange={(e) => setEmptyAtmosphere(e.target.value)}
                  >
                    <option value="rays">
                      Refined Side Ray · live controls
                    </option>
                    <option value="ray-original">Original Side Ray</option>
                    <option value="ray-static">Side Ray static fallback</option>
                    <option value="original">Original static</option>
                  </select>
                </label>
              )}
              {localGallery && (
                <div className={styles.fixtureControls}>
                  <span>Collection examples</span>
                  <button
                    type="button"
                    disabled={pending !== null}
                    onClick={() => {
                      setMovies(
                        initial().map((movie) => ({
                          ...movie,
                          watchlist: false,
                        })),
                      );
                      setCollection('watchlist');
                      setSize('normal');
                      setScenario('ready');
                      setQuery('');
                      setGenre('all');
                    }}
                  >
                    Empty Watchlist · Favorites 4 · Watched 4
                  </button>
                  <button
                    type="button"
                    disabled={pending !== null}
                    onClick={() => setMovies(initial())}
                  >
                    Reset collection data
                  </button>
                </div>
              )}
              <label>
                Atmosphere
                <select
                  value={atmosphere}
                  onChange={(e) => setAtmosphere(e.target.value)}
                >
                  <option value="warm">Warm light</option>
                  <option value="static">Quiet / static</option>
                </select>
              </label>
              <details>
                <summary>Development artwork credits</summary>
                <p>
                  Original six films: existing FRAME Blender credits. Additional
                  artwork © Blender Foundation / Blender Studio; resized, WebP
                  compressed and portrait-cropped. Not official theatrical
                  posters. Fixture genres and collection memberships are
                  editorial mock data.
                </p>
                <a href="https://studio.blender.org/terms-and-conditions/">
                  Studio CC BY 4.0 policy
                </a>
                <ul>
                  {expandedArtworkCredits.map((credit) => (
                    <li key={credit.url}>
                      <a href={credit.url}>{credit.title}</a>
                    </li>
                  ))}
                </ul>
                <p>
                  Private development evaluation; all existing publication and
                  provider-content gates remain.
                </p>
              </details>
            </div>
          </>
        ) : (
          <button
            className={styles.showControls}
            onClick={() => setControls(true)}
          >
            <SlidersHorizontal size={16} />
            <span>Design controls</span>
          </button>
        )}
      </aside>
    </div>
  );
}
