'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Home,
  Search,
  Compass,
  Bookmark,
  CheckCircle2,
  Heart,
  Eye,
  Check,
  Play,
  ArrowUpRight,
  MoreHorizontal,
} from 'lucide-react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { MovieArtwork } from '@/features/movies/components/movie-artwork';
import { movieFixtures } from '@/features/movies/data/fixtures';
import { formatRuntime } from '@/features/movies/presentation';
import { DetailsBackdrop } from '../library-design/details-backdrop';
import {
  DetailsDistortionControls,
  type DetailsVariant,
} from '../library-design/details-distortion-controls';
import { detailsDistortionPresets } from '../library-design/details-distortion-config';
import { StudyLinks } from '../cinema-design/study-links';
import { useStudyMotionDisabled } from '../cinema-design/use-study-motion-preference';
import detail from '../../movies/[id]/detail.module.css';
import library from '../library-design/library-design.module.css';
import cinema from '../cinema-design/cinema-design.module.css';
import styles from './movie-detail-design.module.css';

const collectionChoices = [
  { key: 'watchlist', label: 'Watchlist', Icon: Bookmark },
  { key: 'favorites', label: 'Favorites', Icon: Heart },
  { key: 'watched', label: 'Watched', Icon: Eye },
] as const;
type Collection = (typeof collectionChoices)[number]['key'];

export function MovieDetailDesign() {
  const [variant, setVariant] = useState<DetailsVariant>('subtle');
  const [config, setConfig] = useState(detailsDistortionPresets.subtle);
  const [backdrop, setBackdrop] = useState('selected');
  const [quiet, setQuiet] = useState(false);
  const [missing, setMissing] = useState(false);
  const [clean, setClean] = useState(false);
  const [memberships, setMemberships] = useState<
    Record<string, Partial<Record<Collection, boolean>>>
  >({});
  const [notice, setNotice] = useState('');
  const disabledMotion = useStudyMotionDisabled();
  const movie =
    movieFixtures.find((film) => film.id === backdrop) ?? movieFixtures[0];
  const runtime = formatRuntime(movie.runtimeSeconds);
  const membership = memberships[movie.id] ?? {};
  const facts = [
    ['Release year', String(movie.year)],
    ['Runtime', runtime],
    ['Genres', movie.genres.join(', ')],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));
  function change(key: Collection) {
    setMemberships((current) => ({
      ...current,
      [movie.id]: { ...current[movie.id], [key]: !current[movie.id]?.[key] },
    }));
    setNotice(
      `${collectionChoices.find((choice) => choice.key === key)?.label} updated in this local design study.`,
    );
  }
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setClean((current) => !current);
      }
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, []);
  return (
    <div className={styles.page} data-movie-detail-study>
      <Header context="detail" />
      <nav className={detail.rail} aria-label="Film navigation">
        <Link href="/" aria-label="Home">
          <Home aria-hidden="true" />
        </Link>
        <a href="/dev/search-design" aria-label="Search">
          <Search aria-hidden="true" />
        </a>
        <a href="/dev/discover-design" aria-label="Discover">
          <Compass aria-hidden="true" />
        </a>
        <span className={detail.railGap} />
        <button
          type="button"
          disabled
          aria-label="Watchlist — coming soon"
          title="Watchlist — coming soon"
        >
          <Bookmark aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled
          aria-label="Watched — coming soon"
          title="Watched — coming soon"
        >
          <CheckCircle2 aria-hidden="true" />
        </button>
      </nav>
      <main id="main" className={detail.main}>
        <section className={detail.hero} aria-labelledby="film-title">
          <div className={detail.backdrop}>
            <DetailsBackdrop
              src={
                missing
                  ? '/images/films/design-missing-backdrop.webp'
                  : movie.backdrop.src
              }
              animated={variant !== 'static'}
              still={quiet || disabledMotion}
              config={config}
            />
          </div>
          <div className={detail.shade} aria-hidden="true" />
          <div className={detail.heroContent} data-detail-foreground>
            <p className={detail.eyebrow}>FRAME / FILM DETAILS</p>
            <h1 id="film-title">{movie.title}</h1>
            <p className={detail.meta}>
              {[String(movie.year), runtime, movie.genres.join(' / ')]
                .filter(Boolean)
                .join('  ·  ')}
            </p>
            <p className={detail.rating}>No TMDB rating available</p>
            <div className={`${library.detailStudyActions} ${styles.actions}`}>
              <button
                className={detail.action}
                disabled
                title="No independently verified trailer URL in these licensed fixtures"
              >
                <Play size={16} aria-hidden="true" /> Watch official trailer{' '}
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
              <div className={`${library.actions} ${library.finalActions}`}>
                <button
                  type="button"
                  aria-label={`${membership.watchlist ? 'Remove from' : 'Add to'} Watchlist: ${movie.title}`}
                  aria-pressed={Boolean(membership.watchlist)}
                  onClick={() => change('watchlist')}
                >
                  {membership.watchlist ? (
                    <Check size={16} aria-hidden="true" />
                  ) : (
                    <Bookmark size={16} aria-hidden="true" />
                  )}
                  <span>Watchlist</span>
                </button>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      aria-label={`More collection actions: ${movie.title}`}
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className={library.menu}
                      align="end"
                      sideOffset={6}
                    >
                      {collectionChoices.map(({ key, label, Icon }) => (
                        <DropdownMenu.CheckboxItem
                          key={key}
                          className={library.menuItem}
                          checked={Boolean(membership[key])}
                          onSelect={(event) => event.preventDefault()}
                          onCheckedChange={() => change(key)}
                        >
                          <Icon size={16} aria-hidden="true" />
                          {label}
                          <DropdownMenu.ItemIndicator>
                            <Check size={15} aria-hidden="true" />
                          </DropdownMenu.ItemIndicator>
                        </DropdownMenu.CheckboxItem>
                      ))}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </div>
            </div>
            <p className="sr-only" role="status">
              {notice}
            </p>
          </div>
        </section>
        <div className={detail.content}>
          <div className={detail.intro}>
            <div className={detail.poster}>
              <MovieArtwork
                artwork={movie.poster}
                sizes="(max-width: 767px) 38vw, 220px"
              />
            </div>
            <section className={detail.overview} aria-labelledby="overview">
              <p className={detail.eyebrow}>THE STORY</p>
              <h2 id="overview">Overview</h2>
              <p>{movie.synopsis}</p>
            </section>
          </div>
          <div className={detail.columns}>
            <section aria-labelledby="facts">
              <p className={detail.eyebrow}>THE DETAILS</p>
              <h2 id="facts">About the film</h2>
              <dl className={detail.facts}>
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
          <a className={detail.source} href={movie.exploreUrl}>
            View the official film project{' '}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      </main>
      <Footer homeHref="/" />
      <aside
        className={`${cinema.dock} ${styles.dock}`}
        aria-label="Movie Details design controls"
        hidden={clean}
      >
        <div className={cinema.dockHeading}>MOVIE DETAILS · FINAL STUDY</div>
        <StudyLinks />
        <DetailsDistortionControls
          variant={variant}
          onVariant={setVariant}
          value={config}
          onChange={setConfig}
          backdrop={backdrop}
          onBackdrop={setBackdrop}
        />
        <label className={cinema.check}>
          <input
            type="checkbox"
            checked={quiet}
            onChange={(event) => setQuiet(event.target.checked)}
          />
          Preview static fallback
        </label>
        <label className={cinema.check}>
          <input
            type="checkbox"
            checked={missing}
            onChange={(event) => setMissing(event.target.checked)}
          />
          Preview missing backdrop
        </label>
        <button onClick={() => setClean(true)}>
          Clean view · Alt+D to restore
        </button>
        <details>
          <summary>Parameters, fixtures &amp; release gates</summary>
          <p>
            Grid density is horizontal field columns; vertical density follows
            image aspect. Strength is pointer gain. Radius is a fraction of the
            complete image surface width. Recovery half-life maps to native
            relaxation; there is no separate movement-damping parameter. Drag,
            Push and Swirl change the actual brush direction; Off disables input
            and lets the field recover.
          </p>
          <p>
            Stage 5 layout, transparent header, 60% center crop and gradients
            are reused unchanged. These local fixtures have no verified trailer
            URL or TMDB rating: the trailer retains its action position but is
            disabled, and no rating, director or cast information is invented.
            Collection actions are session-local mocks.
          </p>
          <p>
            Artwork © Blender Foundation / Blender Studio. Existing
            asset-specific licensing, provider-retention and Grid Distortion MIT
            + Commons Clause / independent shader-provenance production gates
            remain open. No API calls or provider catalog snapshots.
          </p>
          <p>
            Known successful local Search previews:{' '}
            <a href="/dev/search-design?q=charge">charge</a>,{' '}
            <a href="/dev/search-design?q=sintel">sintel</a>,{' '}
            <a href="/dev/search-design?q=spring">spring</a>, or{' '}
            <a href="/dev/search-design?q=e">e · multiple pages</a>.
          </p>
        </details>
      </aside>
    </div>
  );
}
