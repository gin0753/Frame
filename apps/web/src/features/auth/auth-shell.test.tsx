import { Provider } from 'react-redux';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { StateProvider } from '@/state/provider';
import {
  act,
  cleanup,
  within,
  fireEvent,
  render as renderBase,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense, use, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError } from './client';
import { AuthShell } from './auth-shell';

vi.mock('./auth-ambient', () => ({
  AuthAmbient: () => <div data-testid="auth-ambient" />,
}));

const context = vi.hoisted(() => ({
  path: '/login',
  router: { push: vi.fn(), replace: vi.fn() },
  state: { status: 'unauthenticated' } as { status: string },
  login: vi.fn(),
  register: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => context.path,
  useRouter: () => context.router,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('./provider', () => ({
  useAuth: () => ({
    state: context.state,
    login: context.login,
    register: context.register,
    revalidate: context.revalidate,
  }),
}));
beforeEach(() => {
  context.path = '/login';
  context.state = { status: 'unauthenticated' };
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((q: string) => ({
      matches: q.includes('reduced-motion'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function activeForm() {
  return document.querySelector(
    '[data-scene]:not([inert]) form',
  ) as HTMLFormElement;
}

describe('authentication forms', () => {
  it('allows explicit password sign-in after an OAuth failure to reach its intended destination', async () => {
    history.replaceState({}, '', '/login?error=oauth_expired&next=%2Ffor-you');
    context.login.mockResolvedValue(undefined);
    const view = render(<AuthShell />);
    await screen.findByText(
      'Your sign-in request is no longer valid. Please try again.',
    );
    fireEvent.change(within(activeForm()).getByLabelText('Email address'), {
      target: { value: 'reader@example.test' },
    });
    fireEvent.change(within(activeForm()).getByLabelText('Password'), {
      target: { value: 'synthetic password' },
    });
    fireEvent.submit(activeForm());
    await waitFor(() => expect(context.login).toHaveBeenCalled());
    context.state = { status: 'authenticated' };
    view.rerender(<AuthShell />);
    expect(context.router.replace).toHaveBeenCalledWith('/for-you');
  });
  it.each([
    'oauth_expired',
    'oauth_failed',
    'oauth_cancelled',
    'oauth_conflict',
    'oauth_unavailable',
  ])(
    'retains %s when session initialization discovers an older authenticated identity',
    async (error) => {
      history.replaceState({}, '', '/login?error=' + error);
      context.state = { status: 'loading' };
      const view = render(<AuthShell />);
      await waitFor(() => expect(location.search).toBe(''));
      context.state = { status: 'authenticated' };
      view.rerender(<AuthShell />);
      expect(context.router.replace).not.toHaveBeenCalled();
      expect(
        screen.getByRole(error === 'oauth_cancelled' ? 'status' : 'alert'),
      ).toBeVisible();
    },
  );
  it('does not redirect an already-authenticated callback failure during its first effects', async () => {
    history.replaceState({}, '', '/login?error=oauth_expired');
    context.state = { status: 'authenticated' };
    render(<AuthShell />);
    await screen.findByText(
      'Your sign-in request is no longer valid. Please try again.',
    );
    expect(context.router.replace).not.toHaveBeenCalled();
  });
  it('returns an authenticated Library visitor to the validated collection and preserves it across auth modes', async () => {
    const events = userEvent.setup();
    const destination = '/library?collection=favorites';
    window.history.replaceState(
      null,
      '',
      `/login?next=${encodeURIComponent(destination)}`,
    );
    const view = render(<AuthShell />);
    await events.click(
      screen.getAllByRole('button', { name: 'Create an account' })[0],
    );
    expect(context.router.push).toHaveBeenCalledWith(
      `/register?next=${encodeURIComponent(destination)}`,
    );
    context.state = { status: 'authenticated' };
    view.rerender(<AuthShell />);
    expect(context.router.replace).toHaveBeenCalledWith(destination);
  });
  it('groups recovery navigation with the login password label and preserves its accessible name', () => {
    render(<AuthShell />);
    const password = within(activeForm()).getByLabelText(
      'Password',
    ) as HTMLInputElement;
    const recovery = screen.getByRole('link', { name: 'Forgot password?' });
    expect(recovery).toHaveAttribute('href', '/forgot-password');
    expect(password.labels?.[0].parentElement).toContainElement(recovery);
    expect(screen.queryByText('Forgot your password?')).not.toBeInTheDocument();
  });
  it.each(['/login', '/register'])(
    'preserves the visual caption without a scene counter at %s',
    (path) => {
      context.path = path;
      render(<AuthShell />);
      expect(screen.getByText('CURATED FOR THE CURIOUS')).toBeInTheDocument();
      expect(screen.queryByText('01 / 02')).not.toBeInTheDocument();
    },
  );
  it.each(['/login', '/register'])(
    'uses the approved full viewport layout at %s',
    (path) => {
      context.path = path;
      render(<AuthShell />);
      expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'full');
    },
  );

  it('points the explicit home logo to the document top', () => {
    render(<AuthShell />);
    expect(screen.getByRole('link', { name: /FRAME/i })).toHaveAttribute(
      'href',
      '/#top',
    );
  });

  it('keeps comparison navigation local and disables authentication mutations', async () => {
    render(<AuthShell comparison="framed" />);
    const form = activeForm();
    await userEvent.type(
      within(form).getByLabelText('Email address'),
      'test@example.com',
    );
    await userEvent.type(within(form).getByLabelText('Password'), 'password');
    await userEvent.click(
      within(form).getByRole('button', { name: /sign in/i }),
    );
    expect(context.login).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Create an account' })[0],
    );
    expect(context.router.push).not.toHaveBeenCalled();
    expect(
      document
        .querySelector('[data-scene="register"] form')
        ?.closest('[inert]'),
    ).toBeNull();
  });
  it('keeps an optimistic scene inert until its canonical navigation commits', async () => {
    let finish!: () => void;
    const navigation = new Promise<void>((resolve) => {
      finish = resolve;
    });
    function PendingRoute() {
      use(navigation);
      return null;
    }
    function NavigationFixture() {
      const [pendingRoute, setPendingRoute] = useState(false);
      context.router.push.mockImplementation(() => setPendingRoute(true));
      return (
        <Suspense fallback={<p>Loading route</p>}>
          <AuthShell />
          {pendingRoute && <PendingRoute />}
        </Suspense>
      );
    }
    const view = render(<NavigationFixture />);
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create an account' })[0],
      );
    });
    expect(context.router.push).toHaveBeenCalledWith('/register');
    expect(document.querySelector('[data-mode]')).toHaveAttribute(
      'data-mode',
      'register',
    );
    expect(
      document.querySelectorAll('[data-scene]:not([inert]) form'),
    ).toHaveLength(0);
    context.path = '/register';
    await act(async () => finish());
    view.rerender(<NavigationFixture />);
    await waitFor(() => expect(activeForm()).not.toBeNull());
    expect(within(activeForm()).getByLabelText('Display name')).toBeEnabled();
  });

  it('returns to the canonical scene when a requested navigation does not commit', async () => {
    render(<AuthShell />);
    await userEvent.type(
      within(activeForm()).getByLabelText('Email address'),
      'draft@example.com',
    );
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Create an account' })[0],
    );
    expect(context.router.push).toHaveBeenCalledWith('/register');
    await waitFor(() =>
      expect(document.querySelector('[data-mode]')).toHaveAttribute(
        'data-mode',
        'login',
      ),
    );
    expect(within(activeForm()).getByLabelText('Email address')).toHaveValue(
      'draft@example.com',
    );
    expect(
      document.querySelectorAll('[data-scene]:not([inert]) form'),
    ).toHaveLength(1);
  });

  it('validates and focuses the first invalid field without submitting', async () => {
    render(<AuthShell />);
    await userEvent.click(screen.getByRole('button', { name: /^Sign in$/ }));
    expect(
      screen.getByText('Enter a valid email address.'),
    ).toBeInTheDocument();
    expect(within(activeForm()).getByLabelText('Email address')).toHaveFocus();
    expect(
      within(activeForm()).getByLabelText('Email address'),
    ).toHaveAttribute('aria-invalid', 'true');
    expect(context.login).not.toHaveBeenCalled();
  });
  it('submits login once and reports pending state', async () => {
    let finish!: () => void;
    context.login.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(<AuthShell />);
    await userEvent.type(
      within(activeForm()).getByLabelText('Email address'),
      'a@example.com',
    );
    await userEvent.type(
      within(activeForm()).getByLabelText('Password'),
      'pass',
    );
    const form = within(activeForm())
      .getByLabelText('Password')
      .closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(context.login).toHaveBeenCalledTimes(1);
    expect(context.login).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'pass',
    });
    expect(screen.getByRole('status')).toHaveTextContent('Please wait');
    await act(async () => finish());
  });
  it('registers with the shared contract and shows normalized errors', async () => {
    context.path = '/register';
    context.register.mockRejectedValueOnce(new AuthError('conflict'));
    render(<AuthShell />);
    await userEvent.type(
      within(activeForm()).getByLabelText('Display name'),
      'Film Fan',
    );
    await userEvent.type(
      within(activeForm()).getByLabelText('Email address'),
      'a@example.com',
    );
    expect(
      within(activeForm()).queryByLabelText('Password'),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: /Continue with email/ }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'signing in or resetting your password',
    );
    expect(context.register).toHaveBeenCalledWith({
      displayName: 'Film Fan',
      email: 'a@example.com',
      next: '/',
    });
  });
  it('keeps verified registration conflicts inline without redundant contextual actions', async () => {
    context.path = '/register';
    context.register.mockRejectedValueOnce(
      new AuthError('conflict', undefined, 'EMAIL_ALREADY_REGISTERED'),
    );
    render(<AuthShell />);
    const form = within(activeForm());
    await userEvent.type(form.getByLabelText('Display name'), 'Film Fan');
    const email = form.getByLabelText('Email address');
    await userEvent.type(email, 'a@example.com');
    await userEvent.click(
      form.getByRole('button', { name: /Continue with email/ }),
    );
    expect(await form.findByRole('alert')).toHaveTextContent(
      'This email is already registered.',
    );
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription(
      'This email is already registered.',
    );
    expect(email).toHaveFocus();
    expect(
      form.queryByRole('button', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
    expect(
      form.queryByRole('link', { name: 'Reset password' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(2);
    expect(screen.getByText('Already have an account?')).toBeInTheDocument();
    expect(context.router.push).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Sign in' })[1],
    );
    expect(context.router.push).toHaveBeenCalledWith('/login');
  });
  it('clears the verified-account error when its email is edited', async () => {
    context.path = '/register';
    context.register.mockRejectedValueOnce(
      new AuthError('conflict', undefined, 'EMAIL_ALREADY_REGISTERED'),
    );
    render(<AuthShell />);
    const form = within(activeForm());
    await userEvent.type(form.getByLabelText('Display name'), 'Film Fan');
    const email = form.getByLabelText('Email address');
    await userEvent.type(email, 'a@example.com');
    await userEvent.click(
      form.getByRole('button', { name: /Continue with email/ }),
    );
    await form.findByRole('alert');
    await userEvent.type(email, 'b');
    expect(form.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      form.queryByRole('group', { name: 'Existing account actions' }),
    ).not.toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'false');
  });
  it('does not redirect while loading or unavailable and offers recovery', () => {
    context.state = { status: 'loading' };
    const { rerender } = render(<AuthShell />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Checking your account',
    );
    expect(
      screen.getByRole('button', { name: /Checking your account/ }),
    ).toBeDisabled();
    expect(context.router.replace).not.toHaveBeenCalled();
    context.state = { status: 'unavailable' };
    rerender(<AuthShell />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(context.revalidate).toHaveBeenCalled();
    expect(context.router.replace).not.toHaveBeenCalled();
    context.state = { status: 'authenticated' };
    rerender(<AuthShell />);
    expect(context.router.replace).toHaveBeenCalledWith('/');
  });
  it('suppresses a late error after switching scenes and preserves the draft', async () => {
    let fail!: (e: unknown) => void;
    context.login.mockImplementation(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    const { rerender } = render(<AuthShell />);
    await userEvent.type(
      within(activeForm()).getByLabelText('Email address'),
      'a@example.com',
    );
    await userEvent.type(
      within(activeForm()).getByLabelText('Password'),
      'pass',
    );
    fireEvent.submit(
      within(activeForm()).getByLabelText('Password').closest('form')!,
    );
    context.path = '/register';
    rerender(<AuthShell />);
    await act(async () => fail(new AuthError('unauthenticated')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    context.path = '/login';
    rerender(<AuthShell />);
    await waitFor(() =>
      expect(within(activeForm()).getByLabelText('Email address')).toHaveValue(
        'a@example.com',
      ),
    );
  });
});

function render(ui: React.ReactNode) {
  return renderBase(ui, { wrapper: StateProvider });
}

it('hands off the normalized registration email only in memory after generic pending acknowledgement', async () => {
  context.path = '/register';
  context.register.mockRejectedValueOnce(new AuthError('verification-pending'));
  const client = makeQueryClient();
  const store = makeAppStore(client);
  renderBase(
    <Provider store={store}>
      <AuthShell />
    </Provider>,
  );
  await userEvent.type(
    within(activeForm()).getByLabelText('Display name'),
    'Reader',
  );
  await userEvent.type(
    within(activeForm()).getByLabelText('Email address'),
    'READER@example.test',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Continue with email/ }),
  );
  await waitFor(() =>
    expect(context.router.push).toHaveBeenCalledWith('/check-email'),
  );
  expect(store.getState().feedback.registrationEmail).toBe(
    'reader@example.test',
  );
  expect(location.href).not.toContain('READER');
  client.clear();
});
