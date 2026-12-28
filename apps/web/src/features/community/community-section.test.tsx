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
import { communityClient, type CommunityReview } from './client';
import { journalClient } from '../ratings/client';
import { CommunitySection } from './community-section';
import { CommunityProfile } from '../account/community-profile';

vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  communityClient: {
    list: vi.fn(),
    identity: vi.fn(),
    setIdentity: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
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
  likeCount: 0,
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
