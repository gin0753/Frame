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
    'Delete review?',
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
    'Discard changes?',
  );
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByRole('textbox')).toHaveValue('Unsaved thought');
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(close).toHaveBeenCalledTimes(1);
});
it('layers the compact confirmation outside the unchanged editor and returns focus on Escape', async () => {
  render(<ReviewModal {...props()} />);
  const editor = screen.getByRole('dialog');
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Keep this private draft' } });
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  fireEvent.click(cancel);
  const confirmation = screen.getByRole('alertdialog');
  expect(editor.contains(confirmation)).toBe(false);
  expect(editor.querySelector('textarea')).toBe(input);
  expect(editor.contains(cancel)).toBe(true);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus(),
  );
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(screen.getByRole('textbox')).toHaveValue('Keep this private draft');
  await waitFor(() => expect(input).toHaveFocus());
  expect(save).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});
it('retains the readable review and confirmation after a failed deletion', async () => {
  save.mockRejectedValueOnce(new Error('unavailable'));
  render(<ReviewModal {...props()} record={saved} initialMode="delete" />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  expect(
    await screen.findByText(/Deletion could not be confirmed/),
  ).toBeVisible();
  expect(screen.getByRole('alertdialog')).toBeVisible();
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep review' }));
  expect(
    screen.getByText(
      (_text, node) => node?.tagName === 'P' && node.textContent === saved.body,
    ),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Edit review' })).toHaveAttribute(
    'data-variant',
    'secondary',
  );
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

it('keeps the editor and draft mounted beneath deletion and restores focus on cancellation', async () => {
  render(<ReviewModal {...props()} record={saved} />);
  const input = screen.getByRole('textbox'),
    editor = screen.getByRole('dialog');
  fireEvent.change(input, { target: { value: 'An unsaved private draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  const alert = screen.getByRole('alertdialog');
  expect(editor.contains(alert)).toBe(false);
  expect(editor.querySelector('textarea')).toBe(input);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Keep review' })).toHaveFocus(),
  );
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(input).toHaveValue('An unsaved private draft');
  await waitFor(() => expect(input).toHaveFocus());
  expect(save).not.toHaveBeenCalled();
});

it('blocks duplicate deletion and dismissal while pending, then allows recovery in the shared confirmation', async () => {
  let fail!: (error: Error) => void;
  save.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  render(<ReviewModal {...props()} record={saved} initialMode="delete" />);
  const alert = await screen.findByRole('alertdialog');
  const remove = screen.getByRole('button', { name: 'Delete review' });
  fireEvent.click(remove);
  fireEvent.click(remove);
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Keep review' })).toBeDisabled();
  expect(alert.querySelector('[role="status"]')).toBeNull();
  fireEvent.keyDown(alert, { key: 'Escape' });
  expect(screen.getByRole('alertdialog')).toBe(alert);
  expect(close).not.toHaveBeenCalled();
  await act(async () => fail(new Error('offline')));
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    'Deletion could not be confirmed',
  );
  save.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenCalledTimes(2);
});
