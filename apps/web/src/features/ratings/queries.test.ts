import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { authPublished, authRetired } from '../auth/slice';
import { LibraryError } from '../library/client';
import { ratingsClient } from './client';
import {
  executeRating,
  movieOptions,
  ratingKeys,
  type RatingDeps,
} from './queries';
vi.mock('./client', () => ({
  ratingsClient: { movie: vi.fn(), history: vi.fn(), save: vi.fn() },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const review = {
  tmdbMovieId: 7,
  body: 'My review',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const rating = {
  tmdbMovieId: 7,
  score: 8,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
function setup() {
  const client = makeQueryClient();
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
  return { client, store, deps };
}
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.restoreAllMocks());
it('updates the rating while preserving review and invalidates history', async () => {
  const { client, deps } = setup();
  client.setQueryData(ratingKeys.movie(deps.scope, 7), {
    rating: null,
    review,
  });
  client.setQueryData(
    ratingKeys.history(deps.scope, { page: '1', sort: 'updated' }),
    { items: [] },
  );
  vi.mocked(ratingsClient.save).mockResolvedValue(rating);
  await executeRating(deps, 7, 8);
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 7))).toEqual({
    rating,
    review,
  });
  expect(
    client.getQueryState(
      ratingKeys.history(deps.scope, { page: '1', sort: 'updated' }),
    )?.isInvalidated,
  ).toBe(true);
  client.clear();
});
it('retains saved state on failure and rejects conflicting writes', async () => {
  const { client, deps } = setup();
  client.setQueryData(ratingKeys.movie(deps.scope, 7), { rating, review });
  const pending = deferred<typeof rating | null>();
  vi.mocked(ratingsClient.save).mockReturnValue(pending.promise);
  const first = executeRating(deps, 7, 9);
  await vi.waitFor(() => expect(ratingsClient.save).toHaveBeenCalled());
  await expect(executeRating(deps, 7, null)).rejects.toMatchObject({
    kind: 'unavailable',
  });
  pending.reject(new LibraryError('ambiguous'));
  await expect(first).rejects.toMatchObject({ kind: 'ambiguous' });
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 7))).toEqual({
    rating,
    review,
  });
  client.clear();
});
it('rejects stale responses after account retirement and never restores private cache', async () => {
  const { client, deps, store } = setup();
  const pending = deferred<typeof rating | null>();
  vi.mocked(ratingsClient.save).mockReturnValue(pending.promise);
  client.setQueryData(ratingKeys.movie(deps.scope, 7), {
    rating: null,
    review,
  });
  const write = executeRating(deps, 7, 8);
  await vi.waitFor(() => expect(ratingsClient.save).toHaveBeenCalled());
  store.dispatch(authRetired());
  pending.resolve(rating);
  await expect(write).rejects.toMatchObject({ kind: 'unauthenticated' });
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 7))).toBeUndefined();
  expect(
    client
      .getMutationCache()
      .findAll({ mutationKey: ratingKeys.root(deps.scope) }),
  ).toHaveLength(0);
  client.clear();
});
it('rejects stale reads after account retirement', async () => {
  const { client, deps, store } = setup();
  const pending = deferred<{
    rating: typeof rating | null;
    review: typeof review | null;
  }>();
  vi.mocked(ratingsClient.movie).mockReturnValue(pending.promise);
  const read = client.fetchQuery(movieOptions(deps, 7));
  await vi.waitFor(() => expect(ratingsClient.movie).toHaveBeenCalled());
  store.dispatch(authRetired());
  pending.resolve({ rating, review });
  await expect(read).rejects.toBeDefined();
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 7))).toBeUndefined();
  client.clear();
});
