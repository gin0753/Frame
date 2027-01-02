import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './provider';
import { authClient, AuthError } from './client';
import { emailClient } from './email-client';
vi.mock('./email-client', () => ({
  emailClient: {
    consume: vi.fn(),
    completeRegistration: vi.fn(),
    registrationStatus: vi.fn(),
  },
}));

vi.mock('./client', async (original) => {
  const actual = await original<typeof import('./client')>();
  return {
    ...actual,
    authClient: {
      me: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      updateProfile: vi.fn(),
      changePassword: vi.fn(),
      deleteAccount: vi.fn(),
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
  displayName: 'A',
};
function CompleteRegistrationView({
  finished,
  failed,
}: {
  finished: (next: string) => void;
  failed: () => void;
}) {
  const { completeRegistration } = useAuth();
  return (
    <button
      onClick={() =>
        void completeRegistration(
          '22222222-2222-4222-8222-222222222222',
          'disposable password',
        )
          .then(finished)
          .catch(failed)
      }
    >
      complete registration
    </button>
  );
}
it.each([false, true])(
  'reconciles duplicate completion only when the current session matches its exact transaction identity (matches=%s)',
  async (matches) => {
    const selected = {
      ...user,
      id: '22222222-2222-4222-8222-222222222222',
      displayName: 'Selected Account',
    };
    vi.mocked(authClient.me)
      .mockResolvedValueOnce({ user })
      .mockResolvedValue({ user: matches ? selected : user });
    vi.mocked(emailClient.completeRegistration).mockRejectedValue(
      new AuthError('validation'),
    );
    vi.mocked(emailClient.registrationStatus).mockResolvedValue({
      transaction: selected.id,
      status: 'completed',
      next: '/library',
      userId: selected.id,
    });
    const finished = vi.fn(),
      failed = vi.fn();
    render(
      <AuthProvider>
        <View />
        <CompleteRegistrationView finished={finished} failed={failed} />
      </AuthProvider>,
    );
    await screen.findByText('A');
    await userEvent.click(screen.getByText('complete registration'));
    await waitFor(() =>
      expect(matches ? finished : failed).toHaveBeenCalledTimes(1),
    );
    if (matches) {
      expect(finished).toHaveBeenCalledWith('/library');
      await screen.findByText('Selected Account');
    } else {
      expect(finished).not.toHaveBeenCalled();
      expect(screen.queryByText('Selected Account')).not.toBeInTheDocument();
    }
  },
);
function EmailActionView({
  purpose = 'reset',
}: {
  purpose?: 'verify' | 'reset';
}) {
  const { confirmEmailAction } = useAuth();
  return (
    <button
      onClick={() =>
        void confirmEmailAction(
          purpose,
          'a'.repeat(43),
          'synthetic replacement',
        ).catch(() => {})
      }
    >
      confirm email action
    </button>
  );
}
it('email actions share security serialization and retire revoked identity after confirmation', async () => {
  const login = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  vi.mocked(authClient.login).mockReturnValue(login.promise);
  vi.mocked(emailClient.consume).mockResolvedValue(undefined);
  render(
    <AuthProvider>
      <View />
      <EmailActionView />
    </AuthProvider>,
  );
  await screen.findByText('unauthenticated');
  await userEvent.click(screen.getByText('login'));
  await userEvent.click(screen.getByText('confirm email action'));
  expect(emailClient.consume).not.toHaveBeenCalled();
  await act(async () => login.resolve({ user }));
  await screen.findByText('A');
  await userEvent.click(screen.getByText('confirm email action'));
  await screen.findByText('unauthenticated');
  expect(emailClient.consume).toHaveBeenCalledTimes(1);
});
it('confirming another mailbox re-reads and preserves an independently authenticated account', async () => {
  vi.mocked(authClient.me)
    .mockResolvedValueOnce({ user })
    .mockResolvedValueOnce({
      user: {
        ...user,
        id: '22222222-2222-4222-8222-222222222222',
        email: 'b@example.com',
        displayName: 'B',
      },
    });
  vi.mocked(emailClient.consume).mockResolvedValue(undefined);
  render(
    <AuthProvider>
      <View />
      <EmailActionView />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('confirm email action'));
  await screen.findByText('B');
  expect(authClient.logout).not.toHaveBeenCalled();
});
afterEach(() => vi.resetAllMocks());
it('a recoverable public email failure revalidates an aborted initial identity read', async () => {
  const stale = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me)
    .mockReturnValueOnce(stale.promise)
    .mockRejectedValue(new AuthError('unauthenticated'));
  vi.mocked(emailClient.consume).mockRejectedValue(new AuthError('validation'));
  render(
    <AuthProvider>
      <View />
      <EmailActionView />
    </AuthProvider>,
  );
  await userEvent.click(screen.getByText('confirm email action'));
  await screen.findByText('unauthenticated');
  await act(async () => stale.resolve({ user }));
  expect(screen.queryByText('A')).not.toBeInTheDocument();
});
function View() {
  const {
    state,
    scope,
    login,
    register,
    logout,
    updateProfile,
    changePassword,
    deleteAccount,
  } = useAuth();
  return (
    <>
      <output>{state.status}</output>
      <span data-testid="private-scope">{scope.userId ?? 'retired'}</span>
      {state.status === 'authenticated' && (
        <span>{state.user.displayName}</span>
      )}
      <button
        onClick={() =>
          void login({ email: input.email, password: 'twelve chars!' }).catch(
            () => {},
          )
        }
      >
        login
      </button>
      <button onClick={() => void register(input).catch(() => {})}>
        register
      </button>
      <button onClick={() => void logout().catch(() => {})}>logout</button>
      <button
        onClick={() =>
          void updateProfile({ displayName: 'Draft' }).catch(() => {})
        }
      >
        save profile
      </button>
      <button
        onClick={() =>
          void changePassword({
            currentPassword: 'old password',
            newPassword: 'new password value',
          }).catch(() => {})
        }
      >
        change password
      </button>
      <button
        onClick={() =>
          void deleteAccount({
            method: 'password',
            password: 'old password',
          }).catch(() => {})
        }
      >
        delete account
      </button>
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
it.each(['503', 'network failure'])(
  'keeps last verified identity unverified after %s, then restores the scope',
  async () => {
    vi.mocked(authClient.me)
      .mockResolvedValueOnce({ user })
      .mockRejectedValueOnce(new AuthError('unavailable'))
      .mockResolvedValueOnce({ user });
    function Snapshot() {
      const { state, scope } = useAuth();
      return <output>{JSON.stringify({ state, scope })}</output>;
    }
    render(
      <AuthProvider>
        <Snapshot />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByText(/"status":"authenticated"/)).toBeInTheDocument(),
    );
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() =>
      expect(screen.getByText(/"status":"unavailable"/)).toHaveTextContent(
        'lastVerifiedUser',
      ),
    );
    expect(screen.getByText(/"status":"unavailable"/)).toHaveTextContent(
      '"userId":null',
    );
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() =>
      expect(screen.getByText(/"status":"authenticated"/)).toHaveTextContent(
        user.id,
      ),
    );
  },
);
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
  expect(screen.queryByText('Signed out')).not.toBeInTheDocument();
  await human.click(screen.getByText('register'));
  await screen.findByText('authenticated');
  await human.click(screen.getByText('logout'));
  await screen.findByText('unauthenticated');
  expect(
    screen.getByText('Signed out').closest('[role="status"]'),
  ).toHaveTextContent(/^Signed out$/);
  expect(screen.getByTestId('private-scope')).toHaveTextContent('retired');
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
it('applies confirmed profile identity and rejects a delayed pre-save identity read', async () => {
  const old = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me)
    .mockResolvedValueOnce({ user })
    .mockReturnValueOnce(old.promise);
  vi.mocked(authClient.updateProfile).mockResolvedValue({
    user: { ...user, displayName: 'Confirmed' },
  });
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  act(() => window.dispatchEvent(new Event('focus')));
  await userEvent.click(screen.getByText('save profile'));
  await screen.findByText('Confirmed');
  await act(async () =>
    old.resolve({ user: { ...user, displayName: 'Stale' } }),
  );
  expect(screen.queryByText('Stale')).not.toBeInTheDocument();
});
it('prevents duplicate profile submissions and delayed profile restoration after logout', async () => {
  const save = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.updateProfile).mockReturnValue(save.promise);
  vi.mocked(authClient.logout).mockResolvedValue(undefined);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('save profile'));
  await userEvent.click(screen.getByText('save profile'));
  expect(authClient.updateProfile).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByText('logout'));
  await screen.findByText('unauthenticated');
  await act(async () =>
    save.resolve({ user: { ...user, displayName: 'Delayed' } }),
  );
  expect(screen.queryByText('Delayed')).not.toBeInTheDocument();
  expect(screen.getByText('unauthenticated')).toBeInTheDocument();
});
it('keeps recoverable password errors authenticated without background revalidation', async () => {
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.changePassword).mockRejectedValue(
    new AuthError('validation', undefined, 'INVALID_CURRENT_PASSWORD'),
  );
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('change password'));
  expect(screen.getByText('authenticated')).toBeInTheDocument();
  expect(authClient.me).toHaveBeenCalledTimes(1);
  expect(authClient.logout).not.toHaveBeenCalled();
});
it('password success invalidates pending identity work without redundant logout', async () => {
  const save = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.updateProfile).mockReturnValue(save.promise);
  vi.mocked(authClient.changePassword).mockResolvedValue(undefined);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('save profile'));
  await userEvent.click(screen.getByText('change password'));
  await screen.findByText('unauthenticated');
  await act(async () => save.resolve({ user }));
  expect(screen.queryByText('A')).not.toBeInTheDocument();
  expect(authClient.logout).not.toHaveBeenCalled();
});
it('retires private scope during deletion and clears identity on success', async () => {
  const deletion = deferred<void>();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.deleteAccount).mockReturnValue(deletion.promise);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('delete account'));
  expect(screen.getByTestId('private-scope')).toHaveTextContent('retired');
  expect(screen.queryByText('Account deleted')).not.toBeInTheDocument();
  await act(async () => deletion.resolve());
  expect(await screen.findByText('Account deleted')).toBeInTheDocument();
  expect(
    screen.getByText('Your account has been successfully deleted.'),
  ).toBeInTheDocument();
  await screen.findByText('unauthenticated');
  expect(screen.queryByText('A')).not.toBeInTheDocument();
  expect(authClient.logout).not.toHaveBeenCalled();
});
it('account mutation 401 invalidates identity while recoverable profile errors keep it', async () => {
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.updateProfile)
    .mockRejectedValueOnce(new AuthError('unavailable'))
    .mockRejectedValueOnce(new AuthError('unauthenticated'));
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('save profile'));
  expect(screen.getByText('authenticated')).toBeInTheDocument();
  await userEvent.click(screen.getByText('save profile'));
  await screen.findByText('unauthenticated');
});

it('blocks a later logout during password change and preserves confirmed revocation', async () => {
  const password = deferred<void>();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.changePassword).mockReturnValue(password.promise);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('change password'));
  await userEvent.click(screen.getByText('logout'));
  await act(async () => password.resolve());
  await screen.findByText('unauthenticated');
  expect(authClient.logout).not.toHaveBeenCalled();
  expect(screen.getByText('unauthenticated')).toBeInTheDocument();
  expect(authClient.me).toHaveBeenCalledTimes(1);
});
it('serializes cookie-changing operations without allowing a stale credential response to race another', async () => {
  const pending = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me).mockRejectedValue(new AuthError('unauthenticated'));
  vi.mocked(authClient.login).mockReturnValue(pending.promise);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('unauthenticated');
  await userEvent.click(screen.getByText('login'));
  await userEvent.click(screen.getByText('register'));
  await userEvent.click(screen.getByText('logout'));
  expect(authClient.register).not.toHaveBeenCalled();
  expect(authClient.logout).not.toHaveBeenCalled();
  await act(async () => pending.resolve({ user }));
  await screen.findByText('A');
});
it('retires cached identity and pending reads on a synthetic persisted-pageshow signal', async () => {
  const stale = deferred<{ user: typeof user }>();
  const restored = deferred<{ user: typeof user }>();
  vi.mocked(authClient.me)
    .mockResolvedValueOnce({ user })
    .mockReturnValueOnce(stale.promise)
    .mockReturnValueOnce(restored.promise);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  act(() => window.dispatchEvent(new Event('focus')));
  act(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  expect(screen.getByText('loading')).toBeInTheDocument();
  expect(screen.queryByText('A')).not.toBeInTheDocument();
  await act(async () =>
    stale.resolve({ user: { ...user, displayName: 'Stale' } }),
  );
  expect(screen.queryByText('Stale')).not.toBeInTheDocument();
  await act(async () => restored.reject(new AuthError('unauthenticated')));
  await screen.findByText('unauthenticated');
});
it('revalidates after a restored pending mutation settles, rather than remaining on cached identity', async () => {
  const pending = deferred<void>();
  vi.mocked(authClient.me)
    .mockResolvedValueOnce({ user })
    .mockRejectedValue(new AuthError('unauthenticated'));
  vi.mocked(authClient.logout).mockReturnValue(pending.promise);
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('logout'));
  expect(screen.queryByText('Signed out')).not.toBeInTheDocument();
  act(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  expect(screen.getByText('loading')).toBeInTheDocument();
  await act(async () => pending.resolve());
  await screen.findByText('unauthenticated');
  expect(authClient.me).toHaveBeenCalledTimes(2);
});

it('publishes the fresh registration identity only after retiring the previous private scope', async () => {
  const completed = deferred<{ status: 'registered'; user: typeof user }>();
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(emailClient.consume).mockReturnValue(completed.promise);
  render(
    <AuthProvider>
      <View />
      <EmailActionView purpose="verify" />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('confirm email action'));
  expect(screen.getByTestId('private-scope')).toHaveTextContent('retired');
  const next = {
    ...user,
    id: '22222222-2222-4222-8222-222222222222',
    displayName: 'New mailbox owner',
  };
  await act(async () =>
    completed.resolve({ status: 'registered', user: next }),
  );
  await screen.findByText('New mailbox owner');
  expect(screen.queryByText('A')).not.toBeInTheDocument();
  expect(screen.getByTestId('private-scope')).toHaveTextContent(next.id);
  expect(authClient.me).toHaveBeenCalledTimes(1);
  expect(authClient.logout).not.toHaveBeenCalled();
});

it('does not announce account deletion when the server has not confirmed it', async () => {
  vi.mocked(authClient.me).mockResolvedValue({ user });
  vi.mocked(authClient.deleteAccount).mockRejectedValue(
    new AuthError('unavailable'),
  );
  render(
    <AuthProvider>
      <View />
    </AuthProvider>,
  );
  await screen.findByText('A');
  await userEvent.click(screen.getByText('delete account'));
  await waitFor(() =>
    expect(screen.getByTestId('private-scope')).toHaveTextContent(user.id),
  );
  expect(screen.queryByText('Account deleted')).not.toBeInTheDocument();
});
