import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { StrictMode, useLayoutEffect, type ReactNode } from 'react';
import { AuthProvider, useAuth } from '../auth/provider';
import { authClient, AuthError } from '../auth/client';
import { LibraryProvider } from './provider';
import { libraryClient, LibraryError } from './client';
import { MembershipActions } from './membership-actions';
import { MovieCard } from '../movies/components/movie-card';
import { MovieResultsGrid } from '../movies/components/movie-results-grid';
import { movieFixtures } from '../movies/data/fixtures';

vi.mock('../auth/client', async (original) => ({
  ...(await original<typeof import('../auth/client')>()),
  authClient: { me: vi.fn() },
}));
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  libraryClient: { memberships: vi.fn(), patch: vi.fn() },
}));
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ui@example.invalid',
  displayName: 'UI',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const defaults = (id: number) => ({
  tmdbMovieId: id,
  inWatchlist: false,
  isFavorite: false,
  isWatched: false,
  viewedOn: null as string | null,
});
const movie = (id = 7) => ({
  ...movieFixtures[0],
  id: `tmdb:${id}`,
  tmdbMovieId: id,
  title: `Film ${id}`,
  detailPath: `/movies/${id}`,
});
let member = defaults(7);
let auth: ReturnType<typeof useAuth>;
function Capture() {
  const value = useAuth();
  useLayoutEffect(() => {
    auth = value;
  });
  return null;
}
function App({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <LibraryProvider>
        <Capture />
        {children}
      </LibraryProvider>
    </AuthProvider>
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/movies/7');
  member = defaults(7);
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(libraryClient.memberships).mockImplementation(async (ids) =>
    ids.map((id) => (id === 7 ? { ...member } : defaults(id))),
  );
  vi.mocked(libraryClient.patch).mockImplementation(async (_id, patch) => {
    Object.assign(member, patch);
    if (patch.isWatched === false) member.viewedOn = null;
    return { ...member };
  });
});

it('shows one gallery recovery action for failed reads and restores card actions in one batch', async () => {
  vi.mocked(libraryClient.memberships).mockRejectedValueOnce(
    new LibraryError('unavailable'),
  );
  render(
    <App>
      <MovieResultsGrid movies={[movie(), movie(8), movie(9)]} />
    </App>,
  );
  expect(
    await screen.findByText(
      'Some collection memberships could not be confirmed.',
    ),
  ).toBeVisible();
  expect(
    screen.getAllByRole('button', { name: 'Retry memberships' }),
  ).toHaveLength(1);
  expect(screen.queryByText('Memberships could not be confirmed.')).toBeNull();
  const button = screen.getByRole('button', {
    name: 'Checking Watchlist: Film 7',
  });
  expect(button).toBeDisabled();
  expect(button).not.toHaveAttribute('aria-pressed');
  expect(screen.getByRole('link', { name: /Explore Film 7/ })).toHaveAttribute(
    'href',
    '/movies/7',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry memberships' }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Retry memberships' }),
    ).toBeNull(),
  );
  expect(
    screen.getByRole('button', { name: 'Add to Watchlist: Film 7' }),
  ).toBeEnabled();
  expect(libraryClient.memberships).toHaveBeenCalledTimes(2);
});
it('keeps one recovery notice when a gallery retry also fails', async () => {
  vi.mocked(libraryClient.memberships)
    .mockRejectedValueOnce(new LibraryError('unavailable'))
    .mockRejectedValueOnce(new LibraryError('unavailable'));
  render(
    <App>
      <MovieResultsGrid movies={[movie(), movie(8)]} />
    </App>,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Retry memberships' }),
  );
  await waitFor(() =>
    expect(libraryClient.memberships).toHaveBeenCalledTimes(2),
  );
  expect(
    screen.getAllByText('Some collection memberships could not be confirmed.'),
  ).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: 'Retry memberships' }),
  ).toBeEnabled();
  expect(screen.queryByText('Memberships could not be confirmed.')).toBeNull();
});

it('batches and deduplicates IDs across real result cards and duplicate surfaces, reusing fresh cache on navigation', async () => {
  const view = render(
    <App>
      <MovieResultsGrid movies={[movie(), movie(8), movie(9)]} />
      <MovieCard movie={movie()} />
    </App>,
  );
  await waitFor(() =>
    expect(
      screen.getAllByRole('button', { name: 'Add to Watchlist: Film 7' })[0],
    ).toBeEnabled(),
  );
  expect(libraryClient.memberships).toHaveBeenCalledTimes(1);
  expect(libraryClient.memberships).toHaveBeenCalledWith(
    [7, 8, 9],
    user.id,
    expect.any(AbortSignal),
  );
  view.rerender(
    <App>
      <MembershipActions movieId={7} title="Film 7" presentation="detail" />
    </App>,
  );
  expect(
    screen.getByRole('button', { name: 'Add to Watchlist: Film 7' }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(libraryClient.memberships).toHaveBeenCalledTimes(1);
});

it('keeps unknown values unresolved, then shares optimistic and confirmed updates across compact and detail consumers', async () => {
  let read!: (items: ReturnType<typeof defaults>[]) => void;
  vi.mocked(libraryClient.memberships).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        read = resolve;
      }),
  );
  let save!: (item: typeof member) => void;
  vi.mocked(libraryClient.patch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        save = resolve;
      }),
  );
  render(
    <App>
      <MovieCard movie={movie()} />
      <MembershipActions movieId={7} title="Detail" presentation="detail" />
    </App>,
  );
  await screen.findByRole('button', { name: 'Checking Watchlist: Film 7' });
  expect(
    screen.getByRole('button', { name: 'Checking Watchlist: Film 7' }),
  ).not.toHaveAttribute('aria-pressed');
  await act(async () => read([{ ...member }]));
  const events = userEvent.setup();
  await events.click(
    await screen.findByRole('button', { name: 'Add to Watchlist: Film 7' }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Remove from Watchlist: Detail' }),
    ).toHaveAttribute('aria-pressed', 'true'),
  );
  expect(
    screen.getByRole('button', { name: 'Remove from Watchlist: Film 7' }),
  ).toBeDisabled();
  const pendingCard = screen.getByRole('button', {
    name: 'Remove from Watchlist: Film 7',
  });
  const pendingDetail = screen.getByRole('button', {
    name: 'Remove from Watchlist: Detail',
  });
  expect(
    pendingCard.querySelector('.lucide-loader-circle'),
  ).toBeInTheDocument();
  expect(
    pendingDetail.querySelector('.lucide-loader-circle'),
  ).toBeInTheDocument();
  expect(
    within(pendingDetail.parentElement!.parentElement!).getByRole('status'),
  ).toHaveClass('sr-only');
  expect(
    within(pendingCard.closest('[data-membership]')!).getByRole('status'),
  ).toHaveClass('sr-only');
  await act(async () => {
    member.inWatchlist = true;
    save({ ...member });
  });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Remove from Watchlist: Detail' }),
    ).toBeEnabled(),
  );
  await events.click(
    screen.getByRole('button', { name: 'Add to Favorites: Detail' }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Remove from Favorites: Detail' }),
    ).toBeEnabled(),
  );
  await events.click(
    screen.getByRole('button', { name: 'Add to Watched: Detail' }),
  );
  await screen.findByRole('button', { name: 'Edit viewing date: Detail' });
  expect(member).toMatchObject({
    inWatchlist: true,
    isFavorite: true,
    isWatched: true,
    viewedOn: null,
  });
  expect(
    vi.mocked(libraryClient.patch).mock.calls.map((call) => call[1]),
  ).toEqual([{ inWatchlist: true }, { isFavorite: true }, { isWatched: true }]);
});

it('opens independent compact actions without following the card link, including keyboard date access', async () => {
  const events = userEvent.setup();
  render(
    <App>
      <MovieCard movie={movie()} />
    </App>,
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'More collection actions: Film 7' }),
    ).toBeEnabled(),
  );
  const more = screen.getByRole('button', {
    name: 'More collection actions: Film 7',
  });
  expect(more.closest('a')).toBeNull();
  expect(screen.getByRole('link', { name: 'Explore Film 7' })).toHaveAttribute(
    'href',
    '/movies/7',
  );
  more.focus();
  await events.keyboard('{Enter}');
  await events.click(
    screen.getByRole('menuitemcheckbox', { name: 'Favorites' }),
  );
  await waitFor(() => expect(member.isFavorite).toBe(true));
  expect(member.inWatchlist).toBe(false);
  await events.click(more);
  await events.click(screen.getByRole('menuitemcheckbox', { name: 'Watched' }));
  await waitFor(() => expect(member.isWatched).toBe(true));
  await waitFor(() => expect(more).toBeEnabled());
  await events.click(more);
  await events.click(screen.getByRole('menuitem', { name: 'Viewing date' }));
  expect(screen.getByRole('textbox')).toHaveValue('');
  await events.keyboard('{Escape}');
  await waitFor(() => expect(more).toHaveFocus());
});

it('sets and edits the shared optional date from detail controls', async () => {
  const events = userEvent.setup();
  member.isWatched = true;
  render(
    <App>
      <MembershipActions movieId={7} title="Film 7" presentation="detail" />
    </App>,
  );
  const open = await screen.findByRole('button', {
    name: 'Edit viewing date: Film 7',
  });
  await events.click(open);
  expect(screen.getByRole('textbox')).toHaveValue('');
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '2020-02-29' },
  });
  await events.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(member.viewedOn).toBe('2020-02-29');
  await events.click(
    screen.getByRole('button', { name: 'Edit viewing date: Film 7' }),
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '2021-01-01' },
  });
  await events.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(member.viewedOn).toBe('2021-01-01'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(libraryClient.patch).toHaveBeenCalledTimes(2);
  expect(member.inWatchlist).toBe(false);
  expect(member.isFavorite).toBe(false);
});

it('clears and cancels the shared optional date from detail controls', async () => {
  const events = userEvent.setup();
  member.isWatched = true;
  member.viewedOn = '2021-01-01';
  render(
    <App>
      <MembershipActions movieId={7} title="Film 7" presentation="detail" />
    </App>,
  );
  await screen.findByRole('button', { name: 'Edit viewing date: Film 7' });
  await events.click(
    screen.getByRole('button', { name: 'Edit viewing date: Film 7' }),
  );
  await events.click(screen.getByRole('button', { name: 'Clear date' }));
  expect(screen.getByRole('textbox', { name: /Or enter a date/ })).toHaveValue(
    '',
  );
  await events.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(member.viewedOn).toBeNull());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await events.click(
    screen.getByRole('button', { name: 'Edit viewing date: Film 7' }),
  );
  await events.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
  expect(member.inWatchlist).toBe(false);
  expect(member.isFavorite).toBe(false);
});

it.each(['watchlist', 'favorites', 'watched'] as const)(
  'keeps gallery date management in the menu with an inline entry only for %s when Watched',
  async (primary) => {
    member.inWatchlist = true;
    member.isFavorite = true;
    member.isWatched = true;
    member.viewedOn = '2020-02-29';
    const events = userEvent.setup();
    render(
      <App>
        <MembershipActions movieId={7} title="Film 7" primary={primary} />
      </App>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: 'More collection actions: Film 7',
        }),
      ).toBeEnabled(),
    );
    const more = screen.getByRole('button', {
      name: 'More collection actions: Film 7',
    });
    const date = screen.queryByRole('button', {
      name: 'Edit viewing date: Film 7',
    });
    if (primary === 'watched') expect(date).toHaveTextContent('2020');
    else expect(date).toBeNull();
    const button = screen.getByRole('button', {
      name: `Remove from ${primary === 'watchlist' ? 'Watchlist' : primary === 'favorites' ? 'Favorites' : 'Watched'}: Film 7`,
    });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button.querySelector('svg')).toHaveClass(
      primary === 'watched'
        ? 'lucide-circle-check'
        : `lucide-${primary === 'favorites' ? 'heart' : 'bookmark'}`,
    );
    await events.click(more);
    for (const name of ['Watchlist', 'Favorites', 'Watched'])
      expect(screen.getByRole('menuitemcheckbox', { name })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    await events.click(screen.getByRole('menuitem', { name: 'Viewing date' }));
    expect(screen.getByRole('textbox')).toHaveValue('2020-02-29');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await events.keyboard('{Escape}');
    await waitFor(() => expect(more).toHaveFocus());
    expect(libraryClient.patch).not.toHaveBeenCalled();
  },
);

it.each(['unauthenticated', 'unavailable'] as const)(
  'offers %s guidance without private reads or mutation replay',
  async (kind) => {
    vi.mocked(authClient.me).mockRejectedValue(new AuthError(kind));
    const events = userEvent.setup();
    render(
      <App>
        <MovieCard movie={movie()} />
      </App>,
    );
    const button = await screen.findByRole('button', {
      name: 'Add to Watchlist: Film 7',
    });
    await events.click(button);
    const dialog = screen.getByRole('dialog');
    if (kind === 'unauthenticated')
      expect(
        within(dialog).getByRole('link', { name: 'Sign in' }),
      ).toHaveAttribute('href', '/login?next=%2Fmovies%2F7');
    else
      expect(
        within(dialog).getByRole('button', { name: 'Check account again' }),
      ).toBeInTheDocument();
    expect(libraryClient.memberships).not.toHaveBeenCalled();
    expect(libraryClient.patch).not.toHaveBeenCalled();
    await events.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    vi.mocked(authClient.me).mockResolvedValue({ user });
    await act(() => auth.revalidate());
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Add to Watchlist: Film 7' }),
      ).toHaveAttribute('aria-pressed', 'false'),
    );
    expect(libraryClient.patch).not.toHaveBeenCalled();
  },
);

it('recovers failed memberships and writes without replaying the failed intent', async () => {
  vi.mocked(libraryClient.memberships).mockRejectedValueOnce(
    new LibraryError('unavailable'),
  );
  const events = userEvent.setup();
  render(
    <App>
      <MovieCard movie={movie()} />
    </App>,
  );
  await events.click(
    await screen.findByRole('button', { name: 'Refresh memberships' }),
  );
  vi.mocked(libraryClient.patch).mockRejectedValueOnce(
    new LibraryError('forbidden'),
  );
  await events.click(
    await screen.findByRole('button', { name: 'Add to Watchlist: Film 7' }),
  );
  await events.click(
    await screen.findByRole('button', { name: 'Refresh memberships' }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Refresh memberships' }),
    ).toBeNull(),
  );
  expect(libraryClient.patch).toHaveBeenCalledTimes(1);
  expect(member.inWatchlist).toBe(false);
});

it('removes private selected state and an open date draft on account replacement', async () => {
  member.isWatched = true;
  member.inWatchlist = true;
  const events = userEvent.setup();
  render(
    <App>
      <MembershipActions movieId={7} title="Film 7" presentation="detail" />
    </App>,
  );
  await events.click(
    await screen.findByRole('button', { name: 'Edit viewing date: Film 7' }),
  );
  vi.mocked(authClient.me).mockResolvedValue({
    user: { ...user, id: '22222222-2222-4222-8222-222222222222' },
  });
  member = defaults(7);
  await act(() => auth.revalidate());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Add to Watchlist: Film 7' }),
    ).toHaveAttribute('aria-pressed', 'false'),
  );
  expect(libraryClient.memberships).toHaveBeenLastCalledWith(
    [7],
    '22222222-2222-4222-8222-222222222222',
    expect.any(AbortSignal),
  );
});

it('keeps decorative fixture imagery free of membership controls', () => {
  render(<MovieCard movie={movieFixtures[0]} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(libraryClient.memberships).not.toHaveBeenCalled();
});

it('settles cancellable membership reads through StrictMode effect replay', async () => {
  // Bound a regression's identity-retirement loop so this test fails instead
  // of starving the worker's timeout timer with repeated microtasks.
  vi.mocked(authClient.me).mockImplementation(async () => {
    if (vi.mocked(authClient.me).mock.calls.length > 4)
      throw new AuthError('unavailable');
    return { user };
  });
  vi.mocked(libraryClient.memberships).mockImplementation(
    (ids, _user, signal) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(ids.map(defaults)), 10);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new LibraryError('unavailable'));
          },
          { once: true },
        );
      }),
  );
  render(
    <StrictMode>
      <App>
        <MovieCard movie={movie()} />
        <MovieCard movie={movie(8)} />
      </App>
    </StrictMode>,
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Add to Watchlist: Film 7' }),
    ).toBeEnabled(),
  );
  expect(
    screen.getByRole('button', { name: 'Add to Watchlist: Film 8' }),
  ).toBeEnabled();
});

it('opens anonymous More guidance without a competing menu and restores keyboard focus', async () => {
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  const events = userEvent.setup();
  render(
    <App>
      <MovieCard movie={movie()} />
    </App>,
  );
  const more = await screen.findByRole('button', {
    name: 'More collection actions: Film 7',
  });
  await waitFor(() => expect(more).toBeEnabled());
  more.focus();
  await events.keyboard('{Enter}');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  await events.keyboard('{Escape}');
  await waitFor(() => expect(more).toHaveFocus());
  expect(libraryClient.memberships).not.toHaveBeenCalled();
});

it('reuses Watchlist-only actions without exposing duplicate menus or other collection controls', async () => {
  window.history.replaceState(null, '', '/for-you');
  render(
    <App>
      <MembershipActions movieId={7} title="Film 7" presentation="watchlist" />
    </App>,
  );
  const button = await screen.findByRole('button', {
    name: 'Add to Watchlist: Film 7',
  });
  await waitFor(() => expect(button).toBeEnabled());
  expect(button).toHaveTextContent('Watchlist');
  expect(
    screen.queryByRole('button', { name: /More collection actions/ }),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: /Add to Favorites/ })).toBeNull();
  button.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() =>
    expect(libraryClient.patch).toHaveBeenCalledWith(
      7,
      { inWatchlist: true },
      user.id,
      expect.any(AbortSignal),
    ),
  );
  await screen.findByRole('button', { name: 'Remove from Watchlist: Film 7' });
});

it('Watchlist-only anonymous guidance preserves the For You sign-in return destination', async () => {
  window.history.replaceState(null, '', '/for-you');
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  render(
    <App>
      <MembershipActions movieId={7} title="Film 7" presentation="watchlist" />
    </App>,
  );
  const button = await screen.findByRole('button', {
    name: 'Add to Watchlist: Film 7',
  });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login?next=%2Ffor-you',
  );
  expect(libraryClient.patch).not.toHaveBeenCalled();
});
