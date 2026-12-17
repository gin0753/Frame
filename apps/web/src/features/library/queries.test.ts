import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { authPublished, authRetired } from '../auth/slice';
import { createMembershipBatcher } from './batch';
import {
  collectionOptions,
  displayedMembership,
  executePatch,
  executeRemoval,
  libraryKeys,
  membershipOptions,
  pendingPatches,
  type LibraryDependencies,
} from './queries';
import { libraryClient, LibraryError } from './client';

vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  libraryClient: {
    memberships: vi.fn(),
    patch: vi.fn(),
    collection: vi.fn(),
    remove: vi.fn(),
  },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const base = (id: number) => ({
  tmdbMovieId: id,
  inWatchlist: false,
  isFavorite: false,
  isWatched: false,
  viewedOn: null,
});
const query = { collection: 'favorites', page: '1', sort: 'title' } as const;
const empty = { items: [], page: 1, pageSize: 20 as const, total: 0 };
const clients: QueryClient[] = [];
function setup() {
  const client = makeQueryClient();
  clients.push(client);
  const store = makeAppStore(client);
  store.dispatch(authPublished({ status: 'authenticated', user }));
  const deps: LibraryDependencies = {
    client,
    scope: { ...store.getState().auth.scope, userId: user.id },
    currentScope: () => store.getState().auth.scope,
    invalidateIdentity: () => {
      store.dispatch(authRetired());
    },
    batch: createMembershipBatcher(),
  };
  const read = (id: number) => client.fetchQuery(membershipOptions(deps, id));
  const value = (id: number) =>
    client.getQueryData<ReturnType<typeof base>>(
      libraryKeys.member(deps.scope, id),
    );
  const display = (id: number) =>
    displayedMembership(value(id), pendingPatches(deps, id));
  return { deps, client, store, read, value, display };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(libraryClient.memberships).mockImplementation(async (ids) =>
    ids.map(base),
  );
  vi.mocked(libraryClient.collection).mockResolvedValue(empty);
});
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
});

it('locks conflicting local operations and resets active and inactive memberships after bulk removal', async () => {
  const { deps, read, client, value } = setup();
  await read(1);
  await read(2);
  const write = deferred<{ removedCount: number }>();
  vi.mocked(libraryClient.remove).mockReturnValueOnce(write.promise);
  const removing = executeRemoval(deps, {
    collection: 'watchlist',
    scope: 'selected',
    movieIds: [1],
  });
  await vi.waitFor(() => expect(libraryClient.remove).toHaveBeenCalledTimes(1));
  await expect(
    executePatch(deps, 1, { inWatchlist: true }),
  ).rejects.toMatchObject({ kind: 'unavailable' });
  await expect(
    executeRemoval(deps, { collection: 'favorites', scope: 'all' }),
  ).rejects.toMatchObject({ kind: 'unavailable' });
  expect(libraryClient.patch).not.toHaveBeenCalled();
  write.resolve({ removedCount: 1 });
  await expect(removing).resolves.toEqual({ removedCount: 1 });
  expect(value(1)).toBeUndefined();
  expect(value(2)).toBeUndefined();
  expect(
    client.getQueryState(libraryKeys.member(deps.scope, 1))?.isInvalidated,
  ).toBe(false);
  await read(1);
  expect(value(1)?.inWatchlist).toBe(false);
});

it('rejects bulk dispatch while a single-film intent is pending and never replays an ambiguous bulk write', async () => {
  const { deps, read, value } = setup();
  await read(1);
  const patch = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValueOnce(patch.promise);
  const changing = executePatch(deps, 1, { isFavorite: true });
  await expect(
    executeRemoval(deps, { collection: 'watchlist', scope: 'all' }),
  ).rejects.toMatchObject({ kind: 'unavailable' });
  expect(libraryClient.remove).not.toHaveBeenCalled();
  patch.resolve({ ...base(1), isFavorite: true });
  await changing;
  vi.mocked(libraryClient.remove).mockRejectedValueOnce(
    new LibraryError('ambiguous'),
  );
  await expect(
    executeRemoval(deps, { collection: 'watched', scope: 'all' }),
  ).rejects.toMatchObject({ kind: 'ambiguous' });
  expect(libraryClient.remove).toHaveBeenCalledTimes(1);
  expect(value(1)).toBeUndefined();
});

it('cancels late membership reads and never publishes or navigates a bulk result after account retirement', async () => {
  const { deps, read, client, store, value } = setup();
  const late = deferred<ReturnType<typeof base>[]>();
  vi.mocked(libraryClient.memberships).mockReturnValueOnce(late.promise);
  const reading = read(1).catch((error) => error);
  await vi.waitFor(() =>
    expect(libraryClient.memberships).toHaveBeenCalledTimes(1),
  );
  const write = deferred<{ removedCount: number }>();
  vi.mocked(libraryClient.remove).mockReturnValueOnce(write.promise);
  const removing = executeRemoval(deps, {
    collection: 'watchlist',
    scope: 'all',
  }).catch((error) => error);
  await vi.waitFor(() => expect(libraryClient.remove).toHaveBeenCalledTimes(1));
  late.resolve([{ ...base(1), inWatchlist: true }]);
  await reading;
  store.dispatch(authRetired());
  write.resolve({ removedCount: 1 });
  expect(await removing).toMatchObject({ kind: 'unauthenticated' });
  expect(value(1)).toBeUndefined();
  expect(
    client.getQueryCache().findAll({ queryKey: libraryKeys.root(deps.scope) }),
  ).toHaveLength(0);
});

it('uses TanStack deduplication and batches 205 memberships into 100/100/5', async () => {
  const { read } = setup();
  const items = await Promise.all([
    ...Array.from({ length: 205 }, (_, index) => read(index + 1)),
    read(1),
  ]);
  expect(
    vi.mocked(libraryClient.memberships).mock.calls.map(([ids]) => ids.length),
  ).toEqual([100, 100, 5]);
  expect(items[0]).toEqual(base(1));
  expect(items.at(-1)).toEqual(base(1));
});
it('serializes a movie and rolls back only the failed independent patch', async () => {
  const { deps, read, value, display } = setup();
  await read(1);
  const first = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ ...base(1), isFavorite: true });
  const one = executePatch(deps, 1, { inWatchlist: true }).catch((e) => e);
  const two = executePatch(deps, 1, { isFavorite: true });
  expect(display(1)).toMatchObject({ inWatchlist: true, isFavorite: true });
  await vi.waitFor(() => expect(libraryClient.patch).toHaveBeenCalledTimes(1));
  first.reject(new LibraryError('validation'));
  expect(await one).toMatchObject({ kind: 'validation' });
  await two;
  expect(value(1)).toMatchObject({ inWatchlist: false, isFavorite: true });
});
it('revalidates a queued date after a failed watched patch', async () => {
  const { deps, read, display } = setup();
  await read(1);
  const first = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValueOnce(first.promise);
  const watched = executePatch(deps, 1, { isWatched: true }).catch((e) => e);
  const date = executePatch(deps, 1, { viewedOn: '2020-01-01' }).catch(
    (e) => e,
  );
  await vi.waitFor(() => expect(libraryClient.patch).toHaveBeenCalledTimes(1));
  first.reject(new LibraryError('validation'));
  expect(await watched).toMatchObject({ kind: 'validation' });
  expect(await date).toMatchObject({ kind: 'validation' });
  expect(display(1)).toMatchObject({ isWatched: false, viewedOn: null });
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
});
it('allows different movies to mutate concurrently and clears dates on unwatch', async () => {
  const { deps, read, value } = setup();
  await Promise.all([read(1), read(2)]);
  const first = deferred<ReturnType<typeof base>>(),
    second = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const one = executePatch(deps, 1, { isFavorite: true });
  const two = executePatch(deps, 2, { inWatchlist: true });
  await vi.waitFor(() => expect(libraryClient.patch).toHaveBeenCalledTimes(2));
  first.resolve({ ...base(1), isFavorite: true });
  second.resolve({ ...base(2), inWatchlist: true });
  await Promise.all([one, two]);
  expect(value(1)?.isFavorite).toBe(true);
  deps.client.setQueryData(libraryKeys.member(deps.scope, 1), {
    ...base(1),
    isWatched: true,
    viewedOn: '2020-01-01',
  });
  const clear = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValueOnce(clear.promise);
  const clearing = executePatch(deps, 1, { isWatched: false });
  expect(
    displayedMembership(
      deps.client.getQueryData(libraryKeys.member(deps.scope, 1)),
      pendingPatches(deps, 1),
    ),
  ).toMatchObject({ isWatched: false, viewedOn: null });
  clear.resolve(base(1));
  await clearing;
});
it('reconciles ambiguous writes before resuming the scoped queue without retrying PATCH', async () => {
  const { deps, read, value } = setup();
  await read(1);
  const reconcile = deferred<ReturnType<typeof base>[]>();
  vi.mocked(libraryClient.memberships).mockReturnValueOnce(reconcile.promise);
  vi.mocked(libraryClient.patch)
    .mockRejectedValueOnce(new LibraryError('ambiguous'))
    .mockResolvedValueOnce({ ...base(1), inWatchlist: true, isFavorite: true });
  const one = executePatch(deps, 1, { inWatchlist: true }).catch((e) => e);
  const two = executePatch(deps, 1, { isFavorite: true });
  await vi.waitFor(() =>
    expect(libraryClient.memberships).toHaveBeenCalledTimes(2),
  );
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
  reconcile.resolve([{ ...base(1), inWatchlist: true }]);
  expect(await one).toMatchObject({ kind: 'ambiguous' });
  await two;
  expect(value(1)).toMatchObject({ inWatchlist: true, isFavorite: true });
});
it('blocks subsequent writes when ambiguous-commit reconciliation fails', async () => {
  const { deps, read, value } = setup();
  await read(1);
  vi.mocked(libraryClient.memberships).mockRejectedValueOnce(
    new LibraryError('unavailable'),
  );
  vi.mocked(libraryClient.patch).mockRejectedValueOnce(
    new LibraryError('ambiguous'),
  );
  const one = executePatch(deps, 1, { isWatched: true }).catch((e) => e);
  const two = executePatch(deps, 1, { isFavorite: true }).catch((e) => e);
  expect(await one).toMatchObject({ kind: 'ambiguous' });
  expect(await two).toMatchObject({ kind: 'unavailable' });
  expect(value(1)).toBeUndefined();
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
});
it('cancels stale membership reads before a mutation can publish confirmed state', async () => {
  const { deps, read, value, client } = setup();
  await read(1);
  const response = deferred<ReturnType<typeof base>[]>();
  vi.mocked(libraryClient.memberships).mockReturnValueOnce(response.promise);
  const stale = client
    .fetchQuery({ ...membershipOptions(deps, 1), staleTime: 0 })
    .catch((e) => e);
  await vi.waitFor(() =>
    expect(libraryClient.memberships).toHaveBeenCalledTimes(2),
  );
  vi.mocked(libraryClient.patch).mockResolvedValueOnce({
    ...base(1),
    isFavorite: true,
  });
  await executePatch(deps, 1, { isFavorite: true });
  response.resolve([base(1)]);
  await stale;
  expect(value(1)?.isFavorite).toBe(true);
});
it('keeps query errors distinct from empty results and supports explicit retry', async () => {
  const { deps, client } = setup();
  vi.mocked(libraryClient.collection).mockRejectedValueOnce(
    new LibraryError('unavailable', 'CATALOG_UNAVAILABLE'),
  );
  await expect(
    client.fetchQuery(collectionOptions(deps, query)),
  ).rejects.toMatchObject({ code: 'CATALOG_UNAVAILABLE' });
  expect(
    client.getQueryData(libraryKeys.collection(deps.scope, query)),
  ).toBeUndefined();
  expect(await client.fetchQuery(collectionOptions(deps, query))).toEqual(
    empty,
  );
});
it('normalizes collection memberships once and separates filter/page query keys', async () => {
  const { deps, client, value } = setup();
  vi.mocked(libraryClient.collection).mockResolvedValueOnce({
    ...empty,
    items: [
      {
        ...base(1),
        isFavorite: true,
        createdAt: '2020-01-01T00:00:00.000Z',
        updatedAt: '2020-01-01T00:00:00.000Z',
        movie: null,
        catalogStatus: 'unavailable',
      },
    ],
    total: 1,
  });
  const page = await client.fetchQuery(collectionOptions(deps, query));
  expect(value(1)?.isFavorite).toBe(true);
  expect(page.items[0]).not.toHaveProperty('isFavorite');
  expect(
    client.getQueryData(
      libraryKeys.collection(deps.scope, { ...query, page: '2' }),
    ),
  ).toBeUndefined();
  expect(
    client.getQueryData(
      libraryKeys.collection(deps.scope, { ...query, q: 'film' }),
    ),
  ).toBeUndefined();
});
it('ignores collection responses canceled by a newer membership mutation', async () => {
  const { deps, read, value, client } = setup();
  await read(1);
  const response = deferred<typeof empty>();
  vi.mocked(libraryClient.collection).mockReturnValueOnce(response.promise);
  const stale = client
    .fetchQuery(collectionOptions(deps, query))
    .catch((e) => e);
  vi.mocked(libraryClient.patch).mockResolvedValueOnce({
    ...base(1),
    isFavorite: true,
  });
  await executePatch(deps, 1, { isFavorite: true });
  response.resolve(empty);
  await stale;
  expect(value(1)?.isFavorite).toBe(true);
  expect(
    client.getQueryData(libraryKeys.collection(deps.scope, query)),
  ).toBeUndefined();
});
it('clears private queries and rejects old scoped queues without adding Library data to Redux', async () => {
  const { deps, read, value, store, client } = setup();
  await read(1);
  const response = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValueOnce(response.promise);
  const one = executePatch(deps, 1, { inWatchlist: true }).catch((e) => e);
  const two = executePatch(deps, 1, { isFavorite: true }).catch((e) => e);
  await vi.waitFor(() => expect(libraryClient.patch).toHaveBeenCalledTimes(1));
  store.dispatch(authRetired());
  store.dispatch(
    authPublished({
      status: 'authenticated',
      user: { ...user, id: '22222222-2222-4222-8222-222222222222' },
    }),
  );
  expect(value(1)).toBeUndefined();
  expect(
    client.getQueryCache().findAll({ queryKey: libraryKeys.root(deps.scope) }),
  ).toHaveLength(0);
  response.resolve({ ...base(1), inWatchlist: true });
  expect(await one).toMatchObject({ kind: 'unauthenticated' });
  expect(await two).toMatchObject({ kind: 'unauthenticated' });
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
  expect(Object.keys(store.getState())).toEqual([
    'auth',
    'preferences',
    'feedback',
  ]);
  expect(JSON.stringify(store.getState())).not.toContain('inWatchlist');
});
