import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { makeQueryClient } from '@/state/store';
import type { RatingDeps } from '../ratings/queries';
import { ModerationPage } from './moderation-page';
import { communityClient, CommunityError } from './client';
import { communityKeys } from './queries';
vi.mock('@/components/layout/header', () => ({ Header: () => null }));
vi.mock('@/components/layout/footer', () => ({ Footer: () => null }));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({
    state: { status: 'authenticated' },
    scope: current,
    revalidate: vi.fn(),
  }),
}));
vi.mock('../ratings/hooks', () => ({ useJournalDeps: () => deps }));
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  communityClient: {
    moderationReports: vi.fn(),
    moderationHidden: vi.fn(),
    moderationHistory: vi.fn(),
    moderate: vi.fn(),
    dismissReport: vi.fn(),
  },
}));
let deps: RatingDeps, current: RatingDeps['scope'];
const target = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'REVIEW' as const,
  reviewId: '11111111-1111-4111-8111-111111111111',
  movieId: 550,
  parentState: 'PUBLISHED' as const,
  state: 'PUBLISHED' as const,
  body: '<script>plain text</script>',
  authorName: 'Public author',
  rating: 8,
  spoiler: false,
};
const report = {
  id: '44444444-4444-4444-8444-444444444444',
  reason: 'SPAM' as const,
  details: 'Please review',
  createdAt: '2026-01-01T00:00:00.000Z',
  target,
};
const page = (items: (typeof report)[]) => ({
  items,
  total: items.length,
  offset: 0,
  limit: 10,
});
function mount() {
  return render(
    <QueryClientProvider client={deps.client}>
      <ModerationPage />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  current = { userId: '22222222-2222-4222-8222-222222222222', generation: 1 };
  deps = {
    client: makeQueryClient(),
    scope: current,
    currentScope: () => current,
    invalidateIdentity: vi.fn(),
  };
  vi.mocked(communityClient.moderationReports).mockResolvedValue(
    page([report]),
  );
});
it('denies ordinary users without rendering moderation data', async () => {
  vi.mocked(communityClient.moderationReports).mockRejectedValue(
    new CommunityError(403),
  );
  mount();
  await screen.findByText('Access requires a verified administrator account.');
  expect(screen.queryByText(target.body)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hide content' })).toBeNull();
});
it('confirms hiding, restores hidden content and invalidates community caches alone', async () => {
  const privateKey = ['private', 'journal', current.userId, 1, 550];
  deps.client.setQueryData(privateKey, { body: 'Private' });
  const communityKey = [...communityKeys.movie(current, 550), 'top'];
  deps.client.setQueryData(communityKey, { items: [target] });
  mount();
  await screen.findByText(target.body);
  expect(document.querySelector('script')).toBeNull();
  vi.mocked(communityClient.moderate).mockResolvedValue({
    movieId: 550,
    reviewId: target.id,
  });
  vi.mocked(communityClient.moderationReports).mockResolvedValue(page([]));
  fireEvent.click(screen.getByRole('button', { name: 'Hide content' }));
  const confirmation = await screen.findByRole('alertdialog', {
    name: 'Hide this content?',
  });
  expect(
    within(confirmation).getByRole('button', { name: 'Cancel' }),
  ).toHaveFocus();
  fireEvent.click(
    within(confirmation).getByRole('button', { name: 'Hide content' }),
  );
  await screen.findByText('Content hidden');
  expect(communityClient.moderate).toHaveBeenCalledWith(
    current.userId,
    'REVIEW',
    target.id,
    'HIDDEN',
  );
  expect(deps.client.getQueryState(communityKey)?.isInvalidated).toBe(true);
  expect(deps.client.getQueryState(privateKey)?.isInvalidated).toBe(false);
  vi.mocked(communityClient.moderationHidden).mockResolvedValue({
    items: [{ ...target, state: 'HIDDEN' }],
    total: 1,
    offset: 0,
    limit: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Hidden reviews' }));
  await screen.findByRole('button', { name: 'Restore content' });
  vi.mocked(communityClient.moderationHidden).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Restore content' }));
  await screen.findByText('Content restored');
  expect(communityClient.moderate).toHaveBeenLastCalledWith(
    current.userId,
    'REVIEW',
    target.id,
    'PUBLISHED',
  );
});
it('does not publish delayed moderator results into a switched account', async () => {
  let finish!: (value: { movieId: number; reviewId: string }) => void;
  vi.mocked(communityClient.moderate).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = mount();
  await screen.findByText(target.body);
  fireEvent.click(screen.getByRole('button', { name: 'Hide content' }));
  fireEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Hide content',
    }),
  );
  await waitFor(() => expect(finish).toBeDefined());
  const retired = current;
  deps.client.removeQueries({ queryKey: communityKeys.root(retired) });
  current = { userId: '33333333-3333-4333-8333-333333333333', generation: 2 };
  deps = { ...deps, scope: current };
  vi.mocked(communityClient.moderationReports).mockRejectedValue(
    new CommunityError(403),
  );
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <ModerationPage />
    </QueryClientProvider>,
  );
  await screen.findByText('Access requires a verified administrator account.');
  await act(async () => finish({ movieId: 550, reviewId: target.id }));
  expect(screen.queryByText('Content hidden')).toBeNull();
  expect(
    deps.client.getQueriesData({ queryKey: communityKeys.root(retired) }),
  ).toEqual([]);
});
