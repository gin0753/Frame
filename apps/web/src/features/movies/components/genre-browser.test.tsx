import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { GenreBrowser } from './genre-browser';
import { movieFixtures } from '../data/fixtures';

vi.mock('@/features/library/gallery-memberships', () => ({
  GalleryMemberships: ({ children }: { children: ReactNode }) => children,
}));

it('uses supplied dictionary names and communicates loaded preview scope', async () => {
  const user = userEvent.setup();
  render(
    <GenreBrowser
      movies={[{ ...movieFixtures[0], genres: ['Drama'] }]}
      genres={['Drama']}
      description="Filter this loaded Homepage selection, not the full TMDB catalog."
    />,
  );
  expect(
    screen.queryByRole('button', { name: 'Fantasy' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Drama' }));
  expect(screen.getByRole('status')).toHaveTextContent('Drama / 1 film');
  expect(screen.getByText(/not the full TMDB catalog/)).toBeVisible();
});

it('resets the actual row only after the selected films have been committed', async () => {
  const user = userEvent.setup();
  render(<GenreBrowser movies={movieFixtures} />);
  await user.click(screen.getByText('View selected films'));
  const viewport = screen.getByRole('region', { name: 'Genre film results' });
  const filmsAtReset: string[][] = [];
  let scrollLeft = 260;
  Object.defineProperty(viewport, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = value;
      filmsAtReset.push(
        within(viewport)
          .getAllByRole('heading')
          .map((heading) => heading.textContent ?? ''),
      );
    },
  });

  for (const name of [
    'Sci-fi',
    'Fantasy',
    'Adventure',
    'Comedy',
    'Show all films',
  ]) {
    await user.click(screen.getByRole('button', { name }));
  }

  expect(filmsAtReset).toEqual([
    ['Charge', 'Tears of Steel'],
    ['Charge', 'Sintel', 'Spring', 'Tears of Steel', 'Cosmos Laundromat'],
    ['Charge', 'Sintel', 'Spring', 'Tears of Steel', 'Cosmos Laundromat'],
    movieFixtures.map((movie) => movie.title),
    movieFixtures.map((movie) => movie.title),
  ]);
  expect(viewport.scrollLeft).toBe(0);
  expect(screen.getByRole('status')).toHaveTextContent('All films / 6 films');
  await waitFor(() => expect(viewport.style.scrollSnapType).toBe(''));
});

it('combines selected genres with OR, preserves order, and removes a selection independently', async () => {
  const user = userEvent.setup();
  render(<GenreBrowser movies={movieFixtures} />);
  const fantasy = screen.getByRole('button', { name: 'Fantasy' });
  const adventure = screen.getByRole('button', { name: 'Adventure' });
  await user.click(fantasy);
  await user.click(adventure);
  expect(fantasy).toHaveAttribute('aria-pressed', 'true');
  expect(adventure).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Fantasy, Adventure / 3 films',
  );
  const viewport = screen.getByRole('region', { name: 'Genre film results' });
  expect(
    within(viewport)
      .getAllByRole('heading')
      .map((h) => h.textContent),
  ).toEqual(['Sintel', 'Spring', 'Cosmos Laundromat']);
  await user.click(fantasy);
  expect(fantasy).toHaveAttribute('aria-pressed', 'false');
  expect(adventure).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('Adventure / 2 films');
  await user.click(screen.getByRole('button', { name: 'Show all films' }));
  expect(adventure).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('status')).toHaveTextContent('All films / 6 films');
});

it('restarts the film row for a new selection and retains filtering through collapse and reopen', async () => {
  const user = userEvent.setup();
  render(<GenreBrowser movies={movieFixtures} />);
  const disclosure = screen.getByText('View selected films');
  await user.click(disclosure);
  const viewport = screen.getByRole('region', { name: 'Genre film results' });
  viewport.scrollLeft = 260;
  const filter = screen.getByRole('button', { name: 'Sci-fi' });
  await user.click(filter);
  expect(viewport.scrollLeft).toBe(0);
  expect(filter).toHaveFocus();
  const charge = screen.getByRole('link', {
    name: 'Explore Charge on Blender Studio',
  });
  await user.click(disclosure);
  expect(charge).not.toBeVisible();
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Science fiction / 2 films',
  );
  await user.click(disclosure);
  expect(charge).toBeVisible();
  expect(
    screen.queryByRole('link', { name: 'Explore Spring on Blender Studio' }),
  ).not.toBeInTheDocument();
  viewport.scrollLeft = 120;
  await user.click(screen.getByRole('button', { name: 'Show all films' }));
  expect(viewport.scrollLeft).toBe(0);
  expect(screen.getByRole('status')).toHaveTextContent('All films / 6 films');
});

it('allows the full selection to be collapsed and reopened without filtering', async () => {
  const user = userEvent.setup();
  render(<GenreBrowser movies={movieFixtures} />);
  const charge = screen.getByRole('link', {
    name: 'Explore Charge on Blender Studio',
    hidden: true,
  });
  expect(charge).toBeVisible();
  await user.click(screen.getByText('View selected films'));
  expect(charge).not.toBeVisible();
  await user.click(screen.getByText('View selected films'));
  expect(charge).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('All films / 6 films');
});

it('filters the selection, announces the count, and resets without moving focus', async () => {
  const user = userEvent.setup();
  render(<GenreBrowser movies={movieFixtures} />);
  const filter = screen.getByRole('button', {
    name: 'Sci-fi',
  });
  await user.click(filter);
  expect(filter).toHaveFocus();
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Science fiction / 2 films',
  );
  expect(
    screen.getByRole('link', { name: 'Explore Charge on Blender Studio' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('link', { name: 'Explore Spring on Blender Studio' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show all films' }));
  expect(screen.getByRole('status')).toHaveTextContent('All films / 6 films');
  expect(filter).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'Show all films' })).toBeDisabled();
});
it('allows deselecting a genre and presents a graceful empty state', async () => {
  const user = userEvent.setup();
  render(<GenreBrowser movies={[]} genres={['Fantasy']} />);
  const filters = screen.getByRole('group', { name: 'Filter films by genre' });
  const fantasy = within(filters).getByRole('button', {
    name: 'Fantasy',
  });
  await user.click(fantasy);
  expect(screen.getByText('No film previews are available yet.')).toBeVisible();
  await user.click(fantasy);
  expect(screen.getByRole('status')).toHaveTextContent('All films / 0 films');
});

it('keeps previews without exposing empty filter controls', () => {
  render(<GenreBrowser movies={movieFixtures} genres={[]} />);
  expect(
    screen.queryByRole('group', { name: 'Filter films by genre' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('All films / 6 films');
});
it('does not suggest another genre when both dictionary and pool are empty', () => {
  render(<GenreBrowser movies={[]} genres={[]} />);
  expect(screen.getByText('No film previews are available yet.')).toBeVisible();
  expect(screen.queryByText(/Try another genre/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it('offers another genre only for a populated pool with no matching films', async () => {
  render(<GenreBrowser movies={movieFixtures} genres={['Drama']} />);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Drama' }));
  expect(screen.getByText(/Try another genre/)).toBeVisible();
});
