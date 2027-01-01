import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('./detail-data', () => ({ readDetail: vi.fn() }));
vi.mock('./detail-backdrop', () => ({
  DetailBackdrop: () => <div data-testid="detail-backdrop" />,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
import Page, { generateMetadata } from './page';
import { readDetail } from './detail-data';
import { AuthProvider } from '@/features/auth/provider';
import { LibraryProvider } from '@/features/library/provider';
import { authClient, AuthError } from '@/features/auth/client';
vi.mock('@/features/auth/client', async (original) => ({
  ...(await original<typeof import('@/features/auth/client')>()),
  authClient: { me: vi.fn() },
}));

const movie = {
  id: 42,
  source: 'tmdb' as const,
  title: 'A Film',
  originalTitle: 'Original',
  releaseDate: '2020-01-01',
  posterUrl: null,
  backdropUrl: null,
  genreIds: [],
  genres: [],
  voteAverage: 0,
  voteCount: 0,
  overview: null,
  externalUrl: 'https://www.themoviedb.org/movie/42',
  attribution: {
    provider: 'tmdb' as const,
    sourceUrl: 'https://www.themoviedb.org/movie/42',
  },
  runtimeMinutes: null,
  directors: [],
  cast: [{ id: 1, name: 'Actor', character: null, profileUrl: null }],
  countries: [],
  languages: [],
  budgetUsd: null,
  revenueUsd: null,
  trailerUrl: null,
  externalLinks: [],
};
const props = { params: Promise.resolve({ id: '42' }) };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
});
it('renders truthful details, compact cast and real rail destinations', async () => {
  vi.mocked(readDetail).mockResolvedValue({ status: 'success', movie });
  render(
    <AuthProvider>
      <LibraryProvider>{await Page(props)}</LibraryProvider>
    </AuthProvider>,
  );
  expect(
    screen.getByRole('heading', { name: 'A Film', level: 1 }),
  ).toBeInTheDocument();
  expect(screen.getAllByText('Original').length).toBeGreaterThan(0);
  expect(screen.getByText('Actor')).toBeInTheDocument();
  expect(screen.getByText(/overview is not available/i)).toBeInTheDocument();
  expect(screen.getByText('No TMDB rating available')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /trailer/i })).toBeNull();
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
    'href',
    '/#top',
  );
  expect(
    await screen.findByRole('button', { name: 'Add to Watchlist: A Film' }),
  ).toBeEnabled();
  expect(
    within(
      screen.getByRole('navigation', { name: 'Film navigation' }),
    ).getByRole('link', { name: 'My Library' }),
  ).toHaveAttribute('href', '/login?next=%2Flibrary');
  expect(
    screen.getByRole('button', { name: 'Add to Favorites: A Film' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Add to Watched: A Film' }),
  ).toBeInTheDocument();
  expect(await generateMetadata(props)).toMatchObject({
    title: 'A Film — FRAME',
  });
});
it('unlocks My Library in the existing detail rail after identity verification', async () => {
  vi.mocked(readDetail).mockResolvedValue({ status: 'success', movie });
  vi.mocked(authClient.me).mockResolvedValue({
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'rail@example.invalid',
      displayName: 'Rail',
      avatarUrl: null,
      authentication: { providers: ['password'], canChangePassword: true },
    },
  });
  render(
    <AuthProvider>
      <LibraryProvider>{await Page(props)}</LibraryProvider>
    </AuthProvider>,
  );
  await waitFor(() =>
    expect(
      within(
        screen.getByRole('navigation', { name: 'Film navigation' }),
      ).getByRole('link', { name: 'My Library' }),
    ).toHaveAttribute('href', '/library'),
  );
});
it.each(['busy', 'unavailable'] as const)(
  'renders %s with retry and noindex',
  async (status) => {
    vi.mocked(readDetail).mockResolvedValue({ status });
    render(
      <AuthProvider>
        <LibraryProvider>{await Page(props)}</LibraryProvider>
      </AuthProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
    expect(await generateMetadata(props)).toMatchObject({
      robots: { index: false },
    });
  },
);
it('uses not-found for missing detail', async () => {
  vi.mocked(readDetail).mockResolvedValue({ status: 'missing' });
  await expect(Page(props)).rejects.toThrow('NOT_FOUND');
});
it('omits intentionally disabled community UI in production', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  try {
    vi.mocked(readDetail).mockResolvedValue({ status: 'success', movie });
    render(
      <AuthProvider>
        <LibraryProvider>{await Page(props)}</LibraryProvider>
      </AuthProvider>,
    );
    expect(
      screen.queryByRole('region', { name: 'Community reviews' }),
    ).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'A Film', level: 1 }),
    ).toBeInTheDocument();
  } finally {
    vi.unstubAllEnvs();
  }
});
