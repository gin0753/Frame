import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { accountDeletionConfirmed, logoutConfirmed } from '@/state/feedback';
import { DeletionNotice } from './deletion-notice';

afterEach(() => vi.useRealTimers());
function fixture() {
  const store = makeAppStore(makeQueryClient());
  render(
    <Provider store={store}>
      <button>Existing focus</button>
      <DeletionNotice />
    </Provider>,
  );
  return store;
}
it('announces confirmed deletion without moving focus, and can be dismissed', () => {
  const store = fixture();
  screen.getByText('Existing focus').focus();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  act(() => {
    store.dispatch(accountDeletionConfirmed());
  });
  expect(screen.getByRole('status')).toHaveTextContent('Account deleted');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Your account has been successfully deleted.',
  );
  expect(screen.getByText('Existing focus')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
it('stays visible for seven seconds and pauses while it has keyboard focus', () => {
  vi.useFakeTimers();
  const store = fixture();
  act(() => {
    store.dispatch(accountDeletionConfirmed());
  });
  act(() => vi.advanceTimersByTime(6000));
  expect(screen.getByRole('status')).toBeInTheDocument();
  act(() =>
    screen.getByRole('button', { name: 'Dismiss notification' }).focus(),
  );
  act(() => vi.advanceTimersByTime(8000));
  expect(screen.getByRole('status')).toBeInTheDocument();
  act(() => screen.getByText('Existing focus').focus());
  act(() => vi.advanceTimersByTime(7000));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
it('reuses the notice for a title-only three-second logout announcement', () => {
  vi.useFakeTimers();
  const store = fixture();
  act(() => {
    store.dispatch(logoutConfirmed());
  });
  expect(screen.getByRole('status')).toHaveTextContent(/^Signed out$/);
  expect(
    screen.queryByText('Your account has been successfully deleted.'),
  ).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(2999));
  expect(screen.getByRole('status')).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
