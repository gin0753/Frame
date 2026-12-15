import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useLayoutEffect } from 'react';
import { AuthProvider, useAuth } from '../auth/provider';
import { authClient, AuthError } from '../auth/client';
import {
  LibraryProvider,
  useLibraryMembership,
  useLibraryMemberships,
  useLibraryCollection,
} from './provider';
import { libraryClient, LibraryError } from './client';

vi.mock('../auth/client', async (original) => ({
  ...(await original<typeof import('../auth/client')>()),
  authClient: {
    me: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    changePassword: vi.fn(),
  },
}));
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  libraryClient: { memberships: vi.fn(), patch: vi.fn(), collection: vi.fn() },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const other = {
  ...user,
  id: '22222222-2222-4222-8222-222222222222',
  displayName: 'B',
};
const base = (id: number) => ({
  tmdbMovieId: id,
  inWatchlist: false,
  isFavorite: false,
  isWatched: false,
  viewedOn: null,
});
const input = { email: user.email, password: 'synthetic password' };
const query = { collection: 'favorites', page: '1', sort: 'title' } as const;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
let auth: ReturnType<typeof useAuth>;
let single: ReturnType<typeof useLibraryMembership>;
let batch: ReturnType<typeof useLibraryMemberships>;
let collection: ReturnType<typeof useLibraryCollection>;
function AuthCapture() {
  const value = useAuth();
  useLayoutEffect(() => {
    auth = value;
  });
  return null;
}
function Single() {
  const value = useLibraryMembership(1);
  useLayoutEffect(() => {
    single = value;
  });
  return <div data-testid="single">{JSON.stringify(value)}</div>;
}
function Batch() {
  const value = useLibraryMemberships([1, 2]);
  useLayoutEffect(() => {
    batch = value;
  });
  return <div data-testid="batch">{JSON.stringify(value.items)}</div>;
}
function Collection() {
  const value = useLibraryCollection(query);
  useLayoutEffect(() => {
    collection = value;
  });
  return <div>{value.status}</div>;
}
function mount(withCollection = false) {
  return render(
    <AuthProvider>
      <LibraryProvider>
        <AuthCapture />
        <Single />
        <Batch />
        {withCollection && <Collection />}
      </LibraryProvider>
    </AuthProvider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.login).mockResolvedValue({ user });
  vi.mocked(authClient.logout).mockResolvedValue(undefined);
  vi.mocked(libraryClient.memberships).mockImplementation(async (ids) =>
    ids.map(base),
  );
  vi.mocked(libraryClient.collection).mockResolvedValue({
    items: [],
    page: 1,
    pageSize: 20,
    total: 0,
  });
});

it('keeps authentication initialization private and shares normalized optimistic state across consumers', async () => {
  const initial = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me).mockReturnValueOnce(initial.promise);
  mount();
  expect(libraryClient.memberships).not.toHaveBeenCalled();
  await act(async () => initial.resolve({ user }));
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(
    vi.mocked(libraryClient.memberships).mock.calls.flatMap(([ids]) => ids),
  ).toEqual([1, 2]);
  const response = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValue(response.promise);
  let mutation!: Promise<void>;
  act(() => {
    mutation = single.mutate({ isFavorite: true });
  });
  await waitFor(() => expect(single.status).toBe('pending'));
  expect(batch.items[0].value?.isFavorite).toBe(true);
  await act(async () => {
    response.resolve({ ...base(1), isFavorite: true });
    await mutation;
  });
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(screen.getByTestId('batch').textContent).toContain(
    '"isFavorite":true',
  );
});

it('hides private membership during an unverified outage and reloads it after recovery', async () => {
  mount();
  await waitFor(() => expect(single.status).toBe('confirmed'));
  const old = single;
  vi.mocked(authClient.me).mockRejectedValueOnce(new AuthError('unavailable'));
  await act(async () => auth.revalidate());
  expect(auth.state.status).toBe('unavailable');
  expect(auth.scope.userId).toBeNull();
  expect(single.value).toBeUndefined();
  expect(single.available).toBe(false);
  await expect(old.mutate({ isFavorite: true })).rejects.toMatchObject({
    kind: 'unauthenticated',
  });
  expect(libraryClient.patch).not.toHaveBeenCalled();
  await act(async () => auth.revalidate());
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(auth.scope.userId).toBe(user.id);
});

it('retires queued intents synchronously on switching accounts and rejects stale consumer callbacks', async () => {
  mount();
  await waitFor(() => expect(single.status).toBe('confirmed'));
  const pending = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValue(pending.promise);
  const old = single;
  let first!: Promise<unknown>, second!: Promise<unknown>;
  act(() => {
    first = old.mutate({ inWatchlist: true }).catch((e) => e);
    second = old.mutate({ isFavorite: true }).catch((e) => e);
  });
  await waitFor(() => expect(libraryClient.patch).toHaveBeenCalledTimes(1));
  vi.mocked(authClient.login).mockResolvedValueOnce({ user: other });
  await act(async () => {
    await auth.login(input);
  });
  await expect(old.mutate({ isFavorite: true })).rejects.toMatchObject({
    kind: 'unauthenticated',
  });
  await act(async () => pending.resolve({ ...base(1), inWatchlist: true }));
  expect(await first).toMatchObject({ kind: 'unauthenticated' });
  expect(await second).toMatchObject({ kind: 'unauthenticated' });
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(single.value?.inWatchlist).toBe(false);
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
  expect(vi.mocked(libraryClient.patch).mock.calls[0][2]).toBe(user.id);
  expect(vi.mocked(libraryClient.memberships).mock.calls.at(-1)?.[1]).toBe(
    other.id,
  );
});

it('discards delayed reads after logout and same-account re-login', async () => {
  const delayed = deferred<ReturnType<typeof base>[]>();
  vi.mocked(libraryClient.memberships).mockReturnValueOnce(delayed.promise);
  mount();
  await waitFor(() => expect(single.status).toBe('loading'));
  await act(async () => {
    await auth.logout();
  });
  expect(single.available).toBe(false);
  await act(async () => {
    await auth.login(input);
  });
  await waitFor(() => expect(single.status).toBe('confirmed'));
  await act(async () => delayed.resolve([{ ...base(1), isFavorite: true }]));
  expect(single.value?.isFavorite).toBe(false);
  expect(vi.mocked(libraryClient.memberships).mock.calls[0][2].aborted).toBe(
    true,
  );
});

it('cleans state and revalidates identity failures without replaying queued mutations', async () => {
  mount();
  await waitFor(() => expect(single.status).toBe('confirmed'));
  const pending = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValueOnce(pending.promise);
  vi.mocked(authClient.me).mockResolvedValueOnce({ user: other });
  let one!: Promise<unknown>, two!: Promise<unknown>;
  act(() => {
    one = single.mutate({ isFavorite: true }).catch((e) => e);
    two = single.mutate({ inWatchlist: true }).catch((e) => e);
  });
  await waitFor(() => expect(libraryClient.patch).toHaveBeenCalledTimes(1));
  await act(async () =>
    pending.reject(new LibraryError('unauthenticated', 'UNAUTHENTICATED')),
  );
  expect(await one).toMatchObject({ kind: 'unauthenticated' });
  expect(await two).toMatchObject({ kind: 'unauthenticated' });
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(single.value?.isFavorite).toBe(false);
  expect(authClient.me).toHaveBeenCalledTimes(2);
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
});

it('clears state on confirmed session expiry', async () => {
  mount();
  await waitFor(() => expect(single.status).toBe('confirmed'));
  vi.mocked(authClient.me).mockRejectedValueOnce(
    new AuthError('unauthenticated'),
  );
  await act(async () => {
    await auth.revalidate();
  });
  expect(single.available).toBe(false);
  expect(single.value).toBeUndefined();
});

it('returns metadata errors and retry separately from empty results, then refreshes invalidated queries', async () => {
  vi.mocked(libraryClient.collection).mockRejectedValueOnce(
    new LibraryError('unavailable', 'CATALOG_UNAVAILABLE'),
  );
  mount(true);
  await waitFor(() => expect(collection.status).toBe('error'));
  expect(collection.error?.code).toBe('CATALOG_UNAVAILABLE');
  expect(collection.data).toBeUndefined();
  await act(async () => {
    await collection.retry();
  });
  await waitFor(() => expect(collection.status).toBe('confirmed'));
  expect(collection.data?.total).toBe(0);
  vi.mocked(libraryClient.patch).mockResolvedValueOnce({
    ...base(1),
    isFavorite: true,
  });
  await act(async () => {
    await single.mutate({ isFavorite: true });
  });
  await waitFor(() =>
    expect(libraryClient.collection).toHaveBeenCalledTimes(3),
  );
  await waitFor(() => expect(collection.stale).toBe(false));
});

it('same-account local re-login retires the generation even when the user ID is unchanged', async () => {
  mount();
  await waitFor(() => expect(single.status).toBe('confirmed'));
  const old = single;
  const login = deferred<{ user: typeof user }>();
  vi.mocked(authClient.login).mockReturnValueOnce(login.promise);
  let operation!: Promise<void>;
  act(() => {
    operation = auth.login(input);
  });
  expect(single.available).toBe(false);
  await expect(old.mutate({ isFavorite: true })).rejects.toMatchObject({
    kind: 'unauthenticated',
  });
  await act(async () => {
    login.resolve({ user });
    await operation;
  });
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(
    vi
      .mocked(libraryClient.memberships)
      .mock.calls.filter(([ids]) => ids.includes(1)),
  ).toHaveLength(2);
});

it('shares canonical optimistic memberships with collection consumers without keeping separate flags', async () => {
  vi.mocked(libraryClient.memberships).mockImplementation(async (ids) =>
    ids.map((id) => ({ ...base(id), isFavorite: id === 1 })),
  );
  vi.mocked(libraryClient.collection).mockResolvedValue({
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
    page: 1,
    pageSize: 20,
    total: 1,
  });
  mount(true);
  await waitFor(() =>
    expect(collection.data?.items[0].membership.value?.isFavorite).toBe(true),
  );
  const response = deferred<ReturnType<typeof base>>();
  vi.mocked(libraryClient.patch).mockReturnValueOnce(response.promise);
  let mutation!: Promise<void>;
  act(() => {
    mutation = single.mutate({ inWatchlist: true });
  });
  await waitFor(() =>
    expect(collection.data?.items[0].membership.value?.inWatchlist).toBe(true),
  );
  expect(single.value?.inWatchlist).toBe(true);
  expect(collection.data?.items[0]).not.toHaveProperty('inWatchlist');
  await act(async () => {
    response.resolve({ ...base(1), isFavorite: true, inWatchlist: true });
    await mutation;
  });
  await waitFor(() => expect(collection.stale).toBe(false));
  expect(collection.data?.items[0].membership.value?.inWatchlist).toBe(true);
});

it('recovers a failed optimistic operation through a safe GET without replaying the PATCH', async () => {
  mount();
  await waitFor(() => expect(single.status).toBe('confirmed'));
  vi.mocked(libraryClient.patch).mockRejectedValueOnce(
    new LibraryError('validation'),
  );
  await act(async () => {
    await single.mutate({ isFavorite: true }).catch(() => {});
  });
  await waitFor(() => expect(single.status).toBe('error'));
  expect(single.value?.isFavorite).toBe(false);
  await act(async () => {
    await single.retry();
  });
  await waitFor(() => expect(single.status).toBe('confirmed'));
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
});
