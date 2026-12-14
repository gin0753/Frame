import { act, renderHook, waitFor } from '@testing-library/react';
import { useQueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useAppStore } from '@/state/hooks';
import { AuthProvider, useAuth } from '../auth/provider';
import { authClient } from '../auth/client';
import { LibraryProvider, useMembershipBatcher } from './provider';
import { libraryClient, LibraryError } from './client';
import {
  executePatch,
  executeRemoval,
  libraryKeys,
  type LibraryDependencies,
} from './queries';
import type { Membership } from './batch';
import { useAtmosphereArtwork } from './use-atmosphere-artwork';

vi.mock('../auth/client', async (original) => ({
  ...(await original<typeof import('../auth/client')>()),
  authClient: { me: vi.fn() },
}));
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  libraryClient: { memberships: vi.fn(), patch: vi.fn(), remove: vi.fn() },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const server = new Map<number, Membership>();
beforeEach(() => {
  vi.resetAllMocks();
  server.clear();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(libraryClient.memberships).mockImplementation(async (ids) =>
    ids.map((id) => ({ ...server.get(id)! })),
  );
  vi.mocked(libraryClient.patch).mockImplementation(async (id, patch) => {
    const value = { ...server.get(id)!, ...patch };
    if (!value.isWatched) value.viewedOn = null;
    server.set(id, value);
    return value;
  });
  vi.mocked(libraryClient.remove).mockImplementation(async (input) => {
    const flag = {
      watchlist: 'inWatchlist',
      favorites: 'isFavorite',
      watched: 'isWatched',
    }[input.collection] as 'inWatchlist' | 'isFavorite' | 'isWatched';
    let removedCount = 0;
    for (const [id, value] of server) {
      if (input.scope === 'selected' && !input.movieIds.includes(id)) continue;
      if (value[flag]) removedCount++;
      server.set(id, {
        ...value,
        [flag]: false,
        ...(flag === 'isWatched' ? { viewedOn: null } : {}),
      });
    }
    return { removedCount };
  });
});
afterEach(() => vi.useRealTimers());
function wrapper({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <LibraryProvider>{children}</LibraryProvider>
    </AuthProvider>
  );
}
async function setup() {
  const view = renderHook(
    () => {
      const auth = useAuth(),
        store = useAppStore(),
        client = useQueryClient(),
        batch = useMembershipBatcher();
      const rows = useAtmosphereArtwork();
      const deps: LibraryDependencies = {
        client,
        batch,
        scope: {
          userId: auth.scope.userId ?? '',
          generation: auth.scope.generation,
        },
        currentScope: () => store.getState().auth.scope,
        invalidateIdentity: auth.invalidate,
      };
      return { rows, deps, auth };
    },
    { wrapper },
  );
  await waitFor(() =>
    expect(view.result.current.auth.state.status).toBe('authenticated'),
  );
  const deps = view.result.current.deps;
  act(() => {
    for (const id of [1, 2, 3, 4, 5, 6]) {
      const value = {
        tmdbMovieId: id,
        inWatchlist: true,
        isFavorite: id === 1,
        isWatched: false,
        viewedOn: null,
      };
      server.set(id, value);
      deps.client.setQueryData(libraryKeys.member(deps.scope, id), value);
    }
    deps.client.setQueryData(
      libraryKeys.collection(deps.scope, {
        collection: 'watchlist',
        page: '1',
        sort: 'updated',
      }),
      {
        items: [...server.keys()].map((id) => ({
          tmdbMovieId: id,
          movie: {
            backdropUrl: `https://image.tmdb.org/t/p/w1280/${id}.jpg`,
            posterUrl: null,
          },
        })),
      },
    );
  });
  await waitFor(() => expect(ids(view.result.current.rows)).toHaveLength(6));
  return { view, deps };
}
function ids(rows: ReturnType<typeof useAtmosphereArtwork>) {
  return [...new Set(rows.flat().map((item) => Number(item.movieId)))].sort(
    (a, b) => a - b,
  );
}

it('reconciles a successful whole clear to the overlapping Favorite through canonical batched memberships', async () => {
  const { view, deps } = await setup();
  await act(async () => {
    await executeRemoval(deps, { collection: 'watchlist', scope: 'all' });
  });
  expect(ids(view.result.current.rows)).toEqual([1]);
  expect(libraryClient.memberships).toHaveBeenCalledTimes(1);
  expect(vi.mocked(libraryClient.memberships).mock.calls[0][0].sort()).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
  expect(
    deps.client.getQueryData(libraryKeys.member(deps.scope, 1)),
  ).toMatchObject({ inWatchlist: false, isFavorite: true });
  view.unmount();
  deps.client.clear();
});

it('reconciles Remove Selected while preserving unaffected films and surviving row positions', async () => {
  const { view, deps } = await setup();
  const before = view.result.current.rows;
  const removed = before.map((row) =>
    Number(row.find((item) => item.movieId !== '1')!.movieId),
  );
  await act(async () => {
    await executeRemoval(deps, {
      collection: 'watchlist',
      scope: 'selected',
      movieIds: removed,
    });
  });
  expect(ids(view.result.current.rows)).toEqual(
    [1, 2, 3, 4, 5, 6].filter((id) => !removed.includes(id)),
  );
  before.forEach((row, r) => {
    for (const survivor of row.filter(
      (item) => !removed.includes(Number(item.movieId)),
    ))
      expect(
        view.result.current.rows[r].some(
          (item) => item.movieId === survivor.movieId,
        ),
      ).toBe(true);
  });
  view.unmount();
  deps.client.clear();
});

it('uses confirmed PATCH membership to retain overlap, then retire the final membership', async () => {
  const { view, deps } = await setup();
  const before = view.result.current.rows;
  await act(async () => {
    await executePatch(deps, 1, { inWatchlist: false });
  });
  expect(view.result.current.rows).toBe(before);
  await act(async () => {
    await executePatch(deps, 1, { isFavorite: false });
  });
  expect(ids(view.result.current.rows)).toEqual([2, 3, 4, 5, 6]);
  await act(async () => {
    await executePatch(deps, 6, { inWatchlist: false });
  });
  expect(ids(view.result.current.rows)).toEqual([2, 3, 4, 5]);
  expect(libraryClient.memberships).not.toHaveBeenCalled();
  view.unmount();
  deps.client.clear();
});

it('preserves valid artwork after failed single/bulk writes and failed membership reconciliation', async () => {
  const { view, deps } = await setup();
  const before = view.result.current.rows;
  vi.mocked(libraryClient.patch).mockRejectedValueOnce(
    new LibraryError('validation'),
  );
  await act(async () => {
    await expect(
      executePatch(deps, 2, { inWatchlist: false }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });
  expect(view.result.current.rows).toBe(before);
  vi.mocked(libraryClient.remove).mockRejectedValueOnce(
    new LibraryError('ambiguous'),
  );
  vi.mocked(libraryClient.memberships).mockRejectedValueOnce(
    new LibraryError('unavailable'),
  );
  await act(async () => {
    await expect(
      executeRemoval(deps, { collection: 'watchlist', scope: 'all' }),
    ).rejects.toMatchObject({ kind: 'ambiguous' });
  });
  expect(view.result.current.rows).toBe(before);
  await act(async () => {
    await deps.client.refetchQueries({
      queryKey: libraryKeys.root(deps.scope),
      type: 'active',
    });
  });
  expect(view.result.current.rows).toBe(before);
  view.unmount();
  deps.client.clear();
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
it('keeps pending and cancelled reads unknown instead of inferring removals from them', async () => {
  const { view, deps } = await setup();
  const before = view.result.current.rows;
  const write = deferred<{ removedCount: number }>(),
    reading = deferred<Membership[]>();
  vi.mocked(libraryClient.remove).mockReturnValueOnce(write.promise);
  vi.mocked(libraryClient.memberships).mockReturnValueOnce(reading.promise);
  let changing!: ReturnType<typeof executeRemoval>;
  act(() => {
    changing = executeRemoval(deps, { collection: 'watchlist', scope: 'all' });
  });
  const failed = changing.catch((error) => error);
  await waitFor(() => expect(libraryClient.remove).toHaveBeenCalledTimes(1));
  expect(view.result.current.rows).toBe(before);
  act(() => write.reject(new LibraryError('ambiguous')));
  await waitFor(() =>
    expect(libraryClient.memberships).toHaveBeenCalledTimes(1),
  );
  expect(view.result.current.rows).toBe(before);
  await act(async () => {
    await deps.client.cancelQueries({ queryKey: libraryKeys.root(deps.scope) });
  });
  await act(async () => {
    reading.resolve(
      [...server.values()].map((value) => ({
        ...value,
        inWatchlist: false,
        isFavorite: false,
      })),
    );
    await failed;
  });
  expect(view.result.current.rows).toBe(before);
  view.unmount();
  deps.client.clear();
});

it('retires all artwork and pool observers on account change without requesting old film IDs for the next account', async () => {
  const { view, deps } = await setup();
  vi.mocked(authClient.me).mockResolvedValue({
    user: { ...user, id: '22222222-2222-4222-8222-222222222222' },
  });
  await act(async () => {
    await view.result.current.auth.revalidate();
  });
  expect(view.result.current.rows).toEqual([]);
  expect(
    deps.client
      .getQueryCache()
      .findAll({ queryKey: libraryKeys.root(deps.scope) }),
  ).toHaveLength(0);
  expect(libraryClient.memberships).not.toHaveBeenCalled();
  view.unmount();
  deps.client.clear();
});
