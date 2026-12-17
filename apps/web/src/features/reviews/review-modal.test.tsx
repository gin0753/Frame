import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { reviewInputSchema } from '@frame/contracts';
import { ReviewModal } from './review-modal';
import { reviewLength } from './model';
vi.mock('../ratings/rating-control', () => ({
  WatchedOffer: () => <p>Optional Watched offer</p>,
}));
const saved = {
  tmdbMovieId: 7,
  body: 'First line\n<script>plain text</script>',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const save = vi.fn(),
  close = vi.fn();
function props() {
  return {
    movieId: 7,
    title: 'A film',
    record: null,
    initialMode: 'edit' as const,
    pending: false,
    save,
    close,
    opener: { current: document.createElement('button') },
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  save.mockResolvedValue(saved);
});
it('creates explicitly, trims with the runtime contract, then shows the readable saved review', async () => {
  render(<ReviewModal {...props()} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '  Reflection\nSecond line  ' },
  });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save review' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('Reflection\nSecond line'),
  );
  expect(
    await screen.findByText(
      (_text, node) => node?.tagName === 'P' && node.textContent === saved.body,
    ),
  ).toBeInTheDocument();
  expect(screen.getByText('Review saved.')).toBeInTheDocument();
  expect(document.querySelector('script')).toBeNull();
  expect(screen.getByText('Optional Watched offer')).toBeInTheDocument();
});
it('opens an existing review in reading mode, edits it, and requires deletion confirmation', async () => {
  render(<ReviewModal {...props()} record={saved} initialMode="read" />);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(
    screen.getByText(
      (_text, node) => node?.tagName === 'P' && node.textContent === saved.body,
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit review' }));
  expect(screen.getByRole('textbox')).toHaveValue(saved.body);
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
    'Delete review confirmation',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(null));
  expect(close).toHaveBeenCalled();
});
it('protects a dirty draft on Cancel and Escape, and only discards after confirmation', async () => {
  render(<ReviewModal {...props()} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Unsaved thought' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
    'Unsaved changes',
  );
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByRole('textbox')).toHaveValue('Unsaved thought');
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(close).toHaveBeenCalledTimes(1);
});
it('preserves a failed draft across refetch and prevents duplicate submission', async () => {
  let reject!: (reason: Error) => void;
  save.mockReturnValue(
    new Promise((_done, fail) => {
      reject = fail;
    }),
  );
  const view = render(<ReviewModal {...props()} record={saved} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'A private draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save review' }));
  fireEvent.click(screen.getByRole('button', { name: 'Saving…' }));
  expect(save).toHaveBeenCalledTimes(1);
  view.rerender(
    <ReviewModal
      {...props()}
      record={{ ...saved, body: 'Refetched content' }}
    />,
  );
  await act(async () => reject(new Error('ambiguous')));
  expect(screen.getByRole('textbox')).toHaveValue('A private draft');
  expect(screen.getByText(/save could not be confirmed/)).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
});
it('uses Unicode code points and permits 5,000 emoji, preserves newlines, rejects invalid Unicode', () => {
  for (const count of [1, 4999, 5000])
    expect(
      reviewInputSchema.safeParse({ body: '😀'.repeat(count) }).success,
    ).toBe(true);
  expect(reviewLength('  😀\n🎬  ')).toBe(3);
  expect(reviewInputSchema.safeParse({ body: '😀'.repeat(5001) }).success).toBe(
    false,
  );
  for (const body of ['   ', '\u0000', '\uD800'])
    expect(reviewInputSchema.safeParse({ body }).success).toBe(false);
  expect(reviewInputSchema.parse({ body: ' \nFirst\nSecond\n ' }).body).toBe(
    'First\nSecond',
  );
  render(<ReviewModal {...props()} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '😀'.repeat(5001) },
  });
  expect(screen.getByRole('button', { name: 'Save review' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'over the 5,000-character limit',
  );
});
