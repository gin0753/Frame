import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ReviewsHistory } from './reviews-history';
const mocks = vi.hoisted(() => ({
  result: {
    data: {
      items: [] as unknown[],
      page: 1,
      pageSize: 20,
      totalPages: 1,
      totalResults: 0,
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  useReview: vi.fn(),
}));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({
    scope: { userId: 'owner', generation: 1 },
    state: { status: 'authenticated' },
  }),
}));
vi.mock('./hooks', () => ({
  useReviewsHistory: () => mocks.result,
  useReview: (...args: unknown[]) => {
    mocks.useReview(...args);
    return {
      available: true,
      isPending: true,
      isError: false,
      pending: false,
      save: vi.fn(),
    };
  },
}));
vi.mock('../ratings/rating-control', () => ({ WatchedOffer: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.result.isError = false;
  mocks.result.data = {
    items: [
      {
        tmdbMovieId: 7,
        body: 'Saved reflection',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        movie: null,
        catalogStatus: 'removed',
        rating: null,
      },
    ],
    page: 1,
    pageSize: 20,
    totalPages: 1,
    totalResults: 1,
  };
});
it('keeps missing-film records readable/editable without enabling per-card Journal reads', () => {
  const view = render(
    <ReviewsHistory query={{ page: '1', sort: 'updated' }} />,
  );
  expect(screen.getByText('No longer in the catalog')).toBeInTheDocument();
  expect(mocks.useReview).toHaveBeenCalledWith(7, false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Edit review of Movie #7' }),
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'A draft during refetch' },
  });
  mocks.result.isError = true;
  view.rerender(<ReviewsHistory query={{ page: '1', sort: 'updated' }} />);
  expect(screen.getByRole('textbox')).toHaveValue('A draft during refetch');
});
it('offers recovery when the final item on a later page is removed', () => {
  mocks.result.data = {
    items: [],
    page: 2,
    pageSize: 20,
    totalPages: 1,
    totalResults: 20,
  };
  render(<ReviewsHistory query={{ page: '2', sort: 'updated' }} />);
  expect(screen.getByText('This page has no reviews.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'First page' })).toHaveAttribute(
    'href',
    '/library?view=reviews',
  );
});
