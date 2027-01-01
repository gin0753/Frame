import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import {
  movieSummarySchema,
  type RecommendationResponse,
} from '@frame/contracts';
import { ForYou } from './for-you';
import { LibraryError } from '@/features/library/client';
const mock = vi.hoisted(() => ({
  status: 'authenticated',
  userId: 'owner',
  generation: 1,
  data: undefined as RecommendationResponse | undefined,
  pending: false,
  error: false,
  fetching: false,
  errorCode: 'CATALOG_UNAVAILABLE',
  preferenceError: false,
  preferenceRetry: vi.fn(),
  savedGenres: [878] as number[],
  preferenceSave: vi.fn(),
  membership: vi.fn(),
  membershipGroup: vi.fn(),
  retry: vi.fn(),
  recommendationRead: vi.fn(),
  requestSelection: vi.fn(),
  selections: new Map<string, RecommendationResponse>(),
  revision: 1,
}));
vi.mock('@/features/auth/provider', () => ({
  useAuth: () => ({
    state: { status: mock.status },
    scope: { userId: mock.userId, generation: mock.generation },
    revalidate: mock.retry,
  }),
}));
vi.mock('@/features/recommendations/hooks', () => ({
  useRecommendations: (
    limit: number,
    excludeIds: readonly number[] = [],
    sourcePage = 1,
  ) => {
    mock.recommendationRead(limit, excludeIds, sourcePage);
    return {
      data: mock.selections.get(excludeIds.join(',')) ?? mock.data,
      dataUpdatedAt: mock.revision,
      isPending: mock.pending,
      isError: mock.error,
      error: mock.error
        ? new LibraryError('unavailable', mock.errorCode)
        : null,
      isFetching: mock.fetching,
      refetch: mock.retry,
      requestSelection: mock.requestSelection,
    };
  },
  useGenrePreferences: () => ({
    data: { genreIds: mock.savedGenres },
    pending: false,
    save: mock.preferenceSave,
    isPending: false,
    isError: mock.preferenceError,
    isFetching: false,
    refetch: mock.preferenceRetry,
  }),
}));
vi.mock('@/features/library/membership-actions', () => ({
  MembershipActions: (props: {
    movieId: number;
    title: string;
    presentation: string;
  }) => {
    mock.membership(props);
    return <button aria-label="Watchlist">Watchlist</button>;
  },
}));
vi.mock('@/features/library/hooks', () => ({
  useLibraryMemberships: (ids: number[]) => {
    mock.membershipGroup(ids);
    return { items: [] };
  },
}));
vi.mock('@/components/layout/header', () => ({ Header: () => <header /> }));
vi.mock('@/state/motion-preference', () => ({
  useMotionPreference: () => ({ disabled: true }),
}));
vi.mock('next/image', () => ({
  default: () => <span data-testid="artwork" />,
}));
function response(): RecommendationResponse {
  const movie = (id: number) =>
    movieSummarySchema.parse({
      id,
      source: 'tmdb',
      title: `Film ${id}`,
      releaseDate: null,
      posterUrl: null,
      backdropUrl: null,
      genreIds: [878],
      voteAverage: null,
      voteCount: 0,
      overview: null,
      externalUrl: `https://www.themoviedb.org/movie/${id}`,
      attribution: {
        provider: 'tmdb',
        sourceUrl: `https://www.themoviedb.org/movie/${id}`,
      },
    });
  return {
    items: [
      { movie: movie(9), reason: { code: 'EXPLICIT_GENRE', genreId: 878 } },
      {
        movie: movie(2),
        reason: {
          code: 'HIGH_RATING_SEED',
          tmdbMovieId: 5,
          title: 'A seed film',
        },
      },
    ],
    limit: 12,
    mode: 'personalized',
    completeness: 'complete',
    nextSourcePage: 1,
  };
}
function view() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ForYou />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    'IntersectionObserver',
    vi.fn(function () {
      return { observe: vi.fn(), disconnect: vi.fn() };
    }),
  );
  mock.status = 'authenticated';
  mock.userId = 'owner';
  mock.data = response();
  mock.pending = false;
  mock.error = false;
  mock.fetching = false;
  mock.generation = 1;
  mock.errorCode = 'CATALOG_UNAVAILABLE';
  mock.preferenceError = false;
  mock.preferenceRetry.mockClear();
  mock.savedGenres = [878];
  mock.preferenceSave.mockReset();
  mock.preferenceSave.mockImplementation(
    async (input: { genreIds: number[] }) => {
      mock.savedGenres = [...input.genreIds].sort((a, b) => a - b);
      return { genreIds: mock.savedGenres };
    },
  );
  mock.membership.mockClear();
  mock.retry.mockClear();
  mock.recommendationRead.mockClear();
  mock.requestSelection.mockReset();
  mock.selections.clear();
  mock.revision = 1;
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ items: [{ id: 878, name: 'Science Fiction' }] }),
      ),
  );
});
afterEach(() => vi.unstubAllGlobals());
it('preserves server order, selects first, switches locally and uses Movie Details', async () => {
  view();
  const panel = screen.getByRole('region', { name: 'Browse recommendations' });
  const choices = within(panel)
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-pressed'));
  expect(choices[0]).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('heading', { name: 'Film 9' })).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.getAllByText('Matches your selected interest in Science Fiction'),
    ).toHaveLength(2),
  );
  const before = vi.mocked(fetch).mock.calls.length;
  fireEvent.click(choices[1]);
  expect(screen.getByRole('heading', { name: 'Film 2' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Explore film' })).toHaveAttribute(
    'href',
    '/movies/2',
  );
  expect(
    screen.getAllByText('Because you highly rated A seed film'),
  ).toHaveLength(2);
  expect(vi.mocked(fetch).mock.calls.length).toBe(before);
});
it.each([
  ['complete', 'A little more to discover.'],
  ['partial', 'Your selection is incomplete.'],
] as const)('distinguishes %s empty results', (completeness, heading) => {
  mock.data = { ...response(), items: [], completeness };
  view();
  expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
});
it('distinguishes initial loading and unavailable with retry', () => {
  mock.data = undefined;
  mock.pending = true;
  const instance = view();
  expect(
    screen.getByRole('heading', { name: 'Finding your next film.' }),
  ).toBeInTheDocument();
  mock.pending = false;
  mock.error = true;
  instance.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ForYou />
    </QueryClientProvider>,
  );
  expect(
    screen.getByRole('heading', { name: 'The films can wait a moment.' }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mock.retry).toHaveBeenCalledOnce();
});
it('retains usable results during refresh and partial failures', () => {
  mock.fetching = true;
  mock.data!.completeness = 'partial';
  view();
  expect(
    within(
      screen.getByRole('region', { name: 'Browse recommendations' }),
    ).getByRole('status'),
  ).toHaveTextContent('Refreshing…');
  expect(
    screen.getByText(/Some sources could not be loaded/),
  ).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Film 9' })).toBeInTheDocument();
});
it('never presents stale private films after identity becomes unavailable', () => {
  mock.status = 'unavailable';
  mock.userId = '';
  view();
  expect(screen.queryByText('Film 9')).not.toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Reconnect to your selection.' }),
  ).toBeInTheDocument();
});
it('uses neutral negative-only and generic copy', () => {
  mock.data!.mode = 'negative_only';
  const instance = view();
  expect(
    screen.getByText('New films to explore, with your preferences in mind.'),
  ).toBeInTheDocument();
  mock.data!.mode = 'generic';
  instance.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ForYou />
    </QueryClientProvider>,
  );
  expect(
    screen.getByText('Start exploring. Your taste can shape what comes next.'),
  ).toBeInTheDocument();
});
it('opens confirmed preferences as a separate draft, cancels without saving and restores focus', async () => {
  view();
  await screen.findAllByText(
    'Matches your selected interest in Science Fiction',
  );
  const trigger = screen.getByRole('button', { name: 'Genre preferences' });
  await userEvent.click(trigger);
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByRole('button', { name: 'Science Fiction' }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear all' }));
  expect(within(dialog).getByText('0 of 3 selected')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(mock.savedGenres).toEqual([878]);
  expect(mock.preferenceSave).not.toHaveBeenCalled();
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('uses the shared top-level container without a Sidebar', () => {
  view();
  expect(screen.getByRole('main')).toHaveClass('container-shell');
  expect(
    screen.queryByRole('navigation', { name: 'Film navigation' }),
  ).not.toBeInTheDocument();
});

it('distinguishes session checking from movie loading and hides retired private data', () => {
  mock.status = 'loading';
  mock.userId = '';
  view();
  expect(
    screen.getByRole('heading', { name: 'Checking your session.' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('Film 9')).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Your account could not be verified/),
  ).not.toBeInTheDocument();
});

it('loads public discovery for confirmed anonymous visitors without personal reasons', async () => {
  mock.status = 'unauthenticated';
  mock.userId = '';
  const publicMovies = response().items.map((item) => item.movie);
  const fetcher = vi.fn(async (path: string | URL | Request) =>
    Response.json(
      String(path).includes('/genres')
        ? { items: [] }
        : {
            items: publicMovies,
            page: 1,
            pageSize: 20,
            totalPages: 1,
            totalResults: 2,
          },
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  view();
  await screen.findByRole('heading', { name: 'Film 9' });
  expect(screen.getAllByText('Trending on TMDB')).toHaveLength(3);
  expect(
    screen.getByText('A closer look at films to discover.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(/Your account could not be verified/),
  ).not.toBeInTheDocument();
  expect(
    fetcher.mock.calls.every(([path]) => !String(path).includes('/me')),
  ).toBe(true);
});

it('keeps preference failures local and uses the shared action buttons', () => {
  mock.preferenceError = true;
  view();
  expect(screen.getByRole('heading', { name: 'Film 9' })).toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Recommendation status' }),
  ).not.toBeInTheDocument();
  const retry = screen.getByRole('button', { name: 'Retry saved genres' });
  expect(retry).toHaveAttribute('data-slot', 'button');
  fireEvent.click(retry);
  expect(mock.preferenceRetry).toHaveBeenCalledOnce();
});

it('retains selected content after a failed same-account refresh and clears on a new scope', () => {
  const instance = view();
  fireEvent.click(screen.getByRole('button', { name: /Film 2/ }));
  mock.error = true;
  const rerender = () =>
    instance.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ForYou />
      </QueryClientProvider>,
    );
  rerender();
  expect(screen.getByRole('heading', { name: 'Film 2' })).toBeInTheDocument();
  expect(
    screen.getByText(/Showing the last available films/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Recommendation status' }),
  ).not.toBeInTheDocument();
  mock.userId = 'another-account';
  mock.generation++;
  mock.data = undefined;
  mock.pending = true;
  mock.error = false;
  rerender();
  expect(screen.queryByText('Film 2')).not.toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Finding your next film.' }),
  ).toBeInTheDocument();
});

it('does not attribute an internal API failure to movie providers', () => {
  mock.error = true;
  mock.data = undefined;
  mock.errorCode = 'INTERNAL_ERROR';
  view();
  expect(
    screen.getByRole('heading', { name: 'Your selection is unavailable.' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(/Movie sources are unavailable/),
  ).not.toBeInTheDocument();
});

function batchResponse(count: number, first = 1): RecommendationResponse {
  const base = response();
  return {
    ...base,
    limit: 24,
    items: Array.from({ length: count }, (_, index) => ({
      ...base.items[index % 2],
      movie: {
        ...base.items[index % 2].movie,
        id: index + first,
        title: `Film ${index + first}`,
      },
    })),
  };
}

it('limits membership reads to the selected three-film group across batches', () => {
  mock.data = batchResponse(24);
  view();
  expect(mock.membershipGroup).toHaveBeenLastCalledWith([1, 2, 3]);
  fireEvent.click(screen.getByRole('button', { name: /Film 4/ }));
  expect(mock.membershipGroup).toHaveBeenLastCalledWith([4, 5, 6]);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(mock.membershipGroup).toHaveBeenLastCalledWith([13, 14, 15]);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(mock.membershipGroup).toHaveBeenLastCalledWith([1, 2, 3]);
});

it('keeps current films while pending, blocks duplicate requests and resets to batch one on replacement', async () => {
  mock.data = batchResponse(24);
  let finish!: (value: RecommendationResponse) => void;
  mock.requestSelection.mockImplementation((ids: number[]) =>
    new Promise<RecommendationResponse>((resolve) => {
      finish = resolve;
    }).then((value) => {
      mock.selections.set(ids.join(','), value);
      return value;
    }),
  );
  view();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  const button = screen.getByRole('button', { name: 'New Selection' });
  button.focus();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(mock.requestSelection).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Finding films…' })).toBeDisabled();
  expect(screen.getByRole('heading', { name: 'Film 13' })).toBeInTheDocument();
  expect(mock.requestSelection.mock.calls[0][0]).toEqual(
    Array.from({ length: 24 }, (_, i) => i + 1),
  );
  finish(batchResponse(24, 25));
  await screen.findByRole('heading', { name: 'Film 25' });
  expect(screen.getByRole('button', { name: 'New Selection' })).toBe(button);
  await waitFor(() => expect(button).toHaveFocus());
  expect(screen.getByText('1–12 of 24')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
});

it('retains films on provider failure and true exhaustion without silently repeating or rotating history', async () => {
  mock.data = batchResponse(24);
  mock.requestSelection.mockRejectedValueOnce(
    new Error('provider unavailable'),
  );
  view();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/New films could not be loaded/);
  expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeEnabled();
  mock.requestSelection.mockResolvedValueOnce({
    ...batchResponse(0),
    completeness: 'complete',
    nextSourcePage: 1,
  });
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/Bounded exploration is exhausted/);
  expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeDisabled();
  expect(mock.requestSelection.mock.calls[1][0]).toEqual(
    mock.requestSelection.mock.calls[0][0],
  );
});

it('distinguishes partial empty from exhaustion and allows an explicit same-exclusions retry', async () => {
  mock.data = batchResponse(24);
  mock.requestSelection.mockResolvedValue({
    ...batchResponse(0),
    completeness: 'partial',
  });
  view();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/No new films were found in this partial selection/);
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await waitFor(() => expect(mock.requestSelection).toHaveBeenCalledTimes(2));
  expect(mock.requestSelection.mock.calls[1][0]).toEqual(
    mock.requestSelection.mock.calls[0][0],
  );
});

it('accepts new nonempty partial results with truthful partial status', async () => {
  mock.data = batchResponse(24);
  mock.requestSelection.mockImplementation(async (ids: number[]) => {
    const value = { ...batchResponse(6, 25), completeness: 'partial' as const };
    mock.selections.set(ids.join(','), value);
    return value;
  });
  view();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByRole('heading', { name: 'Film 25' });
  expect(
    screen.getByText(/Some sources could not be loaded/),
  ).toBeInTheDocument();
  expect(screen.getByText('1–6 of 6')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeEnabled();
});

it('bounds history to the current and preceding two selections and clears it on identity change', async () => {
  mock.data = batchResponse(24);
  let first = 25;
  mock.requestSelection.mockImplementation(async (ids: number[]) => {
    const value = batchResponse(24, first);
    first += 24;
    mock.selections.set(ids.join(','), value);
    return value;
  });
  const instance = view();
  for (const expected of [25, 49, 73, 97]) {
    fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
    await screen.findByRole('heading', { name: `Film ${expected}` });
  }
  expect(
    mock.requestSelection.mock.calls.map((call) => call[0].length),
  ).toEqual([24, 48, 72, 72]);
  expect(mock.requestSelection.mock.calls[3][0]).toEqual(
    Array.from({ length: 72 }, (_, i) => i + 25),
  );
  mock.userId = 'other';
  mock.generation++;
  mock.data = batchResponse(24, 201);
  instance.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ForYou />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await waitFor(() => expect(mock.requestSelection).toHaveBeenCalledTimes(5));
  expect(mock.requestSelection.mock.calls[4][0]).toEqual(
    Array.from({ length: 24 }, (_, i) => i + 201),
  );
});

it('aborts a retired selection request and ignores its late result after account switch', async () => {
  mock.data = batchResponse(24);
  let finish!: (value: RecommendationResponse) => void;
  mock.requestSelection.mockImplementation(
    () =>
      new Promise<RecommendationResponse>((resolve) => {
        finish = resolve;
      }),
  );
  const instance = view();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  const signal = mock.requestSelection.mock.calls[0][1] as AbortSignal;
  mock.userId = 'other';
  mock.generation++;
  mock.data = batchResponse(24, 201);
  instance.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ForYou />
    </QueryClientProvider>,
  );
  expect(signal.aborted).toBe(true);
  finish(batchResponse(24, 25));
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { name: 'Film 201' }),
    ).toBeInTheDocument(),
  );
  expect(screen.queryByText('Film 25')).not.toBeInTheDocument();
});

it('anonymous New Selection uses only unused already-fetched candidates and stops at exhaustion', async () => {
  mock.status = 'unauthenticated';
  mock.userId = '';
  const films = batchResponse(24).items.map((item) => item.movie);
  const fetcher = vi.fn(async (path: string) =>
    Response.json(
      path.includes('/genres')
        ? { items: [] }
        : {
            items: path.includes('/popular')
              ? [
                  ...films.slice(10, 20),
                  ...batchResponse(10, 25).items.map((item) => item.movie),
                ]
              : films.slice(0, 20),
            page: 1,
            pageSize: 20,
            totalPages: 1,
            totalResults: 20,
          },
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  view();
  await screen.findByRole('heading', { name: 'Film 1' });
  const calls = fetcher.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByRole('heading', { name: 'Film 29' });
  expect(
    screen.getAllByText('Popular with TMDB audiences').length,
  ).toBeGreaterThan(0);
  expect(fetcher).toHaveBeenCalledTimes(calls);
  expect(mock.requestSelection).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/Bounded exploration is exhausted/);
  expect(screen.getByRole('heading', { name: 'Film 29' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(calls);
});

it.each([1, 12, 13, 24])(
  'browses %i results in local batches with keyboard controls and no data requests',
  async (count) => {
    mock.data = batchResponse(count);
    view();
    expect(mock.recommendationRead).toHaveBeenCalledWith(24, [], 1);
    const choices = () =>
      screen
        .getAllByRole('button')
        .filter((button) => button.hasAttribute('aria-pressed'));
    expect(choices()).toHaveLength(Math.min(count, 12));
    expect(
      screen.getByText(`1–${Math.min(count, 12)} of ${count}`),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
    const navigation = screen.getByRole('navigation', {
      name: 'Recommendation batches',
    });
    const footer = navigation.parentElement;
    expect(footer?.tagName).toBe('FOOTER');
    expect(screen.queryByText(/Select to preview/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Explore Discover' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' }).textContent).toBe(
      '',
    );
    if (count <= 12) {
      expect(
        within(navigation).getByRole('button', { name: 'Previous' }),
      ).toBeDisabled();
      expect(
        within(navigation).getByRole('button', { name: 'Next' }),
      ).toBeDisabled();
      return;
    }
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const requests = vi.mocked(fetch).mock.calls.length;
    const next = screen.getByRole('button', { name: 'Next' });
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(
      screen.queryByRole('link', { name: 'Explore Discover' }),
    ).not.toBeInTheDocument();
    next.focus();
    const list = screen.getByRole('region', { name: 'Recommendation films' });
    list.scrollTop = 100;
    await userEvent.setup().keyboard('{Enter}');
    expect(list.scrollTop).toBe(0);
    expect(navigation.parentElement).toBe(footer);
    expect(screen.getByText(`13–${count} of ${count}`)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Film 13' }),
    ).toBeInTheDocument();
    expect(choices()).toHaveLength(count - 12);
    expect(next).toBeDisabled();
    expect(
      screen.queryByRole('link', { name: 'Explore Discover' }),
    ).not.toBeInTheDocument();
    list.scrollTop = 100;
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(list.scrollTop).toBe(0);
    expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.length).toBe(requests);
    expect(mock.retry).not.toHaveBeenCalled();
  },
);

it('retains selection on refresh, clamps removed results, follows moved films and resets batches on account change', () => {
  mock.data = batchResponse(24);
  const instance = view();
  const client = new QueryClient();
  const refresh = () =>
    instance.rerender(
      <QueryClientProvider client={client}>
        <ForYou />
      </QueryClientProvider>,
    );
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('button', { name: /Film 24/ }));
  mock.fetching = true;
  refresh();
  expect(screen.getByRole('heading', { name: 'Film 24' })).toBeInTheDocument();
  mock.data = batchResponse(13);
  mock.data.completeness = 'partial';
  refresh();
  expect(screen.getByRole('heading', { name: 'Film 13' })).toBeInTheDocument();
  expect(screen.getByText('13–13 of 13')).toBeInTheDocument();
  // A retained selected film may move across a batch boundary on server refresh.
  mock.data = {
    ...mock.data,
    items: [mock.data.items[12], ...mock.data.items.slice(0, 12)],
  };
  refresh();
  expect(screen.getByRole('heading', { name: 'Film 13' })).toBeInTheDocument();
  expect(screen.getByText('1–12 of 13')).toBeInTheDocument();
  mock.userId = 'another-account';
  mock.generation++;
  mock.data = batchResponse(24);
  refresh();
  expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  mock.data = batchResponse(6);
  refresh();
  expect(screen.getByText('1–6 of 6')).toBeInTheDocument();
});

it('caps every source window at three successful selections, advances monotonically and never cycles as history rolls', async () => {
  mock.data = batchResponse(24);
  let first = 25;
  mock.requestSelection.mockImplementation(
    async (ids: number[], _signal: AbortSignal, page: number) => {
      const value = { ...batchResponse(24, first), nextSourcePage: page };
      first += 24;
      mock.selections.set(ids.join(','), value);
      return value;
    },
  );
  view();
  for (const expected of [25, 49, 73, 97, 121, 145, 169, 193]) {
    fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
    await screen.findByRole('heading', { name: 'Film ' + expected });
  }
  expect(mock.requestSelection.mock.calls.map((call) => call[2])).toEqual([
    1, 1, 2, 2, 2, 3, 3, 3,
  ]);
  expect(
    mock.requestSelection.mock.calls.every((call) => call[0].length <= 72),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/Bounded exploration is exhausted/);
  expect(mock.requestSelection).toHaveBeenCalledTimes(8);
  expect(screen.getByRole('heading', { name: 'Film 193' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeDisabled();
});

it('retains a complete empty window, waits for another explicit action and retries partial/failing pages without consuming a success', async () => {
  mock.data = batchResponse(24);
  mock.requestSelection.mockResolvedValueOnce({
    ...batchResponse(0),
    nextSourcePage: 2,
  });
  view();
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/No new films in this window/);
  expect(mock.requestSelection).toHaveBeenCalledOnce();
  expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
  mock.requestSelection.mockRejectedValueOnce(new Error('unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/New films could not be loaded/);
  mock.requestSelection.mockResolvedValueOnce({
    ...batchResponse(0),
    nextSourcePage: 2,
    completeness: 'partial',
  });
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/No new films were found in this partial selection/);
  expect(screen.getByRole('button', { name: 'New Selection' })).toBeEnabled();
  mock.requestSelection.mockImplementation(async (ids: number[]) => {
    const value = { ...batchResponse(12, 25), nextSourcePage: 2 };
    mock.selections.set(ids.join(','), value);
    return value;
  });
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByRole('heading', { name: 'Film 25' });
  expect(mock.requestSelection.mock.calls.map((call) => call[2])).toEqual([
    1, 2, 2, 2,
  ]);
});

it('anonymous exhaustion advances to Popular pages two and three only on explicit action', async () => {
  mock.status = 'unauthenticated';
  mock.userId = '';
  const fetcher = vi.fn(async (path: string) => {
    if (path.includes('/genres')) return Response.json({ items: [] });
    const page = Number(path.split('page=')[1] ?? 1);
    return Response.json({
      page,
      pageSize: 20,
      totalPages: 500,
      totalResults: 10000,
      items: batchResponse(20, (page - 1) * 20 + 1).items.map(
        (item) => item.movie,
      ),
    });
  });
  vi.stubGlobal('fetch', fetcher);
  view();
  await screen.findByRole('heading', { name: 'Film 1' });
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByRole('heading', { name: 'Film 21' });
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByRole('heading', { name: 'Film 41' });
  fireEvent.click(screen.getByRole('button', { name: 'New Selection' }));
  await screen.findByText(/Bounded exploration is exhausted/);
  expect(
    fetcher.mock.calls
      .filter((call) => !call[0].includes('/genres'))
      .map((call) => call[0]),
  ).toEqual([
    '/api/v1/movies/trending',
    '/api/v1/movies/popular',
    '/api/v1/movies/popular?page=2',
    '/api/v1/movies/popular?page=3',
  ]);
  expect(screen.getByRole('heading', { name: 'Film 41' })).toBeInTheDocument();
  expect(mock.requestSelection).not.toHaveBeenCalled();
});

it('supports three highlighted genre choices, preserves drafts/confirmed state on failure and retries persistence', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        items: [
          { id: 878, name: 'Science Fiction' },
          { id: 18, name: 'Drama' },
          { id: 35, name: 'Comedy' },
          { id: 28, name: 'Action' },
        ],
      }),
    ),
  );
  view();
  await screen.findAllByText(
    'Matches your selected interest in Science Fiction',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Genre preferences' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Drama' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Comedy' }));
  expect(within(dialog).getByRole('button', { name: 'Action' })).toBeDisabled();
  expect(within(dialog).getByText('3 of 3 selected')).toBeInTheDocument();
  expect(dialog.querySelector('button[aria-pressed="true"] svg')).toBeNull();
  mock.preferenceSave.mockRejectedValueOnce(new Error('unavailable'));
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Save preferences' }),
  );
  await within(dialog).findByText(/Could not save your preferences/);
  expect(mock.savedGenres).toEqual([878]);
  expect(within(dialog).getByRole('button', { name: 'Drama' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Save preferences' }),
  );
  await screen.findByText('Genre preferences saved.');
  expect(
    screen.getByRole('button', { name: 'Dismiss notification' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Genre preferences saved.').closest('aside'),
  ).toContainElement(
    screen.getByRole('button', { name: 'Dismiss notification' }),
  );
  expect(mock.savedGenres).toEqual([18, 35, 878]);
  fireEvent.click(screen.getByRole('button', { name: 'Genre preferences' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Clear all',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));
  await screen.findByText('Genre preferences cleared.');
  expect(mock.savedGenres).toEqual([]);
});

it('locks duplicate saves and dismissal while pending, and permits clearing without a genre dictionary', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new Error('provider unavailable')),
  );
  let finish!: (value: { genreIds: number[] }) => void;
  mock.preferenceSave.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  view();
  fireEvent.click(screen.getByRole('button', { name: 'Genre preferences' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByRole('button', { name: 'Save preferences' }),
  ).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear all' }));
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Save preferences' }),
  );
  fireEvent.click(within(dialog).getByRole('button', { name: /Saving/ }));
  expect(
    within(dialog).getByRole('button', { name: /Saving/ }),
  ).toHaveAttribute('aria-busy', 'true');
  expect(mock.preferenceSave).toHaveBeenCalledOnce();
  expect(mock.preferenceSave).toHaveBeenCalledWith({ genreIds: [] });
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(dialog).toBeInTheDocument();
  finish({ genreIds: [] });
  await screen.findByText('Genre preferences cleared.');
});

it('reuses the Watchlist control for each selected movie and follows confirmed removal across the final batch', () => {
  mock.data = batchResponse(13);
  const instance = view();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(mock.membership).toHaveBeenLastCalledWith(
    expect.objectContaining({ movieId: 13, presentation: 'watchlist' }),
  );
  mock.data = batchResponse(12);
  instance.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ForYou />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('heading', { name: 'Film 1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
});

it('retires an unsaved or pending genre editor on account switch without publishing late feedback', async () => {
  let finish!: (value: { genreIds: number[] }) => void;
  mock.preferenceSave.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const instance = view();
  fireEvent.click(screen.getByRole('button', { name: 'Genre preferences' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));
  mock.userId = 'other';
  mock.generation++;
  mock.savedGenres = [35];
  instance.rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ForYou />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  finish({ genreIds: [] });
  await waitFor(() =>
    expect(
      screen.queryByText('Genre preferences cleared.'),
    ).not.toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Genre preferences' }));
  expect(
    within(screen.getByRole('dialog')).getByText('1 of 3 selected'),
  ).toBeInTheDocument();
  expect(mock.savedGenres).toEqual([35]);
});
