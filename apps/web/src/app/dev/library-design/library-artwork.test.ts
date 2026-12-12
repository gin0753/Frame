import { describe, expect, it } from 'vitest';
import {
  allocateArtworkRows,
  deduplicateMovieArtwork,
  selectCollectionArtwork,
  type LibraryArtwork,
} from './library-artwork';

const artwork = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    movieId: `movie-${String(i).padStart(2, '0')}`,
    src: `/art/${i}.webp`,
  }));
const assignments = (rows: LibraryArtwork[][]) =>
  new Map(
    rows.flatMap((row, index) =>
      row.map((item) => [item.movieId, index] as const),
    ),
  );

describe('Personal Library row artwork allocation', () => {
  it('unions all membership types and prefers a backdrop with a poster fallback', () => {
    const movie = {
      movieId: 'one',
      poster: '/poster.webp',
      watchlist: true,
      favorites: false,
      watched: false,
    };
    expect(
      selectCollectionArtwork([
        movie,
        {
          ...movie,
          watchlist: false,
          favorites: true,
          backdrop: '/landscape.webp',
        },
        { ...movie, movieId: 'two', watchlist: false, watched: true },
        { ...movie, movieId: 'none', watchlist: false },
        { ...movie, movieId: 'missing', poster: '' },
      ]),
    ).toEqual([
      {
        movieId: 'one',
        src: '/landscape.webp',
        fallbackSrc: '/poster.webp',
        alt: '',
      },
      { movieId: 'two', src: '/poster.webp', fallbackSrc: undefined, alt: '' },
    ]);
  });

  it('uses a reproducible seed independent of foreground ordering, with different visit compositions', () => {
    for (const count of [2, 6, 19]) {
      const input = artwork(count);
      const first = allocateArtworkRows(input, 3, [], 31847);
      expect(allocateArtworkRows([...input].reverse(), 3, [], 31847)).toEqual(
        first,
      );
      // A two-film pool has only two distinct orderings; a fresh random seed
      // can legitimately select the same composition again.
      const visits = new Set(
        Array.from({ length: 10 }, (_, seed) =>
          JSON.stringify(allocateArtworkRows(input, 3, [], seed)),
        ),
      );
      expect(visits.size).toBeGreaterThan(1);
      if (count < 3) continue;
      const next = allocateArtworkRows(
        [...input, ...artwork(count + 1).slice(count)],
        3,
        first,
        31847,
      );
      first.forEach((row, r) =>
        expect(
          next[r].filter((item) =>
            row.some((old) => old.movieId === item.movieId),
          ),
        ).toEqual(row),
      );
    }
  });

  it('repairs an emptied row with minimal reassignment rather than duplicating an available movie', () => {
    const original = allocateArtworkRows(artwork(19), 3, [], 84);
    const remaining = original.slice(1).flat();
    const next = allocateArtworkRows(remaining, 3, original, 84);
    expect(next.every((row) => row.length > 0)).toBe(true);
    expect(new Set(next.flat().map((item) => item.movieId)).size).toBe(
      next.flat().length,
    );
    expect(next.flat()).toHaveLength(remaining.length);
  });
  it('deduplicates canonical movie identities even when their artwork URLs differ', () => {
    expect(
      deduplicateMovieArtwork([
        { movieId: 'same-movie', src: '/poster.webp' },
        { movieId: 'same-movie', src: '/backdrop.webp' },
        { movieId: 'another-movie', src: '/another.webp' },
      ]).map((item) => item.movieId),
    ).toEqual(['another-movie', 'same-movie']);
  });

  it('allocates nineteen movies disjointly, giving the wider visible middle row the extra movie', () => {
    const input = artwork(19);
    const rows = allocateArtworkRows(input, 3);
    expect(rows.map((row) => row.length)).toEqual([6, 7, 6]);
    expect(new Set(rows.flat().map((item) => item.movieId)).size).toBe(19);
    expect(allocateArtworkRows([...input].reverse(), 3)).toEqual(rows);
  });

  it('preserves other movies’ rows on additions/removals and updates artwork in place', () => {
    const initial = artwork(12);
    const rows = allocateArtworkRows(initial, 3);
    const before = assignments(rows);
    const next = [
      ...initial
        .slice(1)
        .map((item) => ({ ...item, src: item.src + '?updated' })),
      ...artwork(14).slice(12),
    ];
    const allocated = allocateArtworkRows(next, 3, rows);
    for (const item of initial.slice(1))
      expect(assignments(allocated).get(item.movieId)).toBe(
        before.get(item.movieId),
      );
    expect(allocated.flat().every((item) => next.includes(item))).toBe(true);
    expect(new Set(allocated.flat().map((item) => item.movieId)).size).toBe(
      next.length,
    );
  });

  it('keeps small inventories disjoint where possible and handles unavoidable sharing', () => {
    expect(allocateArtworkRows(artwork(6), 3).map((row) => row.length)).toEqual(
      [2, 2, 2],
    );
    const two = allocateArtworkRows(artwork(2), 3).map((row) => row[0].movieId);
    expect(two[0]).not.toBe(two[1]);
    expect(two[1]).not.toBe(two[2]);
    const retainedTogether = allocateArtworkRows(artwork(2), 3, [
      artwork(2),
      [],
      [],
    ]);
    expect(retainedTogether[0][0].movieId).not.toBe(
      retainedTogether[1][0].movieId,
    );
    expect(retainedTogether[1][0].movieId).not.toBe(
      retainedTogether[2][0].movieId,
    );
    expect(
      allocateArtworkRows(artwork(1), 3).map((row) => row[0].movieId),
    ).toEqual(['movie-00', 'movie-00', 'movie-00']);
    expect(allocateArtworkRows([], 3)).toEqual([[], [], []]);
  });
});
