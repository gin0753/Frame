'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { MoviePreview } from '../model';
import { MovieCard } from './movie-card';
import { cn } from '@/lib/utils';
import { GalleryMemberships } from '@/features/library/gallery-memberships';

export function GenreBrowser({
  movies,
  genres = [...new Set(movies.flatMap((movie) => movie.genres))],
  description = 'Find a film for your mood.',
}: {
  movies: readonly MoviePreview[];
  genres?: readonly string[];
  description?: string;
}) {
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const results = useRef<HTMLDetailsElement>(null);
  const resultsViewport = useRef<HTMLDivElement>(null);
  const filtered = selectedGenres.length
    ? movies.filter((movie) =>
        movie.genres.some((genre) => selectedGenres.includes(genre)),
      )
    : movies;
  useLayoutEffect(() => {
    const viewport = resultsViewport.current;
    if (!viewport) return;
    // New cards are committed. Clear the old snap target before resetting this row.
    const snapType = viewport.style.scrollSnapType;
    viewport.style.scrollSnapType = 'none';
    viewport.scrollLeft = 0;
    const frame = requestAnimationFrame(() => {
      viewport.style.scrollSnapType = snapType;
    });
    return () => {
      cancelAnimationFrame(frame);
      viewport.style.scrollSnapType = snapType;
    };
  }, [selectedGenres]);
  function selectGenre(next?: string) {
    setSelectedGenres((current) =>
      !next
        ? []
        : current.includes(next)
          ? current.filter((genre) => genre !== next)
          : [...current, next],
    );
    // Open the native disclosure without moving keyboard focus off the filter.
    if (results.current) results.current.open = true;
  }
  return (
    <section
      id="genres"
      className="film-section genre-section container-shell"
      aria-labelledby="genres-heading"
    >
      <div className="genre-intro">
        <h2 id="genres-heading">Browse by Genre</h2>
        <p>{description}</p>
      </div>
      {genres.length > 0 && (
        <div
          className="genre-options"
          role="group"
          aria-label="Filter films by genre"
        >
          {genres.map((item) => (
            <button
              key={item}
              aria-label={item === 'Science fiction' ? 'Sci-fi' : item}
              className={cn(
                'genre-filter',
                selectedGenres.includes(item) && 'genre-selected',
              )}
              aria-pressed={selectedGenres.includes(item)}
              aria-controls="genre-results"
              onClick={() => selectGenre(item)}
            >
              {item === 'Science fiction' ? 'Sci-fi' : item}
            </button>
          ))}
        </div>
      )}
      <div className="genre-result-heading">
        <p role="status" aria-live="polite">
          {selectedGenres.length ? selectedGenres.join(', ') : 'All films'}{' '}
          <span>
            {' '}
            / {filtered.length} {filtered.length === 1 ? 'film' : 'films'}
          </span>
        </p>
        {genres.length > 0 && (
          <button
            onClick={() => selectGenre()}
            disabled={!selectedGenres.length}
            className="reset-filter"
          >
            Show all films
          </button>
        )}
      </div>
      <details ref={results} className="genre-disclosure" open>
        <summary>
          View selected films{' '}
          <ChevronDown className="size-4" aria-hidden="true" />
        </summary>
        <GalleryMemberships
          ids={filtered.flatMap((movie) =>
            movie.tmdbMovieId ? [movie.tmdbMovieId] : [],
          )}
        >
          <div
            id="genre-results"
            ref={resultsViewport}
            className="genre-results"
            role="region"
            aria-label="Genre film results"
            tabIndex={filtered.length ? 0 : undefined}
          >
            {filtered.length ? (
              filtered.map((movie) => (
                <MovieCard key={movie.id} movie={movie} />
              ))
            ) : (
              <p className="rail-empty">
                {movies.length === 0
                  ? 'No film previews are available yet.'
                  : 'No films in this genre yet. Try another genre.'}
              </p>
            )}
          </div>
        </GalleryMemberships>
      </details>
    </section>
  );
}
