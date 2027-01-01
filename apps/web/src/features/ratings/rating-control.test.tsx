import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi, beforeEach } from 'vitest';
import { RatingControl } from './rating-control';
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  mutate: vi.fn(),
  membership: vi.fn(),
  useRating: vi.fn(),
  scope: { userId: 'user' as string | null, generation: 1 },
  rating: {
    tmdbMovieId: 7,
    score: 6,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
}));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({
    scope: mocks.scope,
    state: { status: 'authenticated' },
    revalidate: vi.fn(),
  }),
}));
vi.mock('../library/hooks', () => ({
  useLibraryMembership: () => {
    mocks.membership();
    return {
      value: { isWatched: false },
      mutate: mocks.mutate,
      status: 'confirmed',
      locked: false,
    };
  },
}));
vi.mock('./hooks', () => ({
  useRating: (...args: unknown[]) => {
    mocks.useRating(...args);
    return {
      available: true,
      isPending: false,
      isError: false,
      pending: false,
      data: { rating: mocks.rating },
      save: mocks.save,
      refetch: vi.fn(),
    };
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.scope = { userId: 'user', generation: 1 };
  mocks.save.mockResolvedValue(mocks.rating);
});
it('uses the history score and defers membership until a successful save', async () => {
  render(<RatingControl movieId={7} title="History film" historyScore={9} />);
  expect(screen.getByRole('button', { name: /9 out of 10/ })).toBeEnabled();
  expect(mocks.useRating).toHaveBeenCalledWith(7, false);
  expect(mocks.membership).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByRole('button', { name: /9 out of 10/ }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(
    await screen.findByRole('button', { name: 'Rate 8 out of 10' }),
  );
  await screen.findByRole('button', { name: 'Mark as watched' });
  expect(mocks.membership).toHaveBeenCalled();
});
it('clears local preview, feedback and Watched offers when the account generation retires', async () => {
  const view = render(<RatingControl movieId={7} title="A film" />);
  fireEvent.pointerDown(
    screen.getByRole('button', { name: /your rating for/i }),
    { button: 0, ctrlKey: false },
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Rate 8 out of 10' }),
  );
  await screen.findByRole('button', { name: 'Mark as watched' });
  mocks.scope = { userId: null, generation: 2 };
  view.rerender(<RatingControl movieId={7} title="A film" />);
  expect(screen.queryByText('Saved 8 out of 10.')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Mark as watched' }),
  ).not.toBeInTheDocument();
  mocks.scope = { userId: 'another-user', generation: 3 };
  view.rerender(<RatingControl movieId={7} title="A film" />);
  fireEvent.pointerDown(
    screen.getByRole('button', { name: /your rating for/i }),
    { button: 0, ctrlKey: false },
  );
  const six = await screen.findByRole('button', { name: 'Rate 6 out of 10' });
  expect(six).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Saved 8 out of 10.')).not.toBeInTheDocument();
});
it('previews without submitting, saves the selected score, and offers a separate watched action', async () => {
  render(<RatingControl movieId={7} title="A film" />);
  fireEvent.pointerDown(
    screen.getByRole('button', { name: /your rating for a film/i }),
    { button: 0, ctrlKey: false },
  );
  const eight = await screen.findByRole('button', { name: 'Rate 8 out of 10' });
  fireEvent.mouseEnter(eight);
  const scale = screen.getByRole('group', {
    name: 'Choose a rating out of 10',
  });
  expect(scale.querySelectorAll('[class*="selected"]')).toHaveLength(8);
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.mouseLeave(scale);
  expect(scale.querySelectorAll('[class*="selected"]')).toHaveLength(6);
  fireEvent.pointerDown(eight, { pointerType: 'touch' });
  fireEvent.click(eight);
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(8));
  await screen.findByRole('button', { name: 'Mark as watched' });
  expect(mocks.mutate).not.toHaveBeenCalled();
  expect(screen.getAllByText('Saved 8 out of 10.')).toHaveLength(1);
  expect(screen.queryByText('Rating saved.')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('button', { name: 'Mark as watched' })).toBeNull();
  expect(screen.getByText('Saved 8 out of 10.')).toBeVisible();
});
it('removes a score only on explicit selection and reports a failure', async () => {
  mocks.save.mockRejectedValue(new Error('unavailable'));
  render(<RatingControl movieId={7} title="A film" />);
  fireEvent.pointerDown(
    screen.getByRole('button', { name: /your rating for a film/i }),
    { button: 0, ctrlKey: false },
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Remove rating' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(null));
  expect(await screen.findByText(/could not be confirmed/)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Rate 6 out of 10' }),
  ).toHaveAttribute('aria-pressed', 'true');
});
it('moves keyboard focus through segments and restores it on Escape', async () => {
  render(<RatingControl movieId={7} title="A film" />);
  const trigger = screen.getByRole('button', {
    name: /your rating for a film/i,
  });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  const six = await screen.findByRole('button', { name: 'Rate 6 out of 10' });
  await waitFor(() => expect(six).toHaveFocus());
  fireEvent.keyDown(six, { key: 'ArrowRight' });
  expect(
    screen.getByRole('button', { name: 'Rate 7 out of 10' }),
  ).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'End' });
  expect(
    screen.getByRole('button', { name: 'Rate 10 out of 10' }),
  ).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Home' });
  expect(
    screen.getByRole('button', { name: 'Rate 1 out of 10' }),
  ).toHaveFocus();
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(trigger).toHaveFocus());
});
