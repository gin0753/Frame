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
import userEvent from '@testing-library/user-event';
import { makeQueryClient } from '@/state/store';
import type { RatingDeps } from '../ratings/queries';
import {
  communityClient,
  type PublishedCommunityReview as CommunityReview,
} from './client';
import { journalClient } from '../ratings/client';
import { CommunitySection } from './community-section';
import { CommunityProfile } from '../account/community-profile';
import { communityKeys } from './queries';
import { markCommunityReported } from './engagement';

vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  communityClient: {
    list: vi.fn(),
    identity: vi.fn(),
    setIdentity: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
    like: vi.fn(),
    replies: vi.fn(),
    saveReply: vi.fn(),
    removeReply: vi.fn(),
    report: vi.fn(),
  },
}));
vi.mock('../ratings/client', () => {
  const journal = { movie: vi.fn() };
  return { journalClient: journal, ratingsClient: journal };
});
vi.mock('../ratings/hooks', () => ({ useJournalDeps: () => deps }));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({ state, scope: now, revalidate: vi.fn() }),
}));
let deps: RatingDeps;
let now: { userId: string | null; generation: number };
let state: { status: string };
const props = {
  movieId: 550,
  title: 'A film',
  tmdbAverage: 8.4,
  tmdbCount: 15,
};
const review: CommunityReview = {
  id: '11111111-1111-4111-8111-111111111111',
  authorName: 'Public reader',
  rating: 8,
  body: 'Secret ending <script>plain text</script>',
  spoiler: true,
  isOwn: false,
  hasReported: false as const,
  likeCount: 0,
  state: 'PUBLISHED',
  isLiked: false,
  replyCount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const page = (
  items: CommunityReview[] = [review],
  viewerReview: CommunityReview | null = null,
  offset = 0,
  count = items.length,
) => ({
  items,
  viewerReview,
  offset,
  limit: 10,
  reviewCount: count,
  threadCount: count,
  average: count ? 8 : null,
});
function mount() {
  return render(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
}
async function openEditor(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
function authenticate(id = '22222222-2222-4222-8222-222222222222') {
  now = { userId: id, generation: now.generation + 1 };
  deps = { ...deps, scope: { userId: id, generation: now.generation } };
  state = { status: 'authenticated' };
}
beforeEach(() => {
  vi.resetAllMocks();
  now = { userId: null, generation: 0 };
  state = { status: 'unauthenticated' };
  deps = {
    client: makeQueryClient(),
    scope: { userId: '', generation: 0 },
    currentScope: () => now,
    invalidateIdentity: vi.fn(),
  };
  vi.mocked(communityClient.list).mockResolvedValue(page());
  vi.mocked(communityClient.identity).mockResolvedValue({
    communityDisplayName: 'Public reader',
  });
  vi.mocked(communityClient.save).mockResolvedValue(review);
  vi.mocked(communityClient.remove).mockResolvedValue({ deleted: true });
});
it('shares one anonymous list and rating read, conceals spoilers, and renders plain text', async () => {
  mount();
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(communityClient.list).toHaveBeenCalledTimes(1);
  expect(communityClient.identity).not.toHaveBeenCalled();
  expect(journalClient.movie).not.toHaveBeenCalled();
  expect(screen.queryByText(review.body)).toBeNull();
  const keyboard = userEvent.setup();
  screen.getByRole('button', { name: 'Reveal review' }).focus();
  await keyboard.keyboard('{Enter}');
  expect(screen.getByText(review.body)).toBeInTheDocument();
  expect(document.querySelector('script')).toBeNull();
  expect(screen.getByRole('button', { name: 'Hide spoilers' })).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Hide spoilers' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await keyboard.keyboard(' ');
  expect(screen.queryByText(review.body)).toBeNull();
  expect(screen.getByRole('button', { name: 'Reveal review' })).toHaveFocus();
  expect(
    screen.getByRole('link', { name: 'Sign in to write a review' }),
  ).toHaveAttribute('href', '/login?next=%2Fmovies%2F550');
});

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
it('uses real offsets and sort keys and deduplicates shifting offset pages', async () => {
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, _sort, offset) =>
      page(
        offset
          ? [
              review,
              {
                ...review,
                id: '33333333-3333-4333-8333-333333333333',
                authorName: 'Second',
              },
            ]
          : [review],
        null,
        offset,
        11,
      ),
  );
  mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load more reviews' }),
  );
  await screen.findByRole('article', { name: 'Review by Second' });
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(communityClient.list).toHaveBeenCalledWith(
    550,
    'top',
    10,
    '',
    expect.any(AbortSignal),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() =>
    expect(communityClient.list).toHaveBeenCalledWith(
      550,
      'latest',
      0,
      '',
      expect.any(AbortSignal),
    ),
  );
});
it('preserves individual and bulk spoiler choices through sorting and pagination, and resets by movie and account', async () => {
  authenticate();
  const own = {
    ...review,
    id: 'own',
    authorName: 'Me',
    body: 'Own spoiler',
    isOwn: true,
    hasReported: false as const,
  };
  const later = {
    ...review,
    id: 'later',
    authorName: 'Later',
    body: 'Later spoiler',
  };
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, _sort, offset) =>
      page(offset ? [later] : [review, own], own, offset, 11),
  );
  const view = mount();
  await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(screen.queryByText(review.body)).toBeNull();
  const toggle = screen.getByRole('switch', { name: 'Show spoilers' });
  expect(toggle).not.toBeChecked();
  const keyboard = userEvent.setup();
  toggle.focus();
  await keyboard.keyboard(' ');
  expect(toggle).toBeChecked();
  expect(screen.getByText(own.body)).toBeVisible();
  expect(screen.getByText(review.body)).toBeVisible();
  fireEvent.click(
    within(
      screen.getByRole('article', { name: 'Review by Public reader' }),
    ).getByRole('button', { name: 'Hide spoilers' }),
  );
  expect(screen.queryByText(review.body)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() =>
    expect(communityClient.list).toHaveBeenCalledWith(
      550,
      'latest',
      0,
      now.userId,
      expect.any(AbortSignal),
    ),
  );
  expect(screen.getByRole('switch', { name: 'Show spoilers' })).toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load more reviews' }),
  );
  expect(await screen.findByText(later.body)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  expect(screen.queryByText(own.body)).toBeNull();
  expect(screen.queryByText(later.body)).toBeNull();
  fireEvent.click(
    within(screen.getByRole('article', { name: 'Review by Later' })).getByRole(
      'button',
      { name: 'Reveal review' },
    ),
  );
  expect(screen.getByText(later.body)).toBeVisible();
  const rerender = (movieId: number) =>
    view.rerender(
      <QueryClientProvider client={deps.client}>
        <CommunitySection {...props} movieId={movieId} />
      </QueryClientProvider>,
    );
  rerender(551);
  await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  authenticate('44444444-4444-4444-8444-444444444444');
  rerender(551);
  await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
});

it('conceals the viewer spoiler review on later pages until explicitly revealed', async () => {
  authenticate();
  const own = {
    ...review,
    id: 'own-later',
    authorName: 'Me',
    body: 'My spoiler review on another page',
    isOwn: true,
    hasReported: false as const,
  };
  vi.mocked(communityClient.list).mockImplementation(
    async (_id, _sort, offset) =>
      page(offset ? [own] : [review], own, offset, 11),
  );
  mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load more reviews' }),
  );
  const ownCard = await screen.findByRole('article', { name: 'Review by Me' });
  expect(screen.queryByText(own.body)).toBeNull();
  expect(within(ownCard).getByText('Contains spoilers')).toBeVisible();
  expect(
    within(ownCard).getByRole('button', { name: 'Reveal review' }),
  ).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(
    within(ownCard).getByRole('button', { name: 'Reveal review' }),
  );
  expect(screen.getByText(own.body)).toBeVisible();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  expect(screen.queryByText(review.body)).toBeNull();
  expect(screen.queryByText('THE CONVERSATION')).toBeNull();
});

it('keeps spoiler text out of the DOM through pending initial reads and account transitions', async () => {
  authenticate();
  const own = { ...review, isOwn: true };
  let deliver!: (value: ReturnType<typeof page>) => void;
  vi.mocked(communityClient.list).mockImplementation(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
      }),
  );
  const view = mount();
  expect(
    screen.getByRole('status', { name: 'Loading community reviews' }),
  ).toBeVisible();
  expect(screen.queryByText(own.body)).toBeNull();
  await act(async () => deliver(page([own], own)));
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(screen.queryByText(own.body)).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  expect(screen.getByText(own.body)).toBeVisible();
  authenticate('44444444-4444-4444-8444-444444444444');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(screen.queryByText(own.body)).toBeNull();
  expect(
    screen.getByRole('switch', { name: 'Show spoilers' }),
  ).not.toBeChecked();
  await act(async () => deliver(page([own], own)));
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(screen.queryByText(own.body)).toBeNull();
});

it('edits the account community profile, updates existing reviews, and leaves private query caches intact', async () => {
  authenticate();
  let name = 'Public reader';
  vi.mocked(communityClient.list).mockImplementation(async () =>
    page([{ ...review, authorName: name }]),
  );
  vi.mocked(communityClient.setIdentity).mockImplementation(
    async (_id, next) => {
      name = next;
      return { communityDisplayName: name };
    },
  );
  const privateKey = ['private', 'journal', now.userId];
  const recommendationsKey = ['recommendations'];
  deps.client.setQueryData(privateKey, 'private data');
  deps.client.setQueryData(recommendationsKey, 'frozen recommendations');
  const view = render(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  const profile = screen.getByRole('region', { name: 'Community profile' });
  await within(profile).findByText('Public reader');
  await screen.findByRole('article', { name: 'Review by Public reader' });
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
    </QueryClientProvider>,
  );
  expect(
    screen.queryByRole('button', { name: 'Edit display name' }),
  ).toBeNull();
  fireEvent.click(within(profile).getByRole('button', { name: 'Edit' }));
  fireEvent.change(await screen.findByLabelText('Public display name'), {
    target: { value: 'New public name' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save public name' }));
  await screen.findByText('Public name saved.');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await within(profile).findByText('New public name');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByRole('article', { name: 'Review by New public name' }),
  ).toBeInTheDocument();
  expect(deps.client.getQueryState(privateKey)?.isInvalidated).toBe(false);
  expect(deps.client.getQueryState(recommendationsKey)?.isInvalidated).toBe(
    false,
  );
  expect(journalClient.movie).not.toHaveBeenCalled();
});

it('recovers community profile reads, retires identity drafts on account switching, and omits the profile in production', async () => {
  authenticate();
  vi.mocked(communityClient.identity)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ communityDisplayName: null });
  const view = render(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Set up public name' }),
  );
  fireEvent.change(await screen.findByLabelText('Public display name'), {
    target: { value: 'Old account draft' },
  });
  authenticate('44444444-4444-4444-8444-444444444444');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunityProfile />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByDisplayValue('Old account draft')).toBeNull();
  await screen.findByText('No public name yet');
  vi.stubEnv('NODE_ENV', 'production');
  try {
    view.rerender(
      <QueryClientProvider client={deps.client}>
        <CommunityProfile />
      </QueryClientProvider>,
    );
    expect(
      screen.queryByRole('region', { name: 'Community profile' }),
    ).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});
it('recovers a community failure and displays truthful empty ratings', async () => {
  vi.mocked(communityClient.list)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(page([]));
  mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Try community again' }),
  );
  await screen.findByText('Be the first to review.');
  expect(screen.getByText('Not rated yet')).toBeInTheDocument();
});
it('uses the eligible review count independently of the pagination thread count', async () => {
  vi.mocked(communityClient.list).mockResolvedValue({
    ...page(),
    reviewCount: 1,
    threadCount: 11,
  });
  mount();
  expect(await screen.findAllByText('1 review')).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: 'Load more reviews' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('Different perspectives. A shared love of film.'),
  ).toBeNull();
});
it('places validation beside each field and counts the actual Unicode draft characters', async () => {
  authenticate();
  vi.mocked(communityClient.identity).mockResolvedValue({
    communityDisplayName: null,
  });
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  mount();
  await openEditor('Write a public review');
  const name = await screen.findByLabelText('Public display name');
  fireEvent.change(name, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save public name' }));
  expect(within(name.parentElement!).getByRole('alert')).toHaveTextContent(
    'Choose a public name with 1–100 characters.',
  );
  expect(name).toHaveAccessibleDescription(
    'Choose a public name with 1–100 characters.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));
  expect(
    screen.getByRole('group', { name: /Your public rating/ }),
  ).toHaveAccessibleDescription('Choose an integer rating from 1 to 10.');
  const body = screen.getByLabelText('Your public review');
  expect(body).toHaveAccessibleDescription(
    /Write 1–5,000 characters after trimming/,
  );
  fireEvent.change(body, { target: { value: 'test' } });
  expect(screen.getByText('4 / 5,000')).toBeInTheDocument();
  fireEvent.change(body, { target: { value: ' 😀 ' } });
  expect(screen.getByText('3 / 5,000')).toBeInTheDocument();
  expect(communityClient.save).not.toHaveBeenCalled();
});
it('protects a draft during discard confirmation and restores focus when editing resumes', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const keyboard = userEvent.setup();
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Keep this draft' },
  });
  await keyboard.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('alertdialog');
  expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Publish review' })).toBeNull();
  await keyboard.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Keep this draft',
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus(),
  );
  await keyboard.click(
    screen.getByRole('button', { name: 'Close public review' }),
  );
  await screen.findByRole('alertdialog');
  expect(
    screen.queryByRole('button', { name: 'Close public review' }),
  ).toBeNull();
  await keyboard.keyboard('{Escape}');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Close public review' }),
    ).toHaveFocus(),
  );
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Keep this draft',
  );
  await keyboard.keyboard('{Escape}');
  await keyboard.click(screen.getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByRole('button', { name: 'Write a public review' }),
  ).toHaveFocus();
});

it('shares rating previews and keyboard behavior while keeping public selection in the draft', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const scale = screen.getByRole('group', { name: 'Public rating out of 10' });
  const four = screen.getByRole('button', {
    name: 'Public rating 4 out of 10',
  });
  fireEvent.click(four);
  fireEvent.mouseEnter(
    screen.getByRole('button', { name: 'Public rating 8 out of 10' }),
  );
  expect(scale.querySelectorAll('[class*="selected"]')).toHaveLength(8);
  expect(four).toHaveAttribute('aria-pressed', 'true');
  fireEvent.mouseLeave(scale);
  expect(scale.querySelectorAll('[class*="selected"]')).toHaveLength(4);
  four.focus();
  const keyboard = userEvent.setup();
  await keyboard.keyboard('{ArrowRight}');
  const five = screen.getByRole('button', {
    name: 'Public rating 5 out of 10',
  });
  expect(five).toHaveFocus();
  expect(five).toHaveAttribute('aria-pressed', 'false');
  await keyboard.keyboard('{Enter}');
  expect(five).toHaveAttribute('aria-pressed', 'true');
  await keyboard.keyboard('{End}');
  expect(
    screen.getByRole('button', { name: 'Public rating 10 out of 10' }),
  ).toHaveFocus();
  await keyboard.keyboard('{Home}');
  expect(
    screen.getByRole('button', { name: 'Public rating 1 out of 10' }),
  ).toHaveFocus();
  const nine = screen.getByRole('button', {
    name: 'Public rating 9 out of 10',
  });
  fireEvent.pointerDown(nine, { pointerType: 'touch' });
  fireEvent.click(nine);
  expect(nine).toHaveAttribute('aria-pressed', 'true');
  expect(communityClient.save).not.toHaveBeenCalled();
  expect(journalClient.movie).not.toHaveBeenCalled();
});
it('sets a public identity and explicitly copies private text into an unpublished draft', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  vi.mocked(communityClient.identity).mockResolvedValue({
    communityDisplayName: null,
  });
  vi.mocked(communityClient.setIdentity).mockResolvedValue({
    communityDisplayName: 'Chosen name',
  });
  vi.mocked(journalClient.movie).mockResolvedValue({
    review: {
      tmdbMovieId: 550,
      body: 'Private reflection',
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    },
    rating: null,
  });
  mount();
  await openEditor('Write a public review');
  fireEvent.change(await screen.findByLabelText('Public display name'), {
    target: { value: 'Chosen name' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save public name' }));
  await screen.findByText('Public name saved.');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Public rating 1 out of 10' }),
    ).toHaveFocus(),
  );
  expect(journalClient.movie).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Copy private review' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Your public review')).toHaveValue(
      'Private reflection',
    ),
  );
  expect(communityClient.save).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Public rating 7 out of 10' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));
  await waitFor(() =>
    expect(communityClient.save).toHaveBeenCalledWith(
      550,
      now.userId,
      { rating: 7, body: 'Private reflection', spoiler: false },
      undefined,
    ),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('retains failed drafts and requires explicit confirmation before deleting public content', async () => {
  authenticate();
  const own = { ...review, isOwn: true };
  vi.mocked(communityClient.list).mockResolvedValue(page([own], own));
  vi.mocked(communityClient.save).mockRejectedValue(new Error('offline'));
  mount();
  await openEditor('Edit your public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Revised public reflection' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save public review' }));
  await screen.findByText(/This action could not be confirmed/);
  const keyboard = userEvent.setup();
  for (let i = 0; i < 25; i++) await keyboard.tab();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Revised public reflection',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete public review' }));
  expect(communityClient.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  await waitFor(() =>
    expect(communityClient.remove).toHaveBeenCalledWith(own.id, now.userId),
  );
});
it('retires an open composer and ignores a late save after switching accounts', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  let resolve!: (value: CommunityReview) => void;
  vi.mocked(communityClient.save).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const view = mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Old account draft' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Public rating 8 out of 10' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));
  await waitFor(() => expect(communityClient.save).toHaveBeenCalled());
  authenticate('44444444-4444-4444-8444-444444444444');
  view.rerender(
    <QueryClientProvider client={deps.client}>
      <CommunitySection {...props} />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByDisplayValue('Old account draft')).toBeNull();
  await act(async () => resolve(review));
  await screen.findByRole('button', { name: 'Write a public review' });
  expect(
    within(
      screen.getByRole('region', { name: 'Community reviews' }),
    ).queryByText('Old account draft'),
  ).toBeNull();
});
it('confirms replacement explicitly and restores editing focus without publishing', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(page([]));
  vi.mocked(journalClient.movie).mockResolvedValue({
    rating: null,
    review: {
      tmdbMovieId: 550,
      body: 'Private text to copy',
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    },
  });
  mount();
  await openEditor('Write a public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const keyboard = userEvent.setup();
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Keep the original draft' },
  });
  await keyboard.click(
    screen.getByRole('button', { name: 'Copy private review' }),
  );
  const confirmation = await screen.findByRole('alertdialog', {
    name: 'Replace this draft?',
  });
  expect(
    within(confirmation).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  expect(journalClient.movie).not.toHaveBeenCalled();
  await keyboard.keyboard('{Escape}');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Copy private review' }),
    ).toHaveFocus(),
  );
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Keep the original draft',
  );
  await keyboard.click(
    screen.getByRole('button', { name: 'Copy private review' }),
  );
  await keyboard.click(screen.getByRole('button', { name: 'Replace draft' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Your public review')).toHaveValue(
      'Private text to copy',
    ),
  );
  await waitFor(() =>
    expect(screen.getByLabelText('Your public review')).toHaveFocus(),
  );
  expect(communityClient.save).not.toHaveBeenCalled();
});
it('keeps mutation errors in the composer and returns failed deletions to that context', async () => {
  authenticate();
  const own = { ...review, isOwn: true };
  vi.mocked(communityClient.list).mockResolvedValue(page([own], own));
  vi.mocked(communityClient.save).mockRejectedValue(new Error('offline'));
  vi.mocked(communityClient.remove).mockRejectedValue(new Error('offline'));
  mount();
  await openEditor('Edit your public review');
  await within(screen.getByRole('dialog')).findByText('Public reader', {
    exact: true,
  });
  const keyboard = userEvent.setup();
  fireEvent.change(screen.getByLabelText('Your public review'), {
    target: { value: 'Retain this edited draft' },
  });
  await keyboard.click(
    screen.getByRole('button', { name: 'Save public review' }),
  );
  await screen.findByText(/This action could not be confirmed/);
  await keyboard.click(screen.getByRole('button', { name: 'Cancel' }));
  let confirmation = await screen.findByRole('alertdialog', {
    name: 'Discard changes?',
  });
  expect(
    within(confirmation).queryByText(/This action could not be confirmed/),
  ).toBeNull();
  await keyboard.keyboard('{Escape}');
  await keyboard.click(
    screen.getByRole('button', { name: 'Delete public review' }),
  );
  confirmation = await screen.findByRole('alertdialog', {
    name: 'Delete public review?',
  });
  expect(
    within(confirmation).queryByText(/This action could not be confirmed/),
  ).toBeNull();
  await keyboard.click(
    within(confirmation).getByRole('button', { name: 'Delete review' }),
  );
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(
    await screen.findByText(/This action could not be confirmed/),
  ).toBeVisible();
  expect(screen.getByLabelText('Your public review')).toHaveValue(
    'Retain this edited draft',
  );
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

it('loads replies lazily and applies global and individual spoilers to later reply pages', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, replyCount: 11 }]),
  );
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Reply author',
    isOwn: false,
    hasReported: false as const,
    body: 'Hidden reply ending',
    spoiler: true,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  const later = {
    ...reply,
    id: '55555555-5555-4555-8555-555555555555',
    body: 'Later page spoiler',
  };
  vi.mocked(communityClient.replies).mockImplementation(
    async (_id, offset) => ({
      items: offset ? [later] : [reply],
      total: 11,
      offset,
      limit: 10,
    }),
  );
  mount();
  await screen.findByRole('article', { name: 'Review by Public reader' });
  expect(communityClient.replies).not.toHaveBeenCalled();
  const disclosure = screen.getByRole('button', { name: '11 replies' });
  expect(disclosure.querySelector('.lucide-chevron-down')).not.toBeNull();
  fireEvent.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  expect(disclosure.querySelector('.lucide-chevron-up')).not.toBeNull();
  await screen.findByRole('article', { name: 'Reply by Reply author' });
  expect(screen.queryByText(reply.body)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reveal reply' }));
  expect(screen.getByText(reply.body)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  fireEvent.click(screen.getByRole('button', { name: 'Load more replies' }));
  expect(await screen.findByText(later.body)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Show spoilers' }));
  expect(screen.queryByText(reply.body)).toBeNull();
  expect(screen.queryByText(later.body)).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Reveal reply' })[1]);
  expect(screen.getByText(later.body)).toBeVisible();
  fireEvent.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(disclosure.querySelector('.lucide-chevron-down')).not.toBeNull();
});

it('keeps a failed inline reply draft, validates it, and reuses safe deletion and discard confirmations', async () => {
  authenticate();
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Public reader',
    isOwn: true,
    hasReported: false as const,
    body: 'Own reply',
    spoiler: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, replyCount: 1 }]),
  );
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: '1 reply' }));
  await screen.findByText(reply.body);
  fireEvent.click(screen.getByRole('button', { name: 'Write a reply' }));
  expect(screen.getByRole('button', { name: 'Publish reply' })).toBeDisabled();
  fireEvent.submit(
    screen.getByRole('textbox', { name: 'Your reply' }).closest('form')!,
  );
  expect(
    await screen.findByText('Write 1–1,000 characters after trimming.'),
  ).toBeVisible();
  const input = screen.getByLabelText('Your reply');
  fireEvent.change(input, {
    target: { value: 'Draft stays private until published' },
  });
  vi.mocked(communityClient.saveReply).mockRejectedValueOnce(
    new Error('offline'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Publish reply' }));
  await screen.findByText(
    'Your reply could not be confirmed. Your draft is kept; try again.',
  );
  expect(input).toHaveValue('Draft stays private until published');
  expect(screen.getByRole('button', { name: 'Latest' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  const discard = await screen.findByRole('alertdialog', {
    name: 'Discard changes?',
  });
  expect(
    within(discard).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  fireEvent.click(
    within(discard).getByRole('button', { name: 'Discard changes' }),
  );
  await waitFor(() => expect(screen.queryByLabelText('Your reply')).toBeNull());
  vi.mocked(communityClient.removeReply).mockResolvedValue({
    reply: null,
    reviewId: review.id,
    replyCount: 0,
    threadDeleted: false,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Delete reply' }));
  const deletion = await screen.findByRole('alertdialog', {
    name: 'Delete reply?',
  });
  expect(
    within(deletion).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  fireEvent.click(
    within(deletion).getByRole('button', { name: 'Delete reply' }),
  );
  await screen.findByText('Reply deleted.');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Reply' })).toHaveFocus(),
  );
  expect(communityClient.removeReply).toHaveBeenCalledWith(
    reply.id,
    deps.scope.userId,
  );
  expect(journalClient.movie).not.toHaveBeenCalled();
});

it('explains hidden own reviews without exposing their content or offering duplicate publication', async () => {
  authenticate();
  vi.mocked(communityClient.list).mockResolvedValue({
    ...page([]),
    viewerReviewHidden: true,
  });
  mount();
  expect(
    await screen.findByRole('button', { name: 'Public review hidden' }),
  ).toBeDisabled();
  expect(
    screen.getByText(/Your public review is hidden by moderation/),
  ).toBeVisible();
  expect(screen.queryByText(review.body)).toBeNull();
});

it('opens Reply directly and protects only changed drafts when sorting', async () => {
  authenticate();
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const input = await screen.findByRole('textbox', { name: 'Your reply' });
  expect(input).toHaveAttribute('placeholder', 'Write a public reply…');
  expect(input).toHaveFocus();
  expect(screen.queryByText(/Your private Journal stays separate/)).toBeNull();
  expect(screen.queryByText('No replies yet.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const draft = await screen.findByRole('textbox', { name: 'Your reply' });
  fireEvent.change(draft, { target: { value: 'Unsaved public reply' } });
  fireEvent.click(screen.getByRole('button', { name: 'Top' }));
  const confirmation = await screen.findByRole('alertdialog', {
    name: 'Discard changes?',
  });
  expect(
    within(confirmation).getByRole('button', { name: 'Keep editing' }),
  ).toHaveFocus();
  fireEvent.click(
    within(confirmation).getByRole('button', { name: 'Keep editing' }),
  );
  await waitFor(() => expect(draft).toHaveFocus());
  expect(draft).toHaveValue('Unsaved public reply');
  expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Top' }));
  fireEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Discard changes',
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Top' })).toHaveAttribute(
      'aria-pressed',
      'true',
    ),
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
  await screen.findByRole('textbox');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Contains spoilers' }));
  fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
  expect(
    await screen.findByRole('alertdialog', { name: 'Discard changes?' }),
  ).toBeVisible();
});

it('disables invalid publication and announces success through the expiring shared notice', async () => {
  authenticate();
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const input = await screen.findByRole('textbox', { name: 'Your reply' });
  const publish = screen.getByRole('button', { name: 'Publish reply' });
  for (const body of ['', ' \n\t ', 'x'.repeat(1001)]) {
    fireEvent.change(input, { target: { value: body } });
    expect(publish).toBeDisabled();
    fireEvent.click(publish);
  }
  expect(communityClient.saveReply).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: ` ${'x'.repeat(1000)} ` } });
  expect(publish).toBeEnabled();
  fireEvent.change(input, { target: { value: ' A public reply ' } });
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Public reader',
    isOwn: true,
    hasReported: false as const,
    body: 'A public reply',
    spoiler: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  vi.mocked(communityClient.saveReply).mockResolvedValue({
    reply,
    reviewId: review.id,
    replyCount: 1,
    threadDeleted: false,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  vi.useFakeTimers();
  try {
    await act(async () => {
      fireEvent.click(publish);
      await vi.advanceTimersByTimeAsync(50);
    });
    const notice = screen
      .getByText('Reply published.')
      .closest('[role="status"]');
    expect(notice).toHaveAttribute('aria-live', 'polite');
    expect(notice).toHaveAttribute('aria-atomic', 'true');
    expect(notice?.closest('aside')).not.toBeNull();
    expect(communityClient.saveReply).toHaveBeenCalledWith(
      review.id,
      deps.scope.userId,
      { body: 'A public reply', spoiler: false },
      undefined,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.queryByText('Reply published.')).toBeNull();
    expect(screen.getByText('A public reply')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('blocks sorting during submission and restores failed drafts with usable controls', async () => {
  authenticate();
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    limit: 10,
  });
  let fail!: (error: Error) => void;
  vi.mocked(communityClient.saveReply).mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
  const input = await screen.findByRole('textbox', { name: 'Your reply' });
  fireEvent.change(input, {
    target: { value: 'Keep this draft after a failure' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Publish reply' }));
  await waitFor(() =>
    expect(communityClient.saveReply).toHaveBeenCalledTimes(1),
  );
  expect(screen.getByRole('button', { name: 'Top' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Latest' })).toBeDisabled();
  await act(async () => fail(new Error('offline')));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your draft is kept',
  );
  expect(input).toHaveValue('Keep this draft after a failure');
  expect(screen.getByRole('button', { name: 'Latest' })).toBeEnabled();
});

it('hides edited reply actions and restores editing focus after cancellation and save', async () => {
  authenticate();
  const reply = {
    id: '44444444-4444-4444-8444-444444444444',
    reviewId: review.id,
    authorName: 'Public reader',
    isOwn: true,
    hasReported: false as const,
    body: 'Original reply',
    spoiler: false,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
  vi.mocked(communityClient.list).mockResolvedValue(
    page([{ ...review, replyCount: 1 }]),
  );
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [reply],
    total: 1,
    offset: 0,
    limit: 10,
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: '1 reply' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit reply' }));
  expect(screen.queryByRole('button', { name: 'Edit reply' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Delete reply' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit reply' })).toHaveFocus(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit reply' }));
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Updated reply' },
  });
  vi.mocked(communityClient.saveReply).mockResolvedValue({
    reply: { ...reply, body: 'Updated reply' },
    reviewId: review.id,
    replyCount: 1,
    threadDeleted: false,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [{ ...reply, body: 'Updated reply' }],
    total: 1,
    offset: 0,
    limit: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save reply' }));
  await screen.findByText('Reply saved.');
  expect(await screen.findByText('Updated reply')).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit reply' })).toHaveFocus(),
  );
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

it('shows an anonymous deleted parent without a rating or like action while allowing own reply deletion', async () => {
  authenticate();
  const deleted = {
    ...review,
    state: 'DELETED' as const,
    rating: null,
    body: null,
    authorName: null,
    isOwn: false as const,
    hasReported: false as const,
    isLiked: false as const,
    spoiler: false as const,
    likeCount: 0 as const,
    replyCount: 1,
  };
  vi.mocked(communityClient.list).mockResolvedValue({
    ...page([]),
    items: [deleted],
    threadCount: 1,
  });
  vi.mocked(communityClient.replies).mockResolvedValue({
    items: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        reviewId: review.id,
        authorName: 'Public reader',
        isOwn: true,
        hasReported: false as const,
        body: 'Surviving reply',
        spoiler: false,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
      },
    ],
    total: 1,
    offset: 0,
    limit: 10,
  });
  mount();
  const card = await screen.findByRole('article', {
    name: 'Deleted review discussion',
  });
  expect(
    within(card).queryByRole('button', { name: /Like review/ }),
  ).toBeNull();
  expect(within(card).queryByLabelText('8 out of 10')).toBeNull();
  fireEvent.click(within(card).getByRole('button', { name: '1 reply' }));
  expect(
    await screen.findByText('This discussion is closed to new replies.'),
  ).toBeVisible();
  expect(
    await screen.findByRole('button', { name: 'Delete reply' }),
  ).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Edit reply' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Write a reply' })).toBeNull();
});
