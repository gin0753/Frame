import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StateProvider } from '@/state/provider';
import { StrictMode } from 'react';
import { emailClient } from './email-client';
import { AuthError } from './client';
import { useRegistrationContinuation } from './use-registration-continuation';

vi.mock('./email-client', () => ({
  emailClient: { registrationStatus: vi.fn() },
}));
const transaction = '11111111-1111-4111-8111-111111111111';
let receive: ((event: { data: unknown }) => void) | null;
function View() {
  const { status, error } = useRegistrationContinuation(true);
  return (
    <>
      <output>{status?.status ?? 'unknown'}</output>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  receive = null;
  history.replaceState(null, '', `/check-email?transaction=${transaction}`);
  vi.mocked(emailClient.registrationStatus).mockResolvedValue({
    transaction,
    status: 'pending',
    next: '/',
  });
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      set onmessage(value: typeof receive) {
        receive = value;
      }
      close() {
        receive = null;
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());
it('treats spoofed cross-tab messages as server-check signals, never proof or credentials', async () => {
  render(
    <StateProvider>
      <View />
    </StateProvider>,
  );
  await screen.findByText('pending');
  await act(async () =>
    receive?.({
      data: {
        type: 'registration-changed',
        transaction,
        status: 'verified',
        userId: 'untrusted',
      },
    }),
  );
  expect(emailClient.registrationStatus).toHaveBeenCalledTimes(2);
  expect(screen.getByText('pending')).toBeInTheDocument();
  await act(async () =>
    receive?.({ data: { type: 'registration-changed', transaction: 'other' } }),
  );
  expect(emailClient.registrationStatus).toHaveBeenCalledTimes(2);
});
it('reconciles on focus, coalesces concurrent notifications and retires stale setup after rejection', async () => {
  render(
    <StateProvider>
      <View />
    </StateProvider>,
  );
  await screen.findByText('pending');
  let resolve!: (
    value: Awaited<ReturnType<typeof emailClient.registrationStatus>>,
  ) => void;
  vi.mocked(emailClient.registrationStatus).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  vi.mocked(emailClient.registrationStatus).mockResolvedValue({
    transaction,
    status: 'verified',
    next: '/for-you',
  });
  act(() => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
  });
  await waitFor(() =>
    expect(emailClient.registrationStatus).toHaveBeenCalledTimes(2),
  );
  await act(async () =>
    resolve({ transaction, status: 'verified', next: '/for-you' }),
  );
  await screen.findByText('verified');
  vi.mocked(emailClient.registrationStatus).mockRejectedValueOnce(
    new AuthError('validation'),
  );
  act(() => window.dispatchEvent(new Event('focus')));
  await screen.findByRole('alert');
  expect(screen.getByText('unknown')).toBeInTheDocument();
});
it('recovers an aborted Strict Mode mount and checks a proof notification arriving during an older pending read', async () => {
  let finish!: (
    value: Awaited<ReturnType<typeof emailClient.registrationStatus>>,
  ) => void;
  vi.mocked(emailClient.registrationStatus)
    .mockImplementationOnce(
      (_id, signal) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ transaction, status: 'verified', next: '/' });
  render(
    <StrictMode>
      <StateProvider>
        <View />
      </StateProvider>
    </StrictMode>,
  );
  await waitFor(() =>
    expect(emailClient.registrationStatus).toHaveBeenCalledTimes(2),
  );
  act(() => receive?.({ data: { type: 'registration-changed', transaction } }));
  await act(async () => finish({ transaction, status: 'pending', next: '/' }));
  await screen.findByText('verified');
  expect(emailClient.registrationStatus).toHaveBeenCalledTimes(3);
});
