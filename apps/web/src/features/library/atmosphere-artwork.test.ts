import { afterEach, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { deriveArtwork, artworkLimit } from './atmosphere-artwork';
import { libraryKeys } from './queries';

const client = new QueryClient();
const scope = { userId: 'one', generation: 1 };
const other = { userId: 'two', generation: 2 };
const empty = () => ({ sources: [], rows: [] });
const url = (id: number, size = 'w1280') =>
  `https://image.tmdb.org/t/p/${size}/${id}.jpg`;
const member = (id: number, any = true) => ({
  tmdbMovieId: id,
  inWatchlist: any,
  isFavorite: false,
  isWatched: false,
  viewedOn: null,
});
function page(
  ids: number[],
  collection: 'watchlist' | 'favorites' | 'watched' = 'watchlist',
  owner = scope,
  time = 1000,
  posterOnly = false,
) {
  ids.forEach((id) =>
    client.setQueryData(libraryKeys.member(owner, id), member(id)),
  );
  client.setQueryData(
    libraryKeys.collection(owner, { collection, sort: 'updated', page: '1' }),
    {
      items: ids.map((id) => ({
        tmdbMovieId: id,
        movie: {
          id,
          backdropUrl: posterOnly ? null : url(id),
          posterUrl: url(id, 'w500'),
        },
      })),
    },
    { updatedAt: time },
  );
}
afterEach(() => client.clear());
it('does not replace an established backdrop with a newer poster-only query', () => {
  page([1], 'watchlist', scope, 1000);
  const result = deriveArtwork(client, scope, empty(), 7);
  page([1], 'favorites', scope, 50000, true);
  expect(deriveArtwork(client, scope, result, 7)).toBe(result);
  expect(result.sources[0]).toMatchObject({
    src: url(1),
    fallbackSrc: url(1, 'w500'),
  });
});
it('merges three acquired collections, deduplicates identity and prefers validated backdrops', () => {
  page([1, 2], 'watchlist', scope, 1000, true);
  page([2, 3], 'favorites');
  page([4], 'watched');
  page([99], 'watched', other);
  const result = deriveArtwork(client, scope, empty(), 7);
  expect(result.sources.map((item) => item.movieId)).toEqual([
    '1',
    '2',
    '3',
    '4',
  ]);
  expect(result.sources[0].src).toBe(url(1, 'w500'));
  expect(result.sources[1]).toMatchObject({
    src: url(2),
    fallbackSrc: url(2, 'w500'),
  });
});
it('composes deterministically, independently of page order, with disjoint rows', () => {
  page(Array.from({ length: 19 }, (_, i) => i + 1));
  const first = deriveArtwork(client, scope, empty(), 42);
  page(Array.from({ length: 19 }, (_, i) => 19 - i));
  const second = deriveArtwork(client, scope, empty(), 42);
  expect(first.rows).toEqual(second.rows);
  expect(first.rows.map((row) => row.length)).toEqual([6, 7, 6]);
  expect(new Set(first.rows.flat().map((item) => item.movieId)).size).toBe(19);
});
it('bounds the pool and does not invent artwork for unavailable metadata or unsafe URLs', () => {
  page(Array.from({ length: 40 }, (_, i) => i + 1));
  expect(deriveArtwork(client, scope, empty(), 7).sources).toHaveLength(
    artworkLimit,
  );
  client.clear();
  client.setQueryData(
    libraryKeys.collection(scope, {
      collection: 'watchlist',
      page: '1',
      sort: 'updated',
    }),
    {
      items: [
        { tmdbMovieId: 1, movie: null },
        {
          tmdbMovieId: 2,
          movie: { backdropUrl: 'https://evil.test/1.jpg', posterUrl: null },
        },
      ],
    },
  );
  expect(deriveArtwork(client, scope, empty(), 7).sources).toEqual([]);
  page([3]);
  expect(deriveArtwork(client, scope, empty(), 7).sources).toHaveLength(1);
});
it('retains row identity through freshness, revalidation, query removal and bulk query reset', async () => {
  page([1, 2, 3, 4, 5, 6]);
  const first = deriveArtwork(client, scope, empty(), 7);
  await client.invalidateQueries({ queryKey: libraryKeys.collections(scope) });
  expect(deriveArtwork(client, scope, first, 7)).toBe(first);
  page([6, 5, 4, 3, 2, 1], 'watchlist', scope, 32_000);
  const refreshed = deriveArtwork(client, scope, first, 7);
  expect(refreshed.rows).toBe(first.rows);
  await client.resetQueries({ queryKey: libraryKeys.root(scope) });
  expect(deriveArtwork(client, scope, refreshed, 7).rows).toBe(first.rows);
  client.removeQueries({ queryKey: libraryKeys.collections(scope) });
  expect(deriveArtwork(client, scope, refreshed, 7)).toBe(refreshed);
});
it('adds newly acquired collections without reshuffling survivors and retires confirmed all-false memberships', () => {
  page([1, 2, 3]);
  const first = deriveArtwork(client, scope, empty(), 7);
  page([4, 5, 6], 'favorites');
  const next = deriveArtwork(client, scope, first, 7);
  first.rows.forEach((row, r) =>
    expect(next.rows[r][0].movieId).toBe(row[0].movieId),
  );
  client.setQueryData(libraryKeys.member(scope, 2), {
    ...member(2, false),
    isFavorite: true,
  });
  expect(deriveArtwork(client, scope, next, 7)).toBe(next);
  client.setQueryData(libraryKeys.member(scope, 2), member(2, false));
  const removed = deriveArtwork(client, scope, next, 7);
  expect(removed.sources.some((item) => item.movieId === '2')).toBe(false);
  expect(new Set(removed.rows.flat().map((item) => item.movieId)).size).toBe(5);
});
