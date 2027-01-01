import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ViewingDateDialog, formatViewingDate } from './viewing-date-dialog';

function mount(value: string | null = null, disabled = false) {
  const save = vi.fn().mockResolvedValue(undefined),
    close = vi.fn(),
    restore = vi.fn();
  render(
    <ViewingDateDialog
      title="A film"
      value={value}
      disabled={disabled}
      onSave={save}
      onClose={close}
      restoreFocus={restore}
    />,
  );
  return { save, close, restore };
}
it('starts with no selected date and disables unchanged absence without a write', async () => {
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
  await events.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Clear date' })).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
});
it('edits a date as a calendar date without timezone conversion', async () => {
  const events = userEvent.setup(),
    { save } = mount('2020-03-01');
  const input = screen.getByRole('textbox', { name: /Or enter a date/ });
  await events.clear(input);
  await events.type(input, '2020-02-29');
  await events.click(screen.getByRole('button', { name: 'Save' }));
  expect(save).toHaveBeenCalledWith('2020-02-29');
  expect(formatViewingDate('2020-03-01')).toContain('2020');
});
it('clears the draft immediately and saves only the nullable viewing date explicitly', async () => {
  const events = userEvent.setup(),
    { save } = mount('2020-03-01');
  await events.click(screen.getByRole('button', { name: 'Clear date' }));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(document.querySelector('[aria-pressed="true"]')).toBeNull();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(save).not.toHaveBeenCalled();
  await events.click(screen.getByRole('button', { name: 'Save' }));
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
    await events.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid date');
    expect(save).not.toHaveBeenCalled();
  },
);
it('keeps the draft and offers recovery when saving fails', async () => {
  const events = userEvent.setup(),
    { save, close } = mount('2020-03-01');
  save.mockRejectedValueOnce(new Error('offline'));
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '2020-03-02' },
  });
  await events.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be saved',
  );
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox')).toHaveValue('2020-03-02');
});
it('disables unchanged saved dates and date editing while memberships are unavailable', () => {
  mount('2020-03-01', true);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Clear date' })).toBeDisabled();
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Month' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
});
it('disables unchanged saved dates, then prevents editing or duplicate writes during a save', async () => {
  const events = userEvent.setup(),
    { save } = mount('2020-03-01');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  let finish!: () => void;
  save.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '2020-03-02' },
  });
  await events.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Clear date' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: 'Year' })).toBeDisabled();
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => finish());
});
it('supports keyboard dismissal without saving', async () => {
  const events = userEvent.setup(),
    { save, close } = mount();
  await events.keyboard('{Escape}');
  expect(close).toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('clearing then cancelling leaves the persisted date untouched', async () => {
  const events = userEvent.setup(),
    { save, close } = mount('2026-02-14');
  await events.click(screen.getByRole('button', { name: 'Clear date' }));
  await events.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(save).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(1);
});
it('keeps six padded weeks and the draft through month and year navigation', () => {
  mount('2026-02-14');
  for (const month of ['1', '2', '7']) {
    fireEvent.change(screen.getByRole('combobox', { name: 'Month' }), {
      target: { value: month },
    });
    const grid = screen.getByRole('group', { name: /dates$/ });
    expect(grid.children).toHaveLength(49);
    expect(grid.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(
      42 - grid.querySelectorAll('button').length,
    );
    expect(grid.querySelectorAll('span[tabindex]')).toHaveLength(0);
    expect(screen.getByRole('textbox')).toHaveValue('2026-02-14');
  }
  fireEvent.change(screen.getByRole('combobox', { name: 'Year' }), {
    target: { value: '2025' },
  });
  expect(screen.getByRole('textbox')).toHaveValue('2026-02-14');
  fireEvent.change(screen.getByRole('combobox', { name: 'Year' }), {
    target: { value: '2026' },
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Month' }), {
    target: { value: '1' },
  });
  expect(document.querySelector('[aria-pressed="true"]')).toHaveTextContent(
    '14',
  );
});

it('retains an empty draft after a failed clear and allows explicit retry', async () => {
  const events = userEvent.setup(),
    { save, close } = mount('2026-02-14');
  save.mockRejectedValueOnce(new Error('offline'));
  await events.click(screen.getByRole('button', { name: 'Clear date' }));
  await events.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be saved',
  );
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  await events.click(screen.getByRole('button', { name: 'Save' }));
  expect(save).toHaveBeenNthCalledWith(1, null);
  expect(save).toHaveBeenNthCalledWith(2, null);
  expect(close).toHaveBeenCalledTimes(1);
});
