import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLayoutEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../auth/provider';
import { authClient, AuthError } from '../auth/client';
import { LibraryProvider } from './provider';
import { libraryClient, LibraryError } from './client';
import { PersonalLibraryPage } from './personal-library-page';
import { parseLibraryQuery, libraryHref } from './navigation';
import { libraryKeys } from './queries';

const navigation = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(navigation.search),
  useRouter: () => ({ push: navigation.push }),
}));
vi.mock('../auth/client', async (original) => ({
  ...(await original<typeof import('../auth/client')>()),
  authClient: { me: vi.fn(), logout: vi.fn() },
}));
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  libraryClient: {
    collection: vi.fn(),
    memberships: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
  },
}));
vi.mock('./library-atmosphere', () => ({
  LibraryAtmosphere: ({
    empty,
    populated,
  }: {
    empty: boolean;
    populated: boolean;
  }) => (
    <div
      data-testid="atmosphere"
      data-empty={empty}
      data-populated={populated}
    />
  ),
}));
vi.mock('@/components/layout/header', () => ({ Header: () => <header /> }));

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const member = {
  tmdbMovieId: 7,
  inWatchlist: true,
  isFavorite: false,
  isWatched: false,
  viewedOn: null as string | null,
};
const movie = {
  id: 7,
  source: 'tmdb' as const,
  title: 'A story',
  releaseDate: '2020-02-01',
  posterUrl: null,
  backdropUrl: null,
  overview: null,
  genreIds: [18],
  externalUrl: 'https://www.themoviedb.org/movie/7',
  voteAverage: null,
  voteCount: 0,
  attribution: {
    provider: 'tmdb' as const,
    sourceUrl: 'https://www.themoviedb.org/movie/7',
  },
};
const entry = () => ({
  ...member,
  movie,
  catalogStatus: 'live' as const,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});
const page = (items = [entry()], total = items.length, pageNumber = 1) => ({
  items,
  total,
  page: pageNumber,
  pageSize: 20 as const,
});
let auth: ReturnType<typeof useAuth>;
let client: QueryClient;
function Capture() {
  const value = useAuth();
  const queryClient = useQueryClient();
  useLayoutEffect(() => {
    auth = value;
    client = queryClient;
  });
  return null;
}
function App({
  genres = [{ id: 18, name: 'Drama' }],
}: {
  genres?: { id: number; name: string }[] | null;
}) {
  return (
    <AuthProvider>
      <LibraryProvider>
        <Capture />
        <PersonalLibraryPage genres={genres} />
      </LibraryProvider>
    </AuthProvider>
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  navigation.search = '';
  Object.assign(member, {
    inWatchlist: true,
    isFavorite: false,
    isWatched: false,
    viewedOn: null,
  });
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(libraryClient.collection).mockImplementation(async () => page());
  vi.mocked(libraryClient.memberships).mockImplementation(async () => [
    { ...member },
  ]);
  vi.mocked(libraryClient.patch).mockImplementation(async (_id, patch) => {
    Object.assign(member, patch);
    if (patch.isWatched === false) member.viewedOn = null;
    return { ...member };
  });
});
afterEach(() => vi.useRealTimers());

it('keeps previous results visibly updating and refuses an obsolete filtered response', async () => {
  const responses: Record<string, (value: ReturnType<typeof page>) => void> =
    {};
  vi.mocked(libraryClient.collection).mockImplementation(async (query) =>
    query.q
      ? new Promise((resolve) => {
          responses[query.q!] = resolve;
        })
      : page(),
  );
  const view = render(<App />);
  await screen.findByRole('article', { name: 'A story' });
  navigation.search = 'q=first';
  view.rerender(<App />);
  expect(screen.getByRole('article', { name: 'A story' })).toBeInTheDocument();
  expect(screen.getByText(/Previous results are shown/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Select' })).toBeDisabled();
  navigation.search = 'q=latest';
  view.rerender(<App />);
  await waitFor(() => expect(responses.latest).toBeTypeOf('function'));
  await act(async () => responses.latest(page([])));
  expect(await screen.findByText('No films found.')).toBeInTheDocument();
  await act(async () => responses.first(page()));
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.getByRole('searchbox')).toHaveValue('latest');
  expectEmptyComposition(false);
});

it('selects individual/current-page films, cancels safely, and restores browsing controls and focus', async () => {
  const events = userEvent.setup();
  vi.mocked(libraryClient.collection).mockResolvedValue(
    page(
      [
        entry(),
        {
          ...entry(),
          tmdbMovieId: 8,
          movie: { ...movie, id: 8, title: 'Another story' },
        },
      ],
      41,
    ),
  );
  render(<App />);
  const select = await screen.findByRole('button', {
    name: 'Select',
  });
  await waitFor(() => expect(select).toBeEnabled());
  const poster = document.querySelector('article img');
  await events.click(select);
  expect(document.querySelector('article img')).toBe(poster);
  expect(
    screen.queryByRole('form', { name: 'Collection controls' }),
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: /More collection actions/ }),
  ).toBeNull();
  expect(screen.queryByRole('link', { name: 'Explore A story' })).toBeNull();
  await events.click(screen.getByRole('checkbox', { name: 'Select A story' }));
  expect(screen.getByText('1 selected on this page')).toBeInTheDocument();
  await events.click(
    screen.getByRole('checkbox', { name: 'Select all on this page' }),
  );
  expect(screen.getByText('2 selected on this page')).toBeInTheDocument();
  await events.click(
    screen.getByRole('checkbox', { name: 'Select all on this page' }),
  );
  expect(screen.getByText('0 selected on this page')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Remove selected' }),
  ).toBeDisabled();
  await events.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Select' })).toHaveFocus(),
  );
  expect(
    screen.getByRole('form', { name: 'Collection controls' }),
  ).toBeInTheDocument();
  expect(libraryClient.remove).not.toHaveBeenCalled();
});

it('keeps Watched artwork and date spacing mounted but makes ordinary actions inaccessible during selection', async () => {
  navigation.search = 'collection=watched';
  member.isWatched = true;
  member.viewedOn = '2020-02-29';
  const events = userEvent.setup();
  render(<App />);
  const date = await screen.findByRole('button', {
    name: 'Edit viewing date: A story',
  });
  const poster = document.querySelector('article img');
  await events.click(screen.getByRole('button', { name: 'Select' }));
  expect(date.isConnected).toBe(true);
  expect(date.closest('[inert]')).not.toBeNull();
  expect(document.querySelector('article img')).toBe(poster);
  expect(
    screen.queryByRole('button', { name: 'Edit viewing date: A story' }),
  ).toBeNull();
  expect(screen.queryByRole('link', { name: 'Explore A story' })).toBeNull();
  expect(
    screen.getByRole('checkbox', { name: 'Select A story' }),
  ).toBeEnabled();
});

it('confirms a selected subset, reconciles its memberships/count and restores the final empty state', async () => {
  const events = userEvent.setup();
  vi.mocked(libraryClient.collection).mockImplementation(async () =>
    page(member.inWatchlist ? [entry()] : []),
  );
  vi.mocked(libraryClient.remove).mockImplementation(async () => {
    member.inWatchlist = false;
    return { removedCount: 1 };
  });
  render(<App />);
  await events.click(await screen.findByRole('button', { name: 'Select' }));
  await events.click(screen.getByRole('checkbox', { name: 'Select A story' }));
  await events.click(screen.getByRole('button', { name: 'Remove selected' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('1 selected film on this page');
  expect(dialog).toHaveTextContent(
    'Favorites, Watched and viewing dates are kept',
  );
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await events.click(
    within(dialog).getByRole('button', { name: 'Remove 1 film' }),
  );
  await screen.findByText('Your next story starts here.');
  expect(libraryClient.remove).toHaveBeenCalledWith(
    { collection: 'watchlist', scope: 'selected', movieIds: [7] },
    user.id,
    expect.any(AbortSignal),
  );
  expect(
    screen.queryByRole('group', { name: 'Collection selection' }),
  ).toBeNull();
  expectEmptyComposition(true);
});

it('clears across pages with active filters without treating their matching total as the whole count', async () => {
  const events = userEvent.setup();
  navigation.search = 'collection=watched&q=story&page=2';
  member.isWatched = true;
  vi.mocked(libraryClient.collection).mockResolvedValue(page([entry()], 41, 2));
  vi.mocked(libraryClient.remove).mockResolvedValue({ removedCount: 73 });
  render(<App />);
  await events.click(
    await screen.findByRole('button', { name: 'Clear collection' }),
  );
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('every film from Watched across every page');
  expect(dialog).not.toHaveTextContent('all 41 films');
  expect(dialog).toHaveTextContent(
    'Viewing dates for the removed films will be cleared',
  );
  await events.click(
    within(dialog).getByRole('button', { name: 'Clear collection' }),
  );
  await waitFor(() =>
    expect(navigation.push).toHaveBeenCalledWith(
      '/library?collection=watched',
      { scroll: false },
    ),
  );
  expect(libraryClient.remove).toHaveBeenCalledWith(
    { collection: 'watched', scope: 'all' },
    user.id,
    expect.any(AbortSignal),
  );
});

it('retires selection on page, collection and account changes and leaves failures recoverable without replay', async () => {
  const events = userEvent.setup();
  const view = render(<App />);
  await events.click(await screen.findByRole('button', { name: 'Select' }));
  await events.click(screen.getByRole('checkbox', { name: 'Select A story' }));
  navigation.search = 'page=2';
  view.rerender(<App />);
  await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
  navigation.search = 'collection=favorites';
  view.rerender(<App />);
  await events.click(await screen.findByRole('button', { name: 'Select' }));
  await events.click(screen.getByRole('checkbox', { name: 'Select A story' }));
  vi.mocked(libraryClient.remove).mockRejectedValueOnce(
    new LibraryError('ambiguous'),
  );
  await events.click(screen.getByRole('button', { name: 'Remove selected' }));
  await events.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Remove 1 film',
    }),
  );
  expect(
    await screen.findByText(/Some changes may have completed/),
  ).toBeInTheDocument();
  await events.click(
    screen.getByRole('button', { name: 'Refresh collection' }),
  );
  expect(libraryClient.remove).toHaveBeenCalledTimes(1);
  vi.mocked(authClient.me).mockResolvedValue({
    user: { ...user, id: '22222222-2222-4222-8222-222222222222' },
  });
  await act(() => auth.revalidate());
  await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
});

function expectEmptyComposition(empty: boolean) {
  expect(screen.getByTestId('atmosphere')).toHaveAttribute(
    'data-empty',
    String(empty),
  );
  if (empty) expect(screen.getByText('F')).toBeInTheDocument();
  else expect(screen.queryByText('F')).not.toBeInTheDocument();
  expect(document.querySelector('[class*="collectionEmpty"]') !== null).toBe(
    empty,
  );
}

it('retains confirmed empty composition through real Query staleness and revalidation, then shows new films', async () => {
  vi.useFakeTimers();
  vi.mocked(libraryClient.collection).mockResolvedValue(page([]));
  await act(async () => {
    render(<App />);
  });
  await act(() => vi.advanceTimersByTimeAsync(1));
  expectEmptyComposition(true);
  const key = libraryKeys.collection(
    { userId: user.id, generation: auth.scope.generation },
    { collection: 'watchlist', page: '1', sort: 'updated' },
  );
  const query = client.getQueryCache().find({ queryKey: key })!;
  expect(client.getDefaultOptions().queries?.staleTime).toBe(30_000);
  expect(query.isStale()).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(30_001));
  expect(query.isStale()).toBe(true);
  expect(libraryClient.collection).toHaveBeenCalledTimes(1);
  expectEmptyComposition(true);

  let finish!: (value: ReturnType<typeof page>) => void;
  vi.mocked(libraryClient.collection).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  let refreshing!: Promise<void>;
  await act(async () => {
    refreshing = client.refetchQueries({ queryKey: key });
  });
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(query.state.fetchStatus).toBe('fetching');
  expect(screen.getByText('Refreshing your collection…')).toBeInTheDocument();
  expectEmptyComposition(true);
  await act(async () => {
    finish(page([]));
    await refreshing;
  });
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(query.isStale()).toBe(false);
  expectEmptyComposition(true);

  vi.mocked(libraryClient.collection).mockResolvedValue(page());
  await act(() => client.refetchQueries({ queryKey: key }));
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByRole('article', { name: 'A story' })).toBeInTheDocument();
  expectEmptyComposition(false);
});

it('removes the empty composition on an actual failed background revalidation', async () => {
  vi.mocked(libraryClient.collection).mockResolvedValue(page([]));
  render(<App />);
  await screen.findByText('Your next story starts here.');
  expectEmptyComposition(true);
  vi.mocked(libraryClient.collection).mockRejectedValue(
    new LibraryError('unavailable'),
  );
  await act(() =>
    client.refetchQueries({
      queryKey: libraryKeys.collections({
        userId: user.id,
        generation: auth.scope.generation,
      }),
    }),
  );
  await screen.findByText('Your library is taking a moment.');
  expectEmptyComposition(false);
});

it('confirms each of the three empty collections without borrowing the previous query result', async () => {
  let finish!: (value: ReturnType<typeof page>) => void;
  vi.mocked(libraryClient.collection).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<App />);
  for (const [index, collection] of [
    'watchlist',
    'favorites',
    'watched',
  ].entries()) {
    if (index) {
      navigation.search = `collection=${collection}`;
      view.rerender(<App />);
    }
    await screen.findByRole('status', { name: 'Loading collection' });
    expectEmptyComposition(false);
    await act(async () => finish(page([])));
    await waitFor(() => expectEmptyComposition(true));
    expect(libraryClient.collection).toHaveBeenLastCalledWith(
      expect.objectContaining({ collection }),
      user.id,
      expect.any(AbortSignal),
    );
  }
});

it('retires confirmed empty data across account changes and authentication loss', async () => {
  vi.mocked(libraryClient.collection).mockResolvedValue(page([]));
  render(<App />);
  await screen.findByText('Your next story starts here.');
  expectEmptyComposition(true);
  const previousScope = { userId: user.id, generation: auth.scope.generation };
  const other = { ...user, id: '22222222-2222-4222-8222-222222222222' };
  vi.mocked(authClient.me).mockResolvedValue({ user: other });
  let finish!: (value: ReturnType<typeof page>) => void;
  vi.mocked(libraryClient.collection).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await act(() => auth.revalidate());
  await screen.findByRole('status', { name: 'Loading collection' });
  expectEmptyComposition(false);
  expect(
    client.getQueriesData({ queryKey: libraryKeys.root(previousScope) }),
  ).toEqual([]);
  expect(libraryClient.collection).toHaveBeenLastCalledWith(
    expect.anything(),
    other.id,
    expect.any(AbortSignal),
  );
  await act(async () => finish(page([])));
  await waitFor(() => expectEmptyComposition(true));
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  await act(() => auth.revalidate());
  await screen.findByRole('link', { name: /Sign in/ });
  expect(screen.queryByTestId('atmosphere')).not.toBeInTheDocument();
  expect(screen.queryByText('F')).not.toBeInTheDocument();
});

it('degrades unavailable genres without dropping a selected genre or disabling other controls', async () => {
  navigation.search = 'genreId=18';
  const view = render(<App genres={null} />);
  await screen.findByRole('searchbox');
  expect(screen.getByRole('combobox', { name: 'Genre' })).toHaveValue('18');
  expect(screen.getByRole('option', { name: 'Genre 18' })).toBeInTheDocument();
  expect(
    screen.getByText(/Genre filtering is temporarily unavailable/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('combobox', { name: 'Genre' }),
  ).toHaveAccessibleDescription(/Genre filtering is temporarily unavailable/);
  expect(screen.getByRole('combobox', { name: 'Genre' })).toBeDisabled();
  expect(screen.getByRole('searchbox')).toBeEnabled();
  expect(screen.getByRole('combobox', { name: 'Sort by' })).toBeEnabled();
  view.rerender(<App />);
  expect(screen.getByRole('option', { name: 'Drama' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Genre' })).toHaveValue('18');
  expect(
    screen.queryByText(/Genre filtering is temporarily unavailable/),
  ).not.toBeInTheDocument();
});

it('retries genre options locally and preserves the selected filter through failure and recovery', async () => {
  navigation.search = 'genreId=18';
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ items: [{ id: 18, name: 'Drama' }] }),
    });
  vi.stubGlobal('fetch', fetcher);
  render(<App genres={null} />);
  await screen.findByRole('searchbox');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText(/Genre options are still unavailable/);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('option', { name: 'Drama' });
  expect(screen.getByRole('combobox', { name: 'Genre' })).toHaveValue('18');
  expect(screen.getByRole('combobox', { name: 'Genre' })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});

it('validates URL controls and preserves their values through pagination', () => {
  expect(parseLibraryQuery(new URLSearchParams()).query).toEqual({
    collection: 'watchlist',
    page: '1',
    sort: 'updated',
  });
  for (const search of [
    'page=0',
    'collection=other',
    'sort=viewed',
    'page=1&page=2',
    'genreId=nope',
    'unknown=value',
  ])
    expect(parseLibraryQuery(new URLSearchParams(search)).invalid).toBe(true);
  expect(
    libraryHref({
      collection: 'watched',
      page: '2',
      q: 'A & B',
      genreId: '18',
      sort: 'viewed',
    }),
  ).toBe('/library?collection=watched&page=2&q=A+%26+B&genreId=18&sort=viewed');
});

it('commits title, genre and sort to the URL and resets pagination', async () => {
  const events = userEvent.setup();
  navigation.search = 'collection=watched&page=3';
  render(<App />);
  await screen.findByRole('article', { name: 'A story' });
  await events.type(screen.getByRole('searchbox'), 'A story');
  await events.selectOptions(
    screen.getByRole('combobox', { name: 'Genre' }),
    '18',
  );
  await events.selectOptions(
    screen.getByRole('combobox', { name: 'Sort by' }),
    'viewed',
  );
  expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
  expect(navigation.push).toHaveBeenCalledWith(
    '/library?collection=watched&q=A+story&genreId=18&sort=viewed',
    { scroll: false },
  );
  expect(screen.getAllByRole('link', { name: 'Favorites' })[0]).toHaveAttribute(
    'href',
    '/library?collection=favorites',
  );
});

it('restores controls on direct navigation and history changes', async () => {
  navigation.search = 'collection=watched&q=old&genreId=18&sort=viewed&page=2';
  const view = render(<App />);
  await screen.findByRole('searchbox');
  expect(screen.getByRole('searchbox')).toHaveValue('old');
  navigation.search = 'collection=favorites';
  view.rerender(<App />);
  await waitFor(() => expect(screen.getByRole('searchbox')).toHaveValue(''));
  expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveValue(
    'updated',
  );
  expect(
    screen.queryByRole('option', { name: 'Viewing date' }),
  ).not.toBeInTheDocument();
});

it('preserves query controls in page links', async () => {
  navigation.search = 'collection=favorites&q=story&sort=title';
  vi.mocked(libraryClient.collection).mockResolvedValue(page([entry()], 41));
  render(<App />);
  expect(await screen.findByRole('link', { name: 'Next' })).toHaveAttribute(
    'href',
    '/library?collection=favorites&page=2&q=story&sort=title',
  );
});

it('shows loading, confirmed empty, filtered no-results and stale-page recovery distinctly', async () => {
  let finish!: (value: ReturnType<typeof page>) => void;
  vi.mocked(libraryClient.collection).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<App />);
  await screen.findByRole('searchbox');
  expect(
    screen.getByRole('status', { name: 'Loading collection' }),
  ).toBeInTheDocument();
  await act(async () => finish(page([])));
  expect(
    await screen.findByText('Your next story starts here.'),
  ).toBeInTheDocument();
  expect(screen.getByTestId('atmosphere')).toHaveAttribute(
    'data-empty',
    'true',
  );
  expect(
    screen.queryByText('FRAME / YOUR PERSONAL COLLECTION'),
  ).not.toBeInTheDocument();
  expect(screen.getByText('Private to you').closest('nav')).toHaveAttribute(
    'aria-label',
    'Your collections',
  );
  vi.mocked(libraryClient.collection).mockResolvedValue(page([]));
  navigation.search = 'q=unknown';
  view.rerender(<App />);
  expect(await screen.findByText('No films found.')).toBeInTheDocument();
  expect(screen.getByTestId('atmosphere')).toHaveAttribute(
    'data-empty',
    'false',
  );
  navigation.search = 'page=3';
  vi.mocked(libraryClient.collection).mockResolvedValue(page([], 1, 3));
  view.rerender(<App />);
  expect(
    await screen.findByText('This page has no films.'),
  ).toBeInTheDocument();
  expect(screen.getByTestId('atmosphere')).toHaveAttribute(
    'data-populated',
    'true',
  );
});

it('keeps catalog failures as errors and offers retry and ordinary browsing', async () => {
  const events = userEvent.setup();
  navigation.search = 'q=story&sort=title';
  vi.mocked(libraryClient.collection)
    .mockRejectedValueOnce(
      new LibraryError('unavailable', 'CATALOG_UNAVAILABLE'),
    )
    .mockResolvedValueOnce(page());
  render(<App />);
  expect(
    await screen.findByText('Film details need a moment.'),
  ).toBeInTheDocument();
  expect(screen.queryByText('No films found.')).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Browse collection without filters' }),
  ).toHaveAttribute('href', '/library?collection=watchlist');
  await events.click(screen.getByRole('button', { name: /Try again/ }));
  expect(
    await screen.findByRole('article', { name: 'A story' }),
  ).toBeInTheDocument();
});

it('does not treat a general collection failure as empty', async () => {
  vi.mocked(libraryClient.collection).mockRejectedValue(
    new LibraryError('unavailable'),
  );
  render(<App />);
  expect(
    await screen.findByText('Your library is taking a moment.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('Your next story starts here.'),
  ).not.toBeInTheDocument();
  expect(screen.getByTestId('atmosphere')).toHaveAttribute(
    'data-empty',
    'false',
  );
});

it('allows the true-empty atmosphere for an unfiltered sorted collection', async () => {
  navigation.search = 'collection=watched&sort=title';
  vi.mocked(libraryClient.collection).mockResolvedValue(page([]));
  render(<App />);
  expect(
    await screen.findByText('Every film leaves a trace.'),
  ).toBeInTheDocument();
  expect(screen.getByTestId('atmosphere')).toHaveAttribute(
    'data-empty',
    'true',
  );
  expect(screen.getByRole('link', { name: /Discover films/ })).toHaveAttribute(
    'href',
    '/discover',
  );
});

it('keeps a safe Library return destination on anonymous sign-in', async () => {
  navigation.search = 'collection=watched&page=2&sort=viewed';
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  render(<App />);
  expect(await screen.findByRole('link', { name: /Sign in/ })).toHaveAttribute(
    'href',
    '/login?next=%2Flibrary%3Fcollection%3Dwatched%26page%3D2%26sort%3Dviewed',
  );
  expect(libraryClient.collection).not.toHaveBeenCalled();
});

it('sends independent membership patches and exposes optimistic pending feedback', async () => {
  const events = userEvent.setup();
  let finish!: (value: typeof member) => void;
  vi.mocked(libraryClient.patch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<App />);
  await events.click(
    await screen.findByRole('button', {
      name: 'More collection actions: A story',
    }),
  );
  await events.click(
    screen.getByRole('menuitemcheckbox', { name: 'Favorites' }),
  );
  await waitFor(() => expect(libraryClient.patch).toHaveBeenCalled());
  expect(libraryClient.patch).toHaveBeenCalledWith(
    7,
    { isFavorite: true },
    user.id,
    expect.any(AbortSignal),
  );
  expect(screen.getByText('Saving…')).toBeInTheDocument();
  await act(async () => {
    member.isFavorite = true;
    finish({ ...member });
  });
  await events.click(
    screen.getByRole('button', { name: 'More collection actions: A story' }),
  );
  await events.click(screen.getByRole('menuitemcheckbox', { name: 'Watched' }));
  await waitFor(() =>
    expect(libraryClient.patch).toHaveBeenLastCalledWith(
      7,
      { isWatched: true },
      user.id,
      expect.any(AbortSignal),
    ),
  );
  expect(member.viewedOn).toBeNull();
});

it('allows managing removed and unavailable metadata without invented titles or detail links', async () => {
  vi.mocked(libraryClient.collection).mockResolvedValue({
    ...page(),
    items: [{ ...entry(), movie: null, catalogStatus: 'removed' }],
  });
  const events = userEvent.setup();
  render(<App />);
  expect(
    await screen.findByRole('article', { name: 'Movie #7' }),
  ).toBeInTheDocument();
  expect(screen.getByText('No longer in the catalog')).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Explore Movie #7' }),
  ).not.toBeInTheDocument();
  await events.click(
    screen.getByRole('button', { name: 'Remove from Watchlist: Movie #7' }),
  );
  await waitFor(() =>
    expect(libraryClient.patch).toHaveBeenCalledWith(
      7,
      { inWatchlist: false },
      user.id,
      expect.any(AbortSignal),
    ),
  );
});

it('recovers failed membership reads without replaying the failed write', async () => {
  const events = userEvent.setup();
  vi.mocked(libraryClient.patch).mockRejectedValueOnce(
    new LibraryError('forbidden'),
  );
  render(<App />);
  await events.click(
    await screen.findByRole('button', {
      name: 'Remove from Watchlist: A story',
    }),
  );
  await screen.findByRole('button', { name: 'Refresh memberships' });
  await events.click(
    screen.getByRole('button', { name: 'Refresh memberships' }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Refresh memberships' }),
    ).not.toBeInTheDocument(),
  );
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
});

it('edits and clears only the viewing date, and restores focus after Escape', async () => {
  navigation.search = 'collection=watched';
  member.isWatched = true;
  const events = userEvent.setup();
  render(<App />);
  const edit = await screen.findByRole('button', {
    name: 'Edit viewing date: A story',
  });
  await events.click(edit);
  await events.type(screen.getByRole('textbox'), '2020-02-29');
  await events.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(libraryClient.patch).toHaveBeenLastCalledWith(
    7,
    { viewedOn: '2020-02-29' },
    user.id,
    expect.any(AbortSignal),
  );
  await events.click(
    screen.getByRole('button', { name: 'Edit viewing date: A story' }),
  );
  await events.click(screen.getByRole('button', { name: 'Clear date' }));
  expect(screen.getByRole('textbox', { name: /Or enter a date/ })).toHaveValue(
    '',
  );
  await events.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(libraryClient.patch).toHaveBeenLastCalledWith(
    7,
    { viewedOn: null },
    user.id,
    expect.any(AbortSignal),
  );
  await events.click(
    screen.getByRole('button', { name: 'Edit viewing date: A story' }),
  );
  await events.keyboard('{Escape}');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'More collection actions: A story' }),
    ).toHaveFocus(),
  );
  expect(libraryClient.patch).toHaveBeenCalledTimes(2);
});

it('does not fetch Library data for guests or unavailable accounts', async () => {
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  const view = render(<App />);
  await screen.findByRole('link', { name: /Sign in/ });
  expect(libraryClient.collection).not.toHaveBeenCalled();
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unavailable'));
  await act(() => auth.revalidate());
  view.rerender(<App />);
  expect(await screen.findByText('Let’s reconnect.')).toBeInTheDocument();
  expect(libraryClient.collection).not.toHaveBeenCalled();
});

it('returns keyboard focus to the collection heading after removing its final card', async () => {
  const events = userEvent.setup();
  vi.mocked(libraryClient.collection).mockImplementation(async () =>
    page(member.inWatchlist ? [entry()] : []),
  );
  render(<App />);
  await events.click(
    await screen.findByRole('button', {
      name: 'Remove from Watchlist: A story',
    }),
  );
  await screen.findByText('Your next story starts here.');
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Watchlist0' })).toHaveFocus(),
  );
});

it('retires a date draft and private cards on confirmed account loss', async () => {
  navigation.search = 'collection=watched';
  member.isWatched = true;
  const events = userEvent.setup();
  render(<App />);
  await events.click(
    await screen.findByRole('button', { name: 'Edit viewing date: A story' }),
  );
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  await act(() => auth.revalidate());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  expect(libraryClient.patch).not.toHaveBeenCalled();
});
