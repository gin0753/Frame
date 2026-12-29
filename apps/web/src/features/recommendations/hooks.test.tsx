import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PropsWithChildren } from 'react';
import type { RecommendationResponse } from '@frame/contracts';
import type { RatingDeps } from '../ratings/queries';
import { useRecommendations } from './hooks';
import { recommendationKeys } from './keys';
import { recommendationsClient } from './client';

let deps: RatingDeps;
vi.mock('../ratings/hooks', () => ({ useJournalDeps: () => deps }));
vi.mock('./client', () => ({
  recommendationsClient: { recommendations: vi.fn() },
}));
let client: QueryClient;
const initial: RecommendationResponse = {
  items: [],
  limit: 24,
  mode: 'generic',
  completeness: 'complete',
  nextSourcePage: 1,
};
// The hook receives validated transport data; only IDs matter to this lifecycle test.
const selection = (id: number): RecommendationResponse => ({
  ...initial,
  items: [
    {
      movie: {
        id,
        source: 'tmdb',
        title: `Film ${id}`,
        genreIds: [],
        releaseDate: null,
        posterUrl: null,
        backdropUrl: null,
        voteAverage: null,
        voteCount: 0,
        overview: null,
        externalUrl: `https://www.themoviedb.org/movie/${id}`,
        attribution: {
          provider: 'tmdb',
          sourceUrl: `https://www.themoviedb.org/movie/${id}`,
        },
      },
      reason: { code: 'GENERIC' },
    },
  ],
});
beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  deps = {
    client,
    scope: { userId: 'owner', generation: 1 },
    currentScope: () => deps.scope,
    invalidateIdentity: vi.fn(),
  };
  client.setQueryData(recommendationKeys.list(deps.scope, 24), selection(1));
});
afterEach(() => client.clear());
function view() {
  return renderHook(({ ids, page }) => useRecommendations(24, ids, page), {
    initialProps: { ids: [] as number[], page: 1 },
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}
it('retains the observed selection until commit and removes obsolete selection cache variants', async () => {
  const hook = view();
  vi.mocked(recommendationsClient.recommendations).mockResolvedValue(
    selection(25),
  );
  await act(async () => {
    await hook.result.current.requestSelection(
      [1],
      new AbortController().signal,
    );
  });
  expect(hook.result.current.data?.items[0].movie.id).toBe(1);
  hook.rerender({ ids: [1], page: 1 });
  await waitFor(() =>
    expect(hook.result.current.data?.items[0].movie.id).toBe(25),
  );
  expect(recommendationsClient.recommendations).toHaveBeenCalledTimes(1);
  vi.mocked(recommendationsClient.recommendations).mockResolvedValue(
    selection(49),
  );
  await act(async () => {
    await hook.result.current.requestSelection(
      [1, 25],
      new AbortController().signal,
    );
  });
  hook.rerender({ ids: [1, 25], page: 1 });
  await waitFor(() =>
    expect(
      client.getQueryData(recommendationKeys.list(deps.scope, 24, [1])),
    ).toBeUndefined(),
  );
  hook.unmount();
  await waitFor(() =>
    expect(
      client.getQueryData(recommendationKeys.list(deps.scope, 24, [1, 25])),
    ).toBeUndefined(),
  );
});
it('removes failed/empty attempts while retaining usable data', async () => {
  const hook = view();
  vi.mocked(recommendationsClient.recommendations).mockRejectedValueOnce(
    new Error('unavailable'),
  );
  await expect(
    hook.result.current.requestSelection([1], new AbortController().signal),
  ).rejects.toBeDefined();
  expect(hook.result.current.data?.items[0].movie.id).toBe(1);
  expect(
    client.getQueryData(recommendationKeys.list(deps.scope, 24, [1])),
  ).toBeUndefined();
  vi.mocked(recommendationsClient.recommendations).mockResolvedValue(initial);
  expect(
    (
      await hook.result.current.requestSelection(
        [1],
        new AbortController().signal,
      )
    ).items,
  ).toEqual([]);
  expect(
    client.getQueryData(recommendationKeys.list(deps.scope, 24, [1])),
  ).toBeUndefined();
});
it('cancels an abandoned attempt and rejects publication after identity retirement', async () => {
  const hook = view();
  let finish!: (value: RecommendationResponse) => void;
  vi.mocked(recommendationsClient.recommendations).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const controller = new AbortController();
  const reading = hook.result.current
    .requestSelection([1], controller.signal)
    .catch((error) => error);
  await waitFor(() =>
    expect(recommendationsClient.recommendations).toHaveBeenCalled(),
  );
  const transportSignal = vi.mocked(recommendationsClient.recommendations).mock
    .calls[0][2];
  controller.abort();
  await reading;
  expect(transportSignal.aborted).toBe(true);
  deps = { ...deps, scope: { userId: 'another', generation: 2 } };
  finish(selection(25));
  await waitFor(() =>
    expect(
      client.getQueryData(
        recommendationKeys.list({ userId: 'owner', generation: 1 }, 24, [1]),
      ),
    ).toBeUndefined(),
  );
  expect(deps.invalidateIdentity).not.toHaveBeenCalled();
});

it('retains the displayed window during a later-page read and retires that scoped variant on teardown', async () => {
  const hook = view();
  vi.mocked(recommendationsClient.recommendations).mockResolvedValue({
    ...selection(25),
    nextSourcePage: 2,
  });
  await act(async () => {
    await hook.result.current.requestSelection(
      [1],
      new AbortController().signal,
      2,
    );
  });
  expect(hook.result.current.data?.items[0].movie.id).toBe(1);
  const key = recommendationKeys.list(deps.scope, 24, [1], 2);
  expect(client.getQueryData(key)).toBeDefined();
  hook.rerender({ ids: [1], page: 2 });
  await waitFor(() =>
    expect(hook.result.current.data?.items[0].movie.id).toBe(25),
  );
  expect(recommendationsClient.recommendations).toHaveBeenCalledTimes(1);
  hook.unmount();
  await waitFor(() => expect(client.getQueryData(key)).toBeUndefined());
});
