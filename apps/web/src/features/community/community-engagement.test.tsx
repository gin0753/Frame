import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import {
  deps,
  props,
  review,
  page,
  mount,
  authenticate,
} from './community-test-support';
import { CommunitySection } from './community-section';
import { communityClient } from './client';
import { communityKeys } from './queries';
import { markCommunityReported } from './engagement';

it('marks reported reviews across cached sorts and replies immediately without extra reads', async () => {
  authenticate();
  const parent = { ...review, replyCount: 1 };
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Another contributor',
    body: 'Public reply',
    spoiler: false,
    isOwn: false,
    hasReported: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  const latestKey = [...communityKeys.movie(deps.scope, 550), 'latest'];
  const otherScope = {
    userId: '33333333-3333-4333-8333-333333333333',
    generation: 9,
  };
  const otherKey = [...communityKeys.movie(otherScope, 550), 'top'];
  const cached = { pages: [page([parent])], pageParams: [0] };
  deps.client.setQueryData(latestKey, cached);
  deps.client.setQueryData(otherKey, cached);
  const journalKey = ['private', 'journal', deps.scope.userId];
  deps.client.setQueryData(journalKey, { body: 'Private journal' });
  vi.mocked(communityClient.list).mockResolvedValue(page([parent]));
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  vi.mocked(communityClient.report).mockResolvedValue({ submitted: true });
  mount();
  const card = await screen.findByRole('article', {
    name: 'Review by Public reader',
  });
  async function reportTarget(kind: 'review' | 'reply') {
    fireEvent.click(
      within(card).getByRole('button', { name: `Report ${kind}` }),
    );
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'OTHER' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      within(card).getByRole('button', { name: `Reported ${kind}` }),
    ).toBeDisabled();
  }
  await reportTarget('review');
  expect(card).toHaveFocus();
  expect(
    deps.client.getQueryData<typeof cached>(latestKey)?.pages[0].items[0]
      .hasReported,
  ).toBe(true);
  expect(
    deps.client.getQueryData<typeof cached>(otherKey)?.pages[0].items[0]
      .hasReported,
  ).toBe(false);
  fireEvent.click(within(card).getByRole('button', { name: '1 reply' }));
  const replyCard = await within(card).findByRole('article', {
    name: 'Reply by Another contributor',
  });
  await reportTarget('reply');
  expect(replyCard).toHaveFocus();
  expect(communityClient.list).toHaveBeenCalledTimes(1);
  expect(communityClient.replies).toHaveBeenCalledTimes(1);
  expect(deps.client.getQueryData(journalKey)).toEqual({
    body: 'Private journal',
  });
});

it('reconciles initial reads after reporting and ignores their completion after account retirement', async () => {
  authenticate();
  const latestKey = [...communityKeys.movie(deps.scope, 550), 'latest'];
  type Cached = { pages: ReturnType<typeof page>[]; pageParams: number[] };
  let finish!: (value: Cached) => void;
  const pending = deps.client.fetchQuery({
    queryKey: latestKey,
    queryFn: () =>
      new Promise<Cached>((resolve) => {
        finish = resolve;
      }),
  });
  await markCommunityReported(deps, 550, 'REVIEW', review.id);
  finish({ pages: [page()], pageParams: [0] });
  await pending;
  await waitFor(() =>
    expect(
      deps.client.getQueryData<Cached>(latestKey)?.pages[0].items[0]
        .hasReported,
    ).toBe(true),
  );
  const topKey = [...communityKeys.movie(deps.scope, 550), 'top'];
  const retiredRead = deps.client.fetchQuery({
    queryKey: topKey,
    queryFn: () =>
      new Promise<Cached>((resolve) => {
        finish = resolve;
      }),
  });
  await markCommunityReported(deps, 550, 'REVIEW', review.id);
  authenticate('33333333-3333-4333-8333-333333333333');
  finish({ pages: [page()], pageParams: [0] });
  await retiredRead;
  expect(
    deps.client.getQueryData<Cached>(topKey)?.pages[0].items[0].hasReported,
  ).toBe(false);
});

it('renders persisted reported actions and retires them when the viewer changes', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, hasReported: true }]),
  );
  const view = mount();
  expect(
    await screen.findByRole('button', { name: 'Reported review' }),
  ).toBeDisabled();
  authenticate('33333333-3333-4333-8333-333333333333');
  vi.mocked(communityClient.list).mockResolvedValue(page());
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByRole('button', { name: 'Report review' }),
  ).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Reported review' })).toBeNull();
});

it('rolls back optimistic likes across cached sorts without reordering or refetching the visible Top list', async () => {
  authenticate();
  const second = {
    ...review,
    id: '33333333-3333-4333-8333-333333333333',
    authorName: 'Another reader',
    spoiler: false,
  };
  const latest = { ...review, likeCount: 5 };
  deps.client.setQueryData(
    [...communityKeys.movie(deps.scope, 550), 'latest'],
    { pages: [page([second, latest])], pageParams: [0] },
  );
  vi.mocked(communityClient.list).mockResolvedValue(page([review, second]));
  let reject!: (error: Error) => void;
  vi.mocked(communityClient.like).mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  mount();
  const card = await screen.findByRole('article', {
    name: 'Review by Public reader',
  });
  fireEvent.click(within(card).getByRole('button', { name: 'Like review' }));
  await waitFor(() =>
    expect(
      within(card).getByRole('button', { name: 'Unlike review' }),
    ).toHaveAttribute('aria-pressed', 'true'),
  );
  const cached = () =>
    deps.client.getQueryData<{ pages: ReturnType<typeof page>[] }>([
      ...communityKeys.movie(deps.scope, 550),
      'latest',
    ])!;
  expect(cached().pages[0].items.map((row) => row.id)).toEqual([
    second.id,
    review.id,
  ]);
  expect(cached().pages[0].items[1].likeCount).toBe(6);
  await act(async () => reject(new Error('offline')));
  await screen.findByText(
    'Your like could not be confirmed. Please try again.',
  );
  expect(
    within(card).getByRole('button', { name: 'Like review' }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(cached().pages[0].items[1].likeCount).toBe(5);
  expect(communityClient.list).toHaveBeenCalledTimes(1);
  vi.mocked(communityClient.like).mockResolvedValue({
    reviewId: review.id,
    likeCount: 3,
    isLiked: true,
  });
  fireEvent.click(within(card).getByRole('button', { name: 'Like review' }));
  await waitFor(() => expect(cached().pages[0].items[1].likeCount).toBe(3));
  expect(
    screen.getAllByRole('article').map((row) => row.getAttribute('aria-label')),
  ).toEqual(['Review by Public reader', 'Review by Another reader']);
  expect(communityClient.list).toHaveBeenCalledTimes(1);
});

it('allows a new sort read to finish when a like completes and reconciles its engagement', async () => {
  authenticate();
  let finishLike!: (value: {
    reviewId: string;
    likeCount: number;
    isLiked: boolean;
  }) => void;
  let finishLatest!: (value: ReturnType<typeof page>) => void;
  let latestSignal: AbortSignal | undefined;
  vi.mocked(communityClient.like).mockImplementation(
    () =>
      new Promise((resolve) => {
        finishLike = resolve;
      }),
  );
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, sort, _offset, _user, signal) => {
      if (sort !== 'latest') return page();
      latestSignal = signal;
      return new Promise((resolve) => {
        finishLatest = resolve;
      });
    },
  );
  mount();
  await screen.findByRole('article', { name: 'Review by Public reader' });
  fireEvent.click(screen.getByRole('button', { name: 'Like review' }));
  await waitFor(() => expect(communityClient.like).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() => expect(finishLatest).toBeDefined());
  await act(async () =>
    finishLike({ reviewId: review.id, likeCount: 1, isLiked: true }),
  );
  expect(latestSignal?.aborted).toBe(false);
  await act(async () => finishLatest(page()));
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(
    screen.getByRole('button', { name: 'Unlike review' }),
  ).toHaveTextContent('1');
});

it('does not publish a late optimistic like into a switched account or recreate retired caches', async () => {
  authenticate();
  let resolve!: (value: {
    reviewId: string;
    likeCount: number;
    isLiked: boolean;
  }) => void;
  vi.mocked(communityClient.like).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const view = mount();
  const card = await screen.findByRole('article', {
    name: 'Review by Public reader',
  });
  fireEvent.click(within(card).getByRole('button', { name: 'Like review' }));
  await waitFor(() =>
    expect(
      within(card).getByRole('button', { name: 'Unlike review' }),
    ).toBeDisabled(),
  );
  const retired = deps.scope;
  deps.client.removeQueries({ queryKey: communityKeys.root(retired) });
  authenticate('33333333-3333-4333-8333-333333333333');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  await screen.findByRole('article', { name: 'Review by Public reader' });
  await act(async () =>
    resolve({ reviewId: review.id, likeCount: 9, isLiked: true }),
  );
  expect(screen.getByRole('button', { name: 'Like review' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(
    deps.client.getQueriesData({ queryKey: communityKeys.root(retired) }),
  ).toEqual([]);
});
