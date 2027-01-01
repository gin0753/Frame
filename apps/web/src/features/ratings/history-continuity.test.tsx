import type { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { makeQueryClient } from '@/state/store';
import { useRatingsHistory } from './hooks';
import { useReviewsHistory } from '../reviews/hooks';
import { ratingsClient, journalClient } from './client';

const identity = vi.hoisted(() => ({ userId: 'account-a', generation: 1 }));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({ scope: { ...identity }, invalidate: vi.fn() }),
}));
vi.mock('@/state/hooks', () => ({
  useAppStore: () => ({
    getState: () => ({ auth: { scope: { ...identity } } }),
  }),
}));
vi.mock('./client', () => ({
  ratingsClient: { history: vi.fn() },
  journalClient: { reviews: vi.fn() },
}));

beforeEach(() => {
  vi.resetAllMocks();
  identity.userId = 'account-a';
  identity.generation = 1;
});

it.each([
  ['ratings', 'account'],
  ['ratings', 'generation'],
  ['reviews', 'account'],
  ['reviews', 'generation'],
] as const)(
  'preserves %s through pagination without crossing the %s boundary',
  async (kind, boundary) => {
    const client = makeQueryClient();
    const first = {
      items: [],
      page: 1,
      pageSize: 20 as const,
      totalPages: 2,
      totalResults: 40,
    };
    let finishOld!: (value: typeof first) => void;
    let finishNew!: (value: typeof first) => void;
    const read = vi.fn<() => Promise<typeof first>>();
    vi.mocked(ratingsClient.history).mockImplementation(read);
    vi.mocked(journalClient.reviews).mockImplementation(read);
    read
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishNew = resolve;
          }),
      );
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const useHistory =
      kind === 'ratings' ? useRatingsHistory : useReviewsHistory;
    const view = renderHook(
      ({ page }) => useHistory({ page, sort: 'updated' }),
      { initialProps: { page: '1' }, wrapper },
    );
    await waitFor(() => expect(view.result.current.data).toEqual(first));
    view.rerender({ page: '2' });
    await waitFor(() => expect(finishOld).toBeTypeOf('function'));
    expect(view.result.current.data).toEqual(first);
    expect(view.result.current.isPlaceholderData).toBe(true);
    if (boundary === 'account') identity.userId = 'account-b';
    else identity.generation += 1;
    view.rerender({ page: '2' });
    await waitFor(() => expect(finishNew).toBeTypeOf('function'));
    expect(view.result.current.data).toBeUndefined();
    expect(view.result.current.isPlaceholderData).toBe(false);
    await act(async () => {
      finishOld({ ...first, page: 2 });
    });
    expect(view.result.current.data).toBeUndefined();
    await act(async () => {
      finishNew({ ...first, page: 2, totalResults: 80 });
    });
    await waitFor(() =>
      expect(view.result.current.data?.totalResults).toBe(80),
    );
    view.unmount();
    client.clear();
  },
);
