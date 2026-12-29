// Membership UI is covered with the real providers in movie-membership.test.tsx.
vi.mock('@/features/library/gallery-memberships', () => ({
  GalleryMemberships: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/features/library/membership-actions', () => ({
  MembershipActions: () => null,
}));
vi.mock('@/components/visual/catalog-atmosphere', () => ({
  CatalogAtmosphere: ({ mode }: { mode: string }) => (
    <div data-testid="catalog-atmosphere" data-mode={mode} />
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi, beforeEach } from 'vitest';
import { setImmediate } from 'node:timers/promises';
const requestMode = vi.hoisted(() => ({ document: false }));
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers({
      'sec-fetch-dest': requestMode.document ? 'document' : 'empty',
    }),
}));
import { parseSearchParams } from '@/features/movies/data/search-params';
vi.mock('server-only', () => ({}));
vi.mock('@/features/auth/provider', () => ({
  useAuth: () => ({
    state: { status: 'unauthenticated' },
    logout: vi.fn(),
    revalidate: vi.fn(),
  }),
}));
vi.mock('@/lib/server/catalog', async (original) => ({
  ...(await original<typeof import('@/lib/server/catalog')>()),
  searchMovies: vi.fn(),
  getCatalogGenres: vi.fn(),
}));
import {
  CatalogReadError,
  searchMovies,
  getCatalogGenres,
} from '@/lib/server/catalog';
import SearchPage, { metadata } from './page';
import { SearchResults } from './search-results';
import { SearchField } from './search-field';

it('preserves later-page retry and unavailable-page recovery without awaiting Genres', async () => {
  vi.mocked(searchMovies).mockRejectedValueOnce(new CatalogReadError(429));
  const failure = render(
    await SearchResults({ q: 'Alien', requestedPage: '2' }),
  );
  expect(failure.container.querySelector('input[name="page"]')).toHaveValue(
    '2',
  );
  failure.unmount();
  vi.mocked(searchMovies).mockResolvedValueOnce({
    page: 4,
    pageSize: 20,
    totalPages: 3,
    totalResults: 60,
    items: [],
  });
  render(await SearchResults({ q: 'Alien', requestedPage: '4' }));
  expect(
    screen.getByRole('link', { name: 'Return to page 1' }),
  ).toHaveAttribute('href', '/search?q=Alien');
  expect(
    screen.queryByRole('navigation', { name: 'Movie result pages' }),
  ).toBeNull();
});

beforeEach(() => {
  vi.resetAllMocks();
  requestMode.document = false;
  vi.mocked(getCatalogGenres).mockResolvedValue({ items: [] });
});
const page = {
  page: 1,
  pageSize: 20 as const,
  totalPages: 0,
  totalResults: 0,
  items: [],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  return { promise, resolve, reject };
}

const populatedPage: Awaited<ReturnType<typeof searchMovies>> = {
  ...page,
  totalPages: 1,
  totalResults: 1,
  items: [
    {
      id: 42,
      source: 'tmdb',
      title: 'Alien',
      releaseDate: '1979-05-25',
      posterUrl: null,
      backdropUrl: null,
      genreIds: [18],
      voteAverage: null,
      voteCount: 0,
      overview: null,
      externalUrl: 'https://www.themoviedb.org/movie/42',
      attribution: {
        provider: 'tmdb',
        sourceUrl: 'https://www.themoviedb.org/movie/42',
      },
    },
  ],
};

it('completes native document results before returning the page', async () => {
  requestMode.document = true;
  const response = deferred<Awaited<ReturnType<typeof searchMovies>>>();
  vi.mocked(searchMovies).mockReturnValueOnce(response.promise);
  let finished = false;
  const document = SearchPage({
    searchParams: Promise.resolve({ q: 'Alien', page: '2' }),
  }).then((value) => {
    finished = true;
    return value;
  });
  await setImmediate();
  expect(searchMovies).toHaveBeenCalledExactlyOnceWith('Alien', '2');
  expect(finished).toBe(false);
  response.resolve({ ...populatedPage, page: 2, totalPages: 3 });
  render(await document);
  expect(
    screen.getByRole('navigation', { name: 'Movie result pages' }),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute(
    'href',
    '/search?q=Alien&page=3',
  );
  expect(screen.queryByText('Searching films…')).toBeNull();
});

it.each([503, 429, 'empty'] as const)(
  'renders Search %s before pending Genres and handles its later rejection',
  async (outcome) => {
    const search = deferred<Awaited<ReturnType<typeof searchMovies>>>();
    const genres = deferred<Awaited<ReturnType<typeof getCatalogGenres>>>();
    vi.mocked(searchMovies).mockReturnValue(search.promise);
    vi.mocked(getCatalogGenres).mockReturnValue(genres.promise);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const result = SearchResults({ q: 'Alien' });
      expect(searchMovies).toHaveBeenCalledExactlyOnceWith('Alien', '1');
      expect(getCatalogGenres).toHaveBeenCalledTimes(1);
      if (outcome === 'empty') search.resolve(page);
      else search.reject(new CatalogReadError(outcome));

      // Genres is deliberately unresolved here: the old coupled flow would hang.
      render(await result);
      expect(
        screen.getByText(
          outcome === 'empty'
            ? 'No films found for “Alien”.'
            : outcome === 429
              ? 'Search is temporarily busy'
              : 'Film search is temporarily unavailable',
        ),
      ).toBeVisible();

      genres.reject(new Error('Late dictionary failure'));
      // Drain the rejection notification turn, without a time-based sleep.
      await setImmediate();
      expect(unhandled).not.toHaveBeenCalled();
      expect(searchMovies).toHaveBeenCalledTimes(1);
      expect(getCatalogGenres).toHaveBeenCalledTimes(1);
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  },
);

it('retains available genre labels with one concurrent request per resource', async () => {
  const search = deferred<Awaited<ReturnType<typeof searchMovies>>>();
  const genres = deferred<Awaited<ReturnType<typeof getCatalogGenres>>>();
  vi.mocked(searchMovies).mockReturnValue(search.promise);
  vi.mocked(getCatalogGenres).mockReturnValue(genres.promise);
  const result = SearchResults({ q: 'Alien' });
  expect(searchMovies).toHaveBeenCalledTimes(1);
  expect(getCatalogGenres).toHaveBeenCalledTimes(1);
  search.resolve(populatedPage);
  genres.resolve({ items: [{ id: 18, name: 'Drama' }] });
  render(await result);
  expect(screen.getByText('Drama')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Explore Alien 1979 Drama' }),
  ).toHaveAttribute('href', '/movies/42');
  expect(searchMovies).toHaveBeenCalledTimes(1);
  expect(getCatalogGenres).toHaveBeenCalledTimes(1);
});

it('handles an early Genres rejection while Search is pending and retains the movies', async () => {
  const search = deferred<Awaited<ReturnType<typeof searchMovies>>>();
  const genres = deferred<Awaited<ReturnType<typeof getCatalogGenres>>>();
  vi.mocked(searchMovies).mockReturnValue(search.promise);
  vi.mocked(getCatalogGenres).mockReturnValue(genres.promise);
  const result = SearchResults({ q: 'Alien' });
  genres.reject(new Error('Dictionary failure'));
  await setImmediate();
  search.resolve(populatedPage);
  render(await result);
  expect(
    screen.getByRole('link', { name: 'Explore Alien 1979' }),
  ).toBeVisible();
  expect(screen.queryByText('Drama')).not.toBeInTheDocument();
  expect(searchMovies).toHaveBeenCalledTimes(1);
  expect(getCatalogGenres).toHaveBeenCalledTimes(1);
});

it('does not await Genres for movies without genre identities', async () => {
  const genres = deferred<Awaited<ReturnType<typeof getCatalogGenres>>>();
  vi.mocked(getCatalogGenres).mockReturnValue(genres.promise);
  vi.mocked(searchMovies).mockResolvedValue({
    ...populatedPage,
    items: populatedPage.items.map((movie) => ({ ...movie, genreIds: [] })),
  });
  render(await SearchResults({ q: 'Alien' }));
  expect(
    screen.getByRole('link', { name: 'Explore Alien 1979' }),
  ).toBeVisible();
  genres.reject(new Error('Unused dictionary failure'));
  await setImmediate();
  expect(searchMovies).toHaveBeenCalledTimes(1);
  expect(getCatalogGenres).toHaveBeenCalledTimes(1);
});

it('validates URL state without ignoring duplicates, unsupported keys or pages', () => {
  expect(parseSearchParams({}).status).toBe('initial');
  expect(parseSearchParams({ q: ' \t ' }).status).toBe('initial');
  expect(parseSearchParams({ q: ' Amélie  東京 ' })).toEqual({
    status: 'valid',
    page: '1',
    q: 'Amélie  東京',
  });
  for (const input of [
    { q: ['a', 'b'] },
    { page: '501' },
    { q: 'a', genreId: '18' },
    { q: 'a'.repeat(201) },
  ])
    expect(parseSearchParams(input).status).toBe('invalid');
});
it('renders an initial native accessible GET form without catalog requests and noindex metadata', async () => {
  render(await SearchPage({ searchParams: Promise.resolve({}) }));
  expect(
    screen.getByRole('heading', { level: 1, name: 'Find your next film.' }),
  ).toBeVisible();
  const form = screen.getByRole('search', { name: 'Film search' });
  expect(form).toHaveAttribute('action', '/search');
  expect(form).toHaveAttribute('method', 'get');
  expect(screen.getByRole('searchbox', { name: 'Film title' })).toHaveAttribute(
    'name',
    'q',
  );
  expect(screen.getByRole('button', { name: 'Search' })).toHaveAttribute(
    'type',
    'submit',
  );
  expect(screen.getByTestId('catalog-atmosphere')).toHaveAttribute(
    'data-mode',
    'silk',
  );
  expect(searchMovies).not.toHaveBeenCalled();
  expect(metadata.robots).toEqual({ index: false, follow: true });
});
it('associates invalid query feedback and avoids provider work', async () => {
  render(
    await SearchPage({
      searchParams: Promise.resolve({ q: 'a', page: '501' }),
    }),
  );
  expect(screen.getByRole('searchbox')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('searchbox')).toHaveAccessibleDescription(
    /Use one film title/,
  );
  expect(searchMovies).not.toHaveBeenCalled();
});
it('prevents duplicate native submissions and re-enables Search after history restoration', async () => {
  render(await SearchPage({ searchParams: Promise.resolve({}) }));
  const form = screen.getByRole('search');
  const button = screen.getByRole('button', { name: 'Search' });
  expect(fireEvent.submit(form)).toBe(true);
  expect(button).toBeDisabled();
  expect(fireEvent.submit(form)).toBe(false);
  fireEvent(window, new Event('pageshow'));
  expect(button).toBeEnabled();
});
it('clears an editable search without submitting and restores focus', () => {
  render(
    <form>
      <SearchField value="Alien" invalid={false} />
      <button type="submit">Search</button>
    </form>,
  );
  const input = screen.getByRole('searchbox');
  const clear = screen.getByRole('button', { name: 'Clear search' });
  expect(clear).toHaveAttribute('type', 'button');
  fireEvent.click(clear);
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
  expect(clear).toBeDisabled();
  fireEvent.input(input, { target: { value: 'Arrival' } });
  expect(clear).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled();
});
it('keeps drafts editable and restores the committed keyword when URL or page changes', async () => {
  const view = render(
    await SearchPage({
      searchParams: Promise.resolve({ q: 'Alien', page: '2' }),
    }),
  );
  const input = screen.getByRole('searchbox', { name: 'Film title' });
  expect(input).toHaveValue('Alien');
  expect(screen.getByTestId('catalog-atmosphere')).toHaveAttribute(
    'data-mode',
    'aurora',
  );
  const requests = vi.mocked(searchMovies).mock.calls.length;
  fireEvent.change(input, { target: { value: 'Draft' } });
  expect(input).toHaveValue('Draft');
  expect(searchMovies).toHaveBeenCalledTimes(requests);
  fireEvent(window, new Event('pageshow'));
  expect(input).toHaveValue('Alien');
  view.rerender(
    await SearchPage({
      searchParams: Promise.resolve({ q: 'Arrival', page: '1' }),
    }),
  );
  expect(screen.getByRole('searchbox', { name: 'Film title' })).toHaveValue(
    'Arrival',
  );
  view.rerender(
    await SearchPage({
      searchParams: Promise.resolve({ q: 'Alien', page: '2' }),
    }),
  );
  expect(screen.getByRole('searchbox', { name: 'Film title' })).toHaveValue(
    'Alien',
  );
  expect(screen.getByRole('search')).toHaveAttribute('method', 'get');
  expect(
    screen.getByRole('search').querySelector('input[name="page"]'),
  ).toBeNull();
});
it('renders truthful empty results', async () => {
  vi.mocked(searchMovies).mockResolvedValue(page);
  render(await SearchResults({ q: 'Alien' }));
  expect(screen.getByText('No films found for “Alien”.')).toBeVisible();
});
it.each([429, 503])(
  'renders safe error %s with native same-query retry',
  async (status) => {
    vi.mocked(searchMovies).mockRejectedValue(new CatalogReadError(status));
    render(await SearchResults({ q: 'Amélie & 東京' }));
    expect(
      screen.getByRole('heading', {
        name:
          status === 429
            ? 'Search is temporarily busy'
            : 'Film search is temporarily unavailable',
      }),
    ).toBeVisible();
    const form = screen
      .getByRole('button', { name: 'Try again' })
      .closest('form');
    expect(form).toHaveAttribute('method', 'get');
    expect(form?.querySelector('input')).toHaveValue('Amélie & 東京');
  },
);
it('preserves metadata/destination and pagination when the dictionary fails', async () => {
  vi.mocked(getCatalogGenres).mockRejectedValue(new Error('unavailable'));
  vi.mocked(searchMovies).mockResolvedValue({
    ...page,
    totalPages: 2,
    totalResults: 21,
    items: [
      {
        id: 42,
        source: 'tmdb',
        title: 'Long title',
        releaseDate: null,
        posterUrl: null,
        backdropUrl: null,
        genreIds: [18],
        voteAverage: null,
        voteCount: 0,
        overview: null,
        externalUrl: 'https://www.themoviedb.org/movie/42',
        attribution: {
          provider: 'tmdb',
          sourceUrl: 'https://www.themoviedb.org/movie/42',
        },
      },
    ],
  });
  render(await SearchResults({ q: 'Long' }));
  expect(
    screen.getByRole('link', { name: 'Explore Long title' }),
  ).toHaveAttribute('href', '/movies/42');
  expect(screen.getByText('Showing 1 film.')).toBeVisible();
  expect(screen.getByText('Page 1 of 2')).toBeVisible();
  const jump = screen.getByRole('form', {
    name: 'Jump to page',
  }) as HTMLFormElement;
  expect(Object.fromEntries(new FormData(jump))).toEqual({
    q: 'Long',
    page: '1',
  });
  expect(jump).toHaveAttribute('action', '/search');
});
