import { expect, it, vi } from 'vitest';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { authPublished, authRetired } from '../auth/slice';
import { communityClient, CommunityError } from './client';
import { communityOptions, communityKeys } from './queries';
import type { RatingDeps } from '../ratings/queries';
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  communityClient: { list: vi.fn() },
}));

it('cancels and removes viewer caches on retirement and rejects late publication into the next identity', async () => {
  const client = makeQueryClient(),
    store = makeAppStore(client);
  store.dispatch(
    authPublished({
      status: 'authenticated',
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'private@example.invalid',
        displayName: 'Private',
        avatarUrl: null,
        authentication: { providers: ['password'], canChangePassword: true },
      },
    }),
  );
  const scope = store.getState().auth.scope;
  const deps: RatingDeps = {
    client,
    scope: { userId: scope.userId!, generation: scope.generation },
    currentScope: () => store.getState().auth.scope,
    invalidateIdentity: vi.fn(),
  };
  let resolve!: (
    value: Awaited<ReturnType<typeof communityClient.list>>,
  ) => void;
  vi.mocked(communityClient.list).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  client.setQueryData(communityKeys.identity(deps.scope), {
    communityDisplayName: 'Old public name',
  });
  client.setQueryData(communityKeys.replies(deps.scope, 550, 'old-thread'), {
    pages: [{ items: [{ body: 'Retired account reply' }] }],
    pageParams: [0],
  });
  const request = client
    .fetchInfiniteQuery(communityOptions(deps, 550, 'top'))
    .catch(() => null);
  await vi.waitFor(() => expect(communityClient.list).toHaveBeenCalled());
  store.dispatch(authRetired());
  resolve({
    items: [],
    viewerReview: null,
    average: null,
    reviewCount: 0,
    threadCount: 0,
    offset: 0,
    limit: 10,
  });
  await request;
  expect(
    client.getQueriesData({ queryKey: communityKeys.root(deps.scope) }),
  ).toEqual([]);
  client.clear();
});
it('rechecks a current viewer after a server-side account mismatch', async () => {
  const client = makeQueryClient();
  const scope = {
    userId: '11111111-1111-4111-8111-111111111111',
    generation: 1,
  };
  const invalidateIdentity = vi.fn();
  vi.mocked(communityClient.list).mockRejectedValue(new CommunityError(401));
  await expect(
    client.fetchInfiniteQuery(
      communityOptions(
        { client, scope, currentScope: () => scope, invalidateIdentity },
        550,
        'top',
      ),
    ),
  ).rejects.toBeInstanceOf(CommunityError);
  expect(invalidateIdentity).toHaveBeenCalledWith(scope);
  client.clear();
});
