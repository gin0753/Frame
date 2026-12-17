import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { authPublished, authRetired } from '../auth/slice';
import { journalClient, ratingsClient } from '../ratings/client';
import {
  executeRating,
  movieOptions,
  ratingKeys,
  type RatingDeps,
} from '../ratings/queries';
import {
  executeReview,
  reviewHistoryKey,
  reviewHistoryOptions,
} from './queries';
vi.mock('../ratings/client', () => ({
  journalClient: { saveReview: vi.fn(), reviews: vi.fn() },
  ratingsClient: { movie: vi.fn(), save: vi.fn() },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'review@example.invalid',
  displayName: 'Review',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const review = {
  tmdbMovieId: 7,
  body: 'A reflection\nSecond line',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const rating = {
  tmdbMovieId: 7,
  score: 8,
  createdAt: review.createdAt,
  updatedAt: review.updatedAt,
};
const history = { page: '1', sort: 'updated' } as const;
function setup() {
  const client = makeQueryClient(),
    store = makeAppStore(client);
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
it('preserves Rating on Review upsert and delete, invalidates only the relevant histories', async () => {
  const { client, deps } = setup();
  client.setQueryData(ratingKeys.movie(deps.scope, 7), {
    rating,
    review: null,
  });
  client.setQueryData(reviewHistoryKey(deps, history), { items: [] });
  vi.mocked(journalClient.saveReview).mockResolvedValue(review);
  await executeReview(deps, 7, review.body);
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 7))).toEqual({
    rating,
    review,
  });
  expect(
    client.getQueryState(reviewHistoryKey(deps, history))?.isInvalidated,
  ).toBe(true);
  vi.mocked(journalClient.saveReview).mockResolvedValue(null);
  await executeReview(deps, 7, null);
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 7))).toEqual({
    rating,
    review: null,
  });
  client.clear();
});
it('Rating writes invalidate the optional score in Reviews History', async () => {
  const { client, deps } = setup();
  client.setQueryData(reviewHistoryKey(deps, history), {
    items: [{ ...review, rating: null }],
  });
  vi.mocked(ratingsClient.save).mockResolvedValue(rating);
  await executeRating(deps, 7, 8);
  expect(
    client.getQueryState(reviewHistoryKey(deps, history))?.isInvalidated,
  ).toBe(true);
  client.clear();
});
it('shares and deduplicates the complete Journal query without seeding a partial aggregate', async () => {
  const { client, deps } = setup();
  vi.mocked(ratingsClient.movie).mockResolvedValue({ rating, review });
  const [one, two] = await Promise.all([
    client.fetchQuery(movieOptions(deps, 7)),
    client.fetchQuery(movieOptions(deps, 7)),
  ]);
  expect(one).toEqual(two);
  expect(ratingsClient.movie).toHaveBeenCalledTimes(1);
  expect(client.getQueryCache().getAll()).toHaveLength(1);
  await executeReview(deps, 8, 'Independent review');
  expect(client.getQueryData(ratingKeys.movie(deps.scope, 8))).toBeUndefined();
  client.clear();
});
it('rejects competing Rating/Review writes and removes retired pending mutations', async () => {
  const { client, deps, store } = setup();
  let resolve!: (value: typeof review) => void;
  vi.mocked(journalClient.saveReview).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const write = executeReview(deps, 7, review.body);
  await vi.waitFor(() => expect(journalClient.saveReview).toHaveBeenCalled());
  await expect(executeReview(deps, 7, null)).rejects.toMatchObject({
    kind: 'unavailable',
  });
  await expect(executeRating(deps, 7, 9)).rejects.toMatchObject({
    kind: 'unavailable',
  });
  store.dispatch(authRetired());
  resolve(review);
  await expect(write).rejects.toMatchObject({ kind: 'unauthenticated' });
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  client.clear();
});
it('rejects retired history reads and keeps a replacement account isolated', async () => {
  const { client, deps, store } = setup();
  let resolve!: (
    value: Awaited<ReturnType<typeof journalClient.reviews>>,
  ) => void;
  vi.mocked(journalClient.reviews).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const read = client.fetchQuery(reviewHistoryOptions(deps, history));
  store.dispatch(authRetired());
  store.dispatch(
    authPublished({
      status: 'authenticated',
      user: { ...user, id: '22222222-2222-4222-8222-222222222222' },
    }),
  );
  resolve({ items: [], page: 1, pageSize: 20, totalPages: 0, totalResults: 0 });
  await expect(read).rejects.toBeDefined();
  expect(client.getQueryData(reviewHistoryKey(deps, history))).toBeUndefined();
  await expect(executeReview(deps, 7, 'obsolete')).rejects.toMatchObject({
    kind: 'unauthenticated',
  });
  client.clear();
});
