import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import type { RecommendationResponse } from '@frame/contracts';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { authPublished, authRetired } from '../auth/slice';
import { executeRating, type RatingDeps } from '../ratings/queries';
import { ratingsClient, journalClient } from '../ratings/client';
import { executeReview } from '../reviews/queries';
import { executePatch, executeRemoval, libraryKeys } from '../library/queries';
import { createMembershipBatcher } from '../library/batch';
import { libraryClient, LibraryError } from '../library/client';
import { recommendationsClient } from './client';
import { recommendationKeys } from './keys';
import {
  recommendationOptions,
  genrePreferenceOptions,
  executeGenrePreferences,
} from './queries';
vi.mock('./client', () => ({
  recommendationsClient: {
    recommendations: vi.fn(),
    preferences: vi.fn(),
    save: vi.fn(),
  },
}));
vi.mock('../ratings/client', () => ({
  ratingsClient: { save: vi.fn() },
  journalClient: { saveReview: vi.fn() },
}));
vi.mock('../library/client', async (original) => ({
  ...(await original<typeof import('../library/client')>()),
  libraryClient: { patch: vi.fn(), remove: vi.fn() },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'first@example.invalid',
  displayName: 'First',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const movie = (id: number) => ({
  id,
  source: 'tmdb' as const,
  title: `Film ${id}`,
  genreIds: [],
  releaseDate: null,
  posterUrl: null,
  backdropUrl: null,
  overview: null,
  voteAverage: null,
  voteCount: 0,
  externalUrl: `https://www.themoviedb.org/movie/${id}`,
  attribution: {
    provider: 'tmdb' as const,
    sourceUrl: `https://www.themoviedb.org/movie/${id}`,
  },
});
const result: RecommendationResponse = {
  items: [1, 2].map((id) => ({
    movie: movie(id),
    reason: { code: 'GENERIC' },
  })),
  limit: 12,
  mode: 'generic',
  completeness: 'complete',
  nextSourcePage: 1,
};
const clients: QueryClient[] = [];
function setup() {
  const client = makeQueryClient();
  clients.push(client);
  const store = makeAppStore(client);
  store.dispatch(authPublished({ status: 'authenticated', user }));
  const deps: RatingDeps = {
    client,
    scope: { ...store.getState().auth.scope, userId: user.id },
    currentScope: () => store.getState().auth.scope,
    invalidateIdentity: () => {
      store.dispatch(authRetired());
    },
  };
  const key = recommendationKeys.list(deps.scope, 12);
  client.setQueryData(key, result);
  return { client, store, deps, key };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => vi.resetAllMocks());
afterEach(() => clients.splice(0).forEach((client) => client.clear()));
it('uses account/generation/limit keys and approved stale/refetch policies', () => {
  const { deps } = setup();
  expect(recommendationOptions(deps).queryKey).toEqual([
    'private',
    'recommendations',
    user.id,
    deps.scope.generation,
    12,
  ]);
  expect(recommendationOptions(deps).staleTime).toBe(120000);
  expect(recommendationOptions(deps, 24, [12, 1]).queryKey).toEqual(
    recommendationOptions(deps, 24, [1, 12]).queryKey,
  );
  expect(recommendationOptions(deps, 24, [1]).queryKey).not.toEqual(
    recommendationOptions(deps, 24, [2]).queryKey,
  );
  expect(recommendationOptions(deps).refetchOnWindowFocus).toBe(false);
  expect(genrePreferenceOptions(deps).queryKey).toEqual([
    'private',
    'genre-preferences',
    user.id,
    deps.scope.generation,
  ]);
  expect(genrePreferenceOptions(deps).staleTime).toBe(30000);
});
it('saves confirmed preferences and invalidates only this account recommendations without optimistic ranking', async () => {
  const { client, deps, key } = setup();
  const preferences = recommendationKeys.preferences(deps.scope);
  client.setQueryData(preferences, { genreIds: [18] });
  const pending = deferred<{ genreIds: number[] }>();
  vi.mocked(recommendationsClient.save).mockReturnValue(pending.promise);
  const saving = executeGenrePreferences(deps, { genreIds: [878] });
  await vi.waitFor(() => expect(recommendationsClient.save).toHaveBeenCalled());
  expect(client.getQueryData(preferences)).toEqual({ genreIds: [18] });
  expect(client.getQueryData(key)).toEqual(result);
  pending.resolve({ genreIds: [878] });
  await saving;
  expect(client.getQueryData(preferences)).toEqual({ genreIds: [878] });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryData(key)).toEqual(result);
});
it('invalidates recommendations for successful single/bulk Library and Rating writes, suppressing confirmed exclusions', async () => {
  const { client, deps, key } = setup();
  const otherKey = recommendationKeys.list(
    { ...deps.scope, userId: 'other' },
    12,
  );
  client.setQueryData(otherKey, result);
  const variantKey = recommendationKeys.list(deps.scope, 24, [4]);
  client.setQueryData(variantKey, { ...result, limit: 24 });
  const base = {
    tmdbMovieId: 1,
    inWatchlist: false,
    isFavorite: false,
    isWatched: false,
    viewedOn: null,
  };
  client.setQueryData(libraryKeys.member(deps.scope, 1), base);
  vi.mocked(libraryClient.patch).mockResolvedValue({
    ...base,
    isFavorite: true,
  });
  const libraryDeps = { ...deps, batch: createMembershipBatcher() };
  await executePatch(libraryDeps, 1, { isFavorite: true });
  expect(
    client
      .getQueryData<RecommendationResponse>(key)
      ?.items.map((item) => item.movie.id),
  ).toEqual([2]);
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryState(otherKey)?.isInvalidated).toBe(false);
  expect(client.getQueryState(variantKey)?.isInvalidated).toBe(true);
  expect(
    client
      .getQueryData<RecommendationResponse>(variantKey)
      ?.items.map((item) => item.movie.id),
  ).toEqual([2]);
  client.setQueryData(key, result);
  vi.mocked(libraryClient.remove).mockResolvedValue({ removedCount: 1 });
  await executeRemoval(libraryDeps, { collection: 'favorites', scope: 'all' });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  client.setQueryData(key, result);
  vi.mocked(ratingsClient.save).mockResolvedValue({
    tmdbMovieId: 1,
    score: 8,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });
  await executeRating(deps, 1, 8);
  expect(
    client
      .getQueryData<RecommendationResponse>(key)
      ?.items.map((item) => item.movie.id),
  ).toEqual([2]);
  client.setQueryData(key, result);
  vi.mocked(ratingsClient.save).mockResolvedValue(null);
  await executeRating(deps, 1, null);
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});
it('does not invalidate recommendations for Review-only changes or failed writes', async () => {
  const { client, deps, key } = setup();
  vi.mocked(journalClient.saveReview).mockResolvedValue(null);
  await executeReview(deps, 1, null);
  expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  vi.mocked(ratingsClient.save).mockRejectedValue(
    new LibraryError('validation'),
  );
  await expect(executeRating(deps, 1, 8)).rejects.toMatchObject({
    kind: 'validation',
  });
  expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  vi.mocked(recommendationsClient.save).mockRejectedValue(
    new LibraryError('unavailable'),
  );
  await expect(
    executeGenrePreferences(deps, { genreIds: [] }),
  ).rejects.toBeInstanceOf(LibraryError);
  expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});
it('cleans all private recommendation/preference data and rejects late responses on retirement/account change', async () => {
  const { client, store, deps, key } = setup();
  client.setQueryData(recommendationKeys.preferences(deps.scope), {
    genreIds: [18],
  });
  client.setQueryData(recommendationKeys.list(deps.scope, 24, [1, 2]), {
    ...result,
    limit: 24,
  });
  const pending = deferred<RecommendationResponse>();
  vi.mocked(recommendationsClient.recommendations).mockReturnValue(
    pending.promise,
  );
  const reading = client
    .fetchQuery({ ...recommendationOptions(deps), staleTime: 0 })
    .catch(() => undefined);
  await vi.waitFor(() =>
    expect(recommendationsClient.recommendations).toHaveBeenCalled(),
  );
  const signal = vi.mocked(recommendationsClient.recommendations).mock
    .calls[0][2];
  store.dispatch(authRetired());
  expect(signal.aborted).toBe(true);
  expect(client.getQueryCache().findAll({ queryKey: ['private'] })).toEqual([]);
  store.dispatch(
    authPublished({
      status: 'authenticated',
      user: { ...user, id: '22222222-2222-4222-8222-222222222222' },
    }),
  );
  pending.resolve(result);
  await reading;
  expect(client.getQueryData(key)).toBeUndefined();
  const lateSave = deferred<{ genreIds: number[] }>();
  vi.mocked(recommendationsClient.save).mockReturnValue(lateSave.promise);
  const fresh = setup();
  const saving = executeGenrePreferences(fresh.deps, { genreIds: [18] }).catch(
    (error) => error,
  );
  await vi.waitFor(() => expect(recommendationsClient.save).toHaveBeenCalled());
  fresh.store.dispatch(authRetired());
  lateSave.resolve({ genreIds: [18] });
  await saving;
  expect(
    fresh.client.getQueryCache().findAll({ queryKey: ['private'] }),
  ).toEqual([]);
});
it('invalidates current identity only on a current-scope 401', async () => {
  const { client, deps, store } = setup();
  vi.mocked(recommendationsClient.preferences).mockRejectedValue(
    new LibraryError('unauthenticated'),
  );
  await expect(
    client.fetchQuery(genrePreferenceOptions(deps)),
  ).rejects.toBeDefined();
  expect(store.getState().auth.scope.userId).toBeNull();
});

it('includes source windows in account-scoped keys without losing canonical exclusions', () => {
  const { deps } = setup();
  expect(recommendationOptions(deps, 24, [2, 1], 2).queryKey).toEqual(
    recommendationOptions(deps, 24, [1, 2], 2).queryKey,
  );
  expect(recommendationOptions(deps, 24, [1, 2], 2).queryKey).not.toEqual(
    recommendationOptions(deps, 24, [1, 2], 1).queryKey,
  );
  expect(recommendationOptions(deps, 24, [], 3).queryKey.slice(0, 4)).toEqual(
    recommendationKeys.root(deps.scope),
  );
});

it.each(['inWatchlist', 'isFavorite', 'isWatched'] as const)(
  'confirmed %s changes invalidate every owner window, while another account remains fresh',
  async (field) => {
    const { client, deps } = setup();
    const key = recommendationKeys.list(deps.scope, 24, [5, 6], 3);
    const other = recommendationKeys.list(
      { ...deps.scope, userId: 'other' },
      24,
      [5, 6],
      3,
    );
    client.setQueryData(key, { ...result, limit: 24 });
    client.setQueryData(other, { ...result, limit: 24 });
    const member = {
      tmdbMovieId: 1,
      inWatchlist: false,
      isFavorite: false,
      isWatched: false,
      viewedOn: null,
    };
    client.setQueryData(libraryKeys.member(deps.scope, 1), member);
    vi.mocked(libraryClient.patch).mockResolvedValue({
      ...member,
      [field]: true,
    });
    await executePatch({ ...deps, batch: createMembershipBatcher() }, 1, {
      [field]: true,
    });
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(
      client
        .getQueryData<RecommendationResponse>(key)
        ?.items.map((item) => item.movie.id),
    ).toEqual([2]);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  },
);

it('preference persistence cancels an in-flight New Selection and preserves confirmed preferences if the next save fails', async () => {
  const { client, deps } = setup();
  const variant = recommendationOptions(deps, 24, [1], 2);
  const pending = deferred<RecommendationResponse>();
  vi.mocked(recommendationsClient.recommendations).mockReturnValue(
    pending.promise,
  );
  const selection = client.fetchQuery(variant).catch((error) => error);
  await vi.waitFor(() =>
    expect(recommendationsClient.recommendations).toHaveBeenCalled(),
  );
  const signal = vi.mocked(recommendationsClient.recommendations).mock
    .calls[0][2];
  vi.mocked(recommendationsClient.save).mockResolvedValue({ genreIds: [18] });
  await executeGenrePreferences(deps, { genreIds: [18] });
  expect(signal.aborted).toBe(true);
  pending.resolve({ ...result, limit: 24 });
  await selection;
  expect(client.getQueryData(variant.queryKey)).toBeUndefined();
  vi.mocked(recommendationsClient.save).mockRejectedValue(
    new LibraryError('unavailable'),
  );
  await expect(
    executeGenrePreferences(deps, { genreIds: [] }),
  ).rejects.toBeDefined();
  expect(
    client.getQueryData(recommendationKeys.preferences(deps.scope)),
  ).toEqual({ genreIds: [18] });
});
