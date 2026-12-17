import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ReviewControl } from './review-control';
const mock = vi.hoisted(() => ({
  scope: { userId: 'user' as string | null, generation: 1 },
  state: { status: 'authenticated' },
  useReview: vi.fn(),
  save: vi.fn(),
}));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({
    scope: mock.scope,
    state: mock.state,
    revalidate: vi.fn(),
  }),
}));
vi.mock('./hooks', () => ({
  useReview: (...args: unknown[]) => {
    mock.useReview(...args);
    return {
      available: true,
      isPending: false,
      isError: false,
      pending: false,
      data: { rating: null, review: null },
      save: mock.save,
    };
  },
}));
vi.mock('../ratings/rating-control', () => ({ WatchedOffer: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  mock.scope = { userId: 'user', generation: 1 };
  mock.state = { status: 'authenticated' };
});
it('clears private drafts and confirmation state when the account generation changes', () => {
  const view = render(<ReviewControl movieId={7} title="A film" />);
  fireEvent.click(screen.getByRole('button', { name: 'Write a review' }));
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Retired private draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  mock.scope = { userId: null, generation: 2 };
  mock.state = { status: 'unauthenticated' };
  view.rerender(<ReviewControl movieId={7} title="A film" />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  mock.scope = { userId: 'new-user', generation: 3 };
  mock.state = { status: 'authenticated' };
  view.rerender(<ReviewControl movieId={7} title="A film" />);
  fireEvent.click(screen.getByRole('button', { name: 'Write a review' }));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});
it('uses history records without enabling a Journal read and reads plain text immediately', () => {
  const record = {
    tmdbMovieId: 7,
    body: 'Private history\nNo separate GET',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
  render(<ReviewControl movieId={7} title="A film" historyRecord={record} />);
  expect(mock.useReview).toHaveBeenCalledWith(7, false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Read full review of A film' }),
  );
  expect(
    screen.getByText(
      (_text, node) =>
        node?.tagName === 'P' && node.textContent === record.body,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});
it('offers anonymous sign-in with the existing return destination and no saved intent', () => {
  mock.scope = { userId: null, generation: 2 };
  mock.state = { status: 'unauthenticated' };
  window.history.replaceState({}, '', '/movies/7');
  render(<ReviewControl movieId={7} title="A film" />);
  fireEvent.click(screen.getByRole('button', { name: 'Write a review' }));
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login?next=%2Fmovies%2F7',
  );
  expect(mock.save).not.toHaveBeenCalled();
});
