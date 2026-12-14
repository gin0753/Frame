import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ViewingDateDialog, formatViewingDate } from './viewing-date-dialog';

function mount(value: string | null = null) {
  const save = vi.fn().mockResolvedValue(undefined),
    close = vi.fn(),
    restore = vi.fn();
  render(
    <ViewingDateDialog
      title="A film"
      value={value}
      onSave={save}
      onClose={close}
      restoreFocus={restore}
    />,
  );
  return { save, close, restore };
}
it('starts with no selected date and saves absence explicitly', async () => {
  const events = userEvent.setup(),
    { save } = mount();
  expect(screen.getByRole('textbox', { name: /Or enter a date/ })).toHaveValue(
    '',
  );
  expect(
    within(screen.getByRole('dialog'))
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-pressed') === 'true'),
  ).toHaveLength(0);
  await events.click(screen.getByRole('button', { name: 'Save date' }));
  expect(save).toHaveBeenCalledWith(null);
});
it('edits a date as a calendar date without timezone conversion', async () => {
  const events = userEvent.setup(),
    { save } = mount('2020-03-01');
  const input = screen.getByRole('textbox', { name: /Or enter a date/ });
  await events.clear(input);
  await events.type(input, '2020-02-29');
  await events.click(screen.getByRole('button', { name: 'Save date' }));
  expect(save).toHaveBeenCalledWith('2020-02-29');
  expect(formatViewingDate('2020-03-01')).toContain('2020');
});
it('clears only the viewing date and supports cancellation without a write', async () => {
  const events = userEvent.setup(),
    { save, close } = mount('2020-03-01');
  await events.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(close).toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  await events.click(screen.getByRole('button', { name: 'Clear date' }));
  expect(save).toHaveBeenCalledWith(null);
});
it.each(['2025-02-29', '9999-01-01', 'not a date'])(
  'rejects invalid or future date %s',
  async (value) => {
    const events = userEvent.setup(),
      { save } = mount();
    await events.type(
      screen.getByRole('textbox', { name: /Or enter a date/ }),
      value,
    );
    await events.click(screen.getByRole('button', { name: 'Save date' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid date');
    expect(save).not.toHaveBeenCalled();
  },
);
it('keeps the draft and offers recovery when saving fails', async () => {
  const events = userEvent.setup(),
    { save, close } = mount('2020-03-01');
  save.mockRejectedValueOnce(new Error('offline'));
  await events.click(screen.getByRole('button', { name: 'Save date' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be saved',
  );
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox')).toHaveValue('2020-03-01');
});
it('supports keyboard dismissal without saving', async () => {
  const events = userEvent.setup(),
    { save, close } = mount();
  await events.keyboard('{Escape}');
  expect(close).toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});
