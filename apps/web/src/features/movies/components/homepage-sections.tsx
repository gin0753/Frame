import { LoadingText } from '@/components/ui/loading-indicator';
import { HeroCarousel } from './hero-carousel';
import { MovieRail } from './movie-rail';
import { GenreBrowser } from './genre-browser';
import type { HomepageData } from '../data/homepage';
import { UnavailableHeroAmbient } from './unavailable-hero-ambient';
import styles from './homepage-unavailable.module.css';
import { CatalogRetry } from './catalog-retry';

/** Static skeletons avoid motion and interactive loading controls. */
export function SectionState({
  id,
  title,
  loading = false,
  hero = false,
  message,
  unavailable = false,
  retry = false,
}: {
  id: string;
  title: string;
  loading?: boolean;
  hero?: boolean;
  message?: string;
  unavailable?: boolean;
  retry?: boolean;
}) {
  return (
    <section
      id={id}
      className={hero ? 'cinema-hero' : 'film-section container-shell'}
      aria-labelledby={`${id}-state-heading`}
      aria-busy={loading || undefined}
    >
      <div className={hero ? 'hero-content container-shell' : 'rail-heading'}>
        {hero ? (
          <h1 id={`${id}-state-heading`}>{title}</h1>
        ) : (
          <h2 id={`${id}-state-heading`}>{title}</h2>
        )}
        {!unavailable && (
          <p
            className="rail-description"
            role={loading && hero ? 'status' : undefined}
          >
            {loading ? (
              <LoadingText>{`Loading ${title.toLowerCase()}...`}</LoadingText>
            ) : (
              (message ??
              'This film selection is temporarily unavailable. Explore the other collections below.')
            )}
          </p>
        )}
        {retry && <CatalogRetry action="/" values={{}} />}
        {loading && hero && (
          <div className="hero-placeholder" aria-hidden="true">
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-overview" />
            <div className="skeleton skeleton-metadata" />
            <div className="skeleton skeleton-action" />
          </div>
        )}
      </div>
      {unavailable && (
        <div className={styles.collectionState}>
          <span className={styles.marker} aria-hidden="true" />
          <p>This collection is temporarily unavailable.</p>
          <CatalogRetry action="/" values={{}} />
        </div>
      )}
      {loading && !hero && (
        <div
          aria-hidden="true"
          className={`section-placeholders ${id === 'films' ? 'carousel-poster' : ''}`}
        >
          {Array.from({ length: id === 'genres' ? 6 : 4 }, (_, index) => (
            <div
              key={index}
              className={
                id === 'genres' ? 'skeleton skeleton-genre' : 'rail-slide'
              }
            >
              {id !== 'genres' && (
                <>
                  <div
                    className={`skeleton ${id === 'films' ? 'skeleton-poster' : 'skeleton-landscape'}`}
                  />
                  <div className="skeleton skeleton-caption" />
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
export async function HomepageHero({ data }: { data: HomepageData }) {
  const movies = await data.hero;
  if (movies.length)
    return (
      <HeroCarousel
        key={movies.map(({ id }) => id).join(',')}
        movies={movies}
      />
    );
  const source = await data.trending;
  if (source.status === 'failure')
    return (
      <section
        id="discover"
        className={`cinema-hero ${styles.refinedHero}`}
        aria-labelledby="discover-state-heading"
      >
        <UnavailableHeroAmbient />
        <div className={styles.shade} aria-hidden="true" />
        <div className="hero-content container-shell">
          <p className="hero-kicker">THE FRAME EDIT</p>
          <h1 id="discover-state-heading">
            A moment <em>between stories.</em>
          </h1>
          <p className="hero-overview">
            The featured film is temporarily unavailable. Please check back
            soon.
          </p>
          <CatalogRetry action="/" values={{}} />
        </div>
      </section>
    );
  return (
    <SectionState
      id="discover"
      title="Featured film unavailable"
      hero
      message="No featured film is available in this selection yet. Explore the collections below."
    />
  );
}
export async function HomepageRail({
  data,
  popular = false,
}: {
  data: HomepageData;
  popular?: boolean;
}) {
  const result = await (popular ? data.popular : data.trending);
  const id = popular ? 'films' : 'trending';
  const title = popular ? 'Popular Films' : 'Trending Now';
  if (result.status === 'failure')
    return <SectionState id={id} title={title} unavailable />;
  if (!result.data.length)
    return (
      <SectionState
        id={id}
        title={title}
        message={`No ${popular ? 'popular' : 'trending'} films are available in this selection yet.`}
      />
    );
  return (
    <MovieRail
      id={id}
      title={title}
      eyebrow={popular ? 'WORTH YOUR TIME' : 'THE DISCOVERY EDIT'}
      description={
        popular ? 'Popular movies on TMDB.' : 'Trending this week on TMDB.'
      }
      movies={result.data}
      variant={popular ? 'poster' : 'landscape'}
    />
  );
}
export async function HomepageGenres({ data }: { data: HomepageData }) {
  const result = await data.genres;
  if (result.status === 'failure')
    return (
      <SectionState
        id="genres"
        title="Browse by Genre"
        message="Genre browsing is temporarily unavailable. Explore the other collections above."
        retry
      />
    );
  return (
    <GenreBrowser
      movies={result.data}
      genres={result.choices}
      description={[
        !result.data.length
          ? 'No movie previews are available in this loaded Homepage selection.'
          : !result.choices.length
            ? 'Genre filters are unavailable for this selection. Browse the available film previews below.'
            : 'Filter this loaded Homepage selection, not the full TMDB catalog.',
        result.partial ? 'Some movie sources are unavailable.' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    />
  );
}
