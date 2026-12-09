import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './provider';
import { authClient, AuthError } from './client';

vi.mock('./client', async (original) => {
  const actual = await original<typeof import('./client')>();
  return {
    ...actual,
    authClient: {
      me: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    },
  };
});
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.com',
  displayName: 'A',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
const input = {
  email: user.email,
  password: 'twelve chars!',
  displayName: 'A',
};
afterEach(() => vi.resetAllMocks());
function View() {
  const { state, login, register, logout } = useAuth();
  return (
    <>
      <output>{state.status}</output>
      {state.status === 'authenticated' && (
        <span>{state.user.displayName}</span>
      )}
      <button onClick={() => void login(input).catch(() => {})}>login</button>
      <button onClick={() => void register(input).catch(() => {})}>
        register
      </button>
      <button onClick={() => void logout().catch(() => {})}>logout</button>
    </>
  );
}
it('renders the same loading state on the server without making a request', () => {
  expect(
    renderToString(
      <AuthProvider>
        <View />
      </AuthProvider>,
    ),
  ).toContain('loading');
  expect(authClient.me).not.toHaveBeenCalled();
});
it('aborts the current request and removes lifecycle listeners on unmount', () => {
  vi.mocked(authClient.me).mockImplementation(() => new Promise(() => {}));
  const { unmount } = render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  const signal = vi.mocked(authClient.me).mock.calls[0][0];
  unmount();
  expect(signal?.aborted).toBe(true);
  act(() => window.dispatchEvent(new Event('focus')));
  expect(authClient.me).toHaveBeenCalledTimes(1);
});
it('starts loading, distinguishes 401 from outage, and revalidates on focus', async () => {
  vi.mocked(authClient.me)
    .mockRejectedValueOnce(new AuthError('unauthenticated'))
    .mockRejectedValueOnce(new AuthError('unavailable'));
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  expect(screen.getByText('loading')).toBeInTheDocument();
  expect(await screen.findByText('unauthenticated')).toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByText('unavailable')).toBeInTheDocument();
  expect(authClient.me).toHaveBeenCalledTimes(2);
});
it('updates on login and registration, retains state on failed logout, then logs out', async () => {
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  vi.mocked(authClient.login).mockResolvedValue({ user });
  vi.mocked(authClient.register).mockResolvedValue({ user });
  vi.mocked(authClient.logout)
    .mockRejectedValueOnce(new AuthError('unavailable'))
    .mockResolvedValueOnce(undefined);
  const human = userEvent.setup();
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('unauthenticated');
  await human.click(screen.getByText('login'));
  await screen.findByText('authenticated');
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unavailable'));
  await human.click(screen.getByText('logout'));
  await screen.findByText('unavailable');
  await human.click(screen.getByText('register'));
  await screen.findByText('authenticated');
  await human.click(screen.getByText('logout'));
  await screen.findByText('unauthenticated');
});
it('does not allow an old me response to overwrite a successful login', async () => {
  let resolve!: (value: { user: typeof user }) => void;
  vi.mocked(authClient.me).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  vi.mocked(authClient.login).mockResolvedValue({ user });
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await userEvent.click(screen.getByText('login'));
  await screen.findByText('authenticated');
  await act(async () => resolve({ user: { ...user, displayName: 'Old' } }));
  await waitFor(() => expect(screen.getByText('A')).toBeInTheDocument());
  expect(screen.queryByText('Old')).not.toBeInTheDocument();
});
