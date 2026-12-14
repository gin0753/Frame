import { act, renderHook } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useAtmosphereArtwork } from './use-atmosphere-artwork';
import { libraryKeys } from './queries';
import { makeQueryClient } from '@/state/store';
import { useLibraryMemberships } from './hooks';

const auth = vi.hoisted(() => ({
  scope: { userId: 'one' as string | null, generation: 1 },
}));
vi.mock('../auth/provider', () => ({ useAuth: () => auth }));
// Pool derivation tests deliberately allow metadata Queries to GC. The real
// canonical membership observer/reset path has separate integration coverage.
vi.mock('./hooks', () => ({ useLibraryMemberships: vi.fn() }));
afterEach(() => {
  vi.useRealTimers();
  auth.scope = { userId: 'one', generation: 1 };
});

it.each([false, true])(
  'preserves the combined composition beyond five minutes with the source query pinned=%s',
  (pinned) => {
    vi.useFakeTimers();
    const client = makeQueryClient();
    const scope = { userId: 'one', generation: 1 };
    const richKey = libraryKeys.collection(scope, {
      collection: 'watchlist',
      page: '1',
      sort: 'updated',
    });
    function seed(ids: number[], key: typeof richKey) {
      ids.forEach((id) =>
        client.setQueryData(libraryKeys.member(scope, id), {
          tmdbMovieId: id,
          inWatchlist: true,
          isFavorite: id < 3,
          isWatched: false,
          viewedOn: null,
        }),
      );
      client.setQueryData(key, {
        items: ids.map((id) => ({
          tmdbMovieId: id,
          movie: {
            backdropUrl: `https://image.tmdb.org/t/p/w1280/${id}.jpg`,
            posterUrl: null,
          },
        })),
      });
    }
    seed([1, 2, 3, 4, 5, 6], richKey);
    const observer = new QueryObserver(client, {
      queryKey: richKey,
      enabled: false,
    });
    const unsubscribe = pinned ? observer.subscribe(() => {}) : () => {};
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const view = renderHook(() => useAtmosphereArtwork(), { wrapper });
    const original = view.result.current;
    act(() => vi.advanceTimersByTime(30_001));
    expect(view.result.current).toBe(original);
    act(() =>
      seed(
        [1, 2],
        libraryKeys.collection(scope, {
          collection: 'favorites',
          page: '1',
          sort: 'updated',
        }),
      ),
    );
    act(() => vi.advanceTimersByTime(300_001));
    expect(Boolean(client.getQueryData(richKey))).toBe(pinned);
    expect(view.result.current).toBe(original);
    expect(
      new Set(view.result.current.flat().map((item) => item.movieId)).size,
    ).toBe(6);
    // A smaller filtered result, then no-results, and cache removal are not
    // evidence that the account's other memberships/artwork stopped existing.
    act(() =>
      seed(
        [1],
        libraryKeys.collection(scope, {
          collection: 'watchlist',
          page: '1',
          sort: 'updated',
          q: 'one',
        }),
      ),
    );
    act(() => client.removeQueries({ queryKey: richKey, exact: true }));
    act(() => vi.advanceTimersByTime(300_001));
    expect(view.result.current).toBe(original);
    act(() =>
      seed(
        [2],
        libraryKeys.collection(scope, {
          collection: 'watchlist',
          page: '1',
          sort: 'updated',
          genreId: '18',
        }),
      ),
    );
    act(() =>
      client.setQueryData(
        libraryKeys.collection(scope, {
          collection: 'watchlist',
          page: '1',
          sort: 'updated',
          q: 'no-results',
        }),
        { items: [] },
      ),
    );
    act(() =>
      seed(
        [3],
        libraryKeys.collection(scope, {
          collection: 'watchlist',
          page: '2',
          sort: 'updated',
        }),
      ),
    );
    expect(view.result.current).toBe(original);
    unsubscribe();
    view.unmount();
    client.clear();
    expect(vi.getTimerCount()).toBe(0);
  },
);
it('uses no transport, retains the pool through filter/navigation and ordinary Query expiry but retires account scope', () => {
  vi.useFakeTimers();
  const client = new QueryClient();
  const seed = (owner: string, generation: number, first: number) => {
    const scope = { userId: owner, generation };
    const ids = [first, first + 1, first + 2];
    for (const id of ids)
      client.setQueryData(libraryKeys.member(scope, id), {
        tmdbMovieId: id,
        inWatchlist: true,
        isFavorite: false,
        isWatched: false,
        viewedOn: null,
      });
    client.setQueryData(
      libraryKeys.collection(scope, {
        collection: 'watchlist',
        sort: 'updated',
        page: '1',
      }),
      {
        items: ids.map((id) => ({
          tmdbMovieId: id,
          movie: {
            backdropUrl: `https://image.tmdb.org/t/p/w1280/${id}.jpg`,
            posterUrl: null,
          },
        })),
      },
    );
  };
  seed('one', 1, 1);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useAtmosphereArtwork(), { wrapper });
  const original = view.result.current;
  view.rerender();
  expect(view.result.current).toBe(original);
  act(() => {
    void client.resetQueries({
      queryKey: libraryKeys.root({ userId: 'one', generation: 1 }),
    });
  });
  expect(view.result.current).toBe(original);
  seed('two', 2, 20);
  auth.scope = { userId: 'two', generation: 2 };
  view.rerender();
  expect(
    view.result.current
      .flat()
      .map((item) => item.movieId)
      .sort(),
  ).toEqual(['20', '21', '22']);
  act(() => vi.advanceTimersByTime(300_001));
  expect(
    view.result.current
      .flat()
      .map((item) => item.movieId)
      .sort(),
  ).toEqual(['20', '21', '22']);
  auth.scope = { userId: null, generation: 3 };
  view.rerender();
  expect(view.result.current).toEqual([]);
  expect(useLibraryMemberships).toHaveBeenLastCalledWith([]);
  view.unmount();
  client.clear();
  expect(vi.getTimerCount()).toBe(0);
});
