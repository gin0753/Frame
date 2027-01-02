import { Provider } from 'react-redux';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeAppStore, makeQueryClient } from '@/state/store';
import { registrationEmailRemembered } from '@/state/feedback';
import { StateProvider } from '@/state/provider';
import { act, render as renderBase, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { EmailExperience } from './email-experience';
import { emailClient } from './email-client';
import { AuthError } from './client';
const auth = vi.hoisted(() => ({
  state: { status: 'unauthenticated' } as import('./slice').AuthState,
  revalidate: vi.fn(),
}));
vi.mock('./auth-ambient', () => ({ AuthAmbient: () => null }));
// Distinguish Next client navigation from intentional document-policy exits.
vi.mock('next/link', () => ({
  default: ({ children, ...props }: React.ComponentProps<'a'>) => (
    <a {...props} data-client-navigation>
      {children}
    </a>
  ),
}));
vi.mock('./provider', () => ({
  useAuth: () => ({
    state: auth.state,
    revalidate: auth.revalidate,
    completeRegistration: (transaction: string, password: string) =>
      emailClient
        .completeRegistration(transaction, password)
        .then((result) => result.next),
    confirmEmailAction: (
      purpose: 'verify' | 'reset',
      token: string,
      password: string,
    ) =>
      emailClient
        .consume(purpose, token, password)
        .then((result) => result?.status === 'registered'),
  }),
}));
vi.mock('./email-client', () => ({
  emailClient: {
    available: vi.fn(),
    send: vi.fn(),
    consume: vi.fn(),
    verifyRegistration: vi.fn(),
    registrationStatus: vi.fn(),
    completeRegistration: vi.fn(),
  },
}));
const transaction = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.resetAllMocks();
  auth.state = { status: 'unauthenticated' };
  auth.revalidate.mockResolvedValue(undefined);
  history.replaceState(null, '', '/forgot-password');
  vi.mocked(emailClient.available).mockResolvedValue(true);
  vi.mocked(emailClient.send).mockResolvedValue({ status: 'accepted' });
  vi.mocked(emailClient.consume).mockResolvedValue(undefined);
  vi.mocked(emailClient.verifyRegistration).mockResolvedValue({
    transaction,
    status: 'verified',
    next: '/for-you',
  });
  vi.mocked(emailClient.registrationStatus).mockResolvedValue({
    transaction,
    status: 'verified',
    next: '/for-you',
  });
  vi.mocked(emailClient.completeRegistration).mockResolvedValue({
    next: '/for-you',
    user: {
      id: transaction,
      email: 'test@example.com',
      displayName: 'Test',
      avatarUrl: null,
      authentication: { providers: ['password'], canChangePassword: true },
    },
  });
});
it.each(['forgot', 'check', 'verify', 'reset'] as const)(
  'uses the shared full-screen authentication composition in %s mode',
  async (mode) => {
    render(<EmailExperience mode={mode} />);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'full');
    expect(screen.getByRole('link', { name: 'FRAME home' })).toHaveAttribute(
      'href',
      '/#top',
    );
    expect(
      screen.getByRole('link', { name: /Back to sign in/ }),
    ).toHaveAttribute('href', '/login');
    expect(
      screen.getByRole('link', { name: 'FRAME home' }),
    ).not.toHaveAttribute('data-client-navigation');
    expect(
      screen.getByRole('link', { name: /Back to sign in/ }),
    ).not.toHaveAttribute('data-client-navigation');
    expect(screen.getByText('CURATED FOR THE CURIOUS')).toBeInTheDocument();
  },
);
it('disabled delivery honestly explains that no email was sent and preserves sign-in navigation', async () => {
  vi.mocked(emailClient.available).mockResolvedValue(false);
  render(<EmailExperience mode="forgot" />);
  await screen.findByText(/No email has been sent/);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(emailClient.send).not.toHaveBeenCalled();
});
it('temporary availability failure offers a keyboard-accessible retry rather than claiming disabled delivery', async () => {
  vi.mocked(emailClient.available)
    .mockRejectedValueOnce(new AuthError('unavailable'))
    .mockResolvedValueOnce(true);
  render(<EmailExperience mode="forgot" />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'couldn’t check email availability',
  );
  expect(screen.queryByText(/aren’t enabled here/)).not.toBeInTheDocument();
  await userEvent.tab();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByLabelText('Email address');
  expect(screen.getByLabelText('Email address')).toHaveFocus();
  expect(emailClient.available).toHaveBeenCalledTimes(2);
  expect(emailClient.send).not.toHaveBeenCalled();
});
it('validates email accessibly and focuses the recoverable field', async () => {
  render(<EmailExperience mode="forgot" />);
  await screen.findByRole('button', { name: /Send recovery/ });
  await userEvent.click(screen.getByRole('button', { name: /Send recovery/ }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email');
  expect(screen.getByLabelText('Email address')).toHaveFocus();
});
it('requests recovery with generic eligibility feedback and prevents duplicate submission', async () => {
  let finish!: () => void;
  vi.mocked(emailClient.send).mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve({ status: 'accepted' });
    }),
  );
  render(<EmailExperience mode="forgot" />);
  await screen.findByRole('textbox');
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'reader@example.test',
  );
  await userEvent.dblClick(
    screen.getByRole('button', { name: /Send recovery/ }),
  );
  expect(emailClient.send).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await screen.findByRole('status');
  expect(screen.getByRole('status')).toHaveTextContent(
    'eligible password account',
  );
});
it('captures a fragment privately, waits for explicit confirmation, and supports visible passwords', async () => {
  history.replaceState(null, '', '/verify-email#token=' + 'a'.repeat(43));
  render(<EmailExperience mode="verify" />);
  await screen.findByRole('button', { name: /Verify email/ });
  expect(emailClient.verifyRegistration).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Verify email/ }));
  await continueInVerificationTab();
  await screen.findByLabelText('New password');
  expect(location.hash).toBe('');
  expect(emailClient.consume).not.toHaveBeenCalled();
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(
    screen.getAllByRole('button', { name: 'Show passwords' })[0],
  );
  expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
  await userEvent.click(screen.getByRole('button', { name: /Set password/ }));
  await screen.findByRole('heading', { name: 'Welcome to FRAME.' });
  expect(emailClient.completeRegistration).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('account is ready');
});
it('invalid or absent tokens offer a new link without calling the action', async () => {
  render(<EmailExperience mode="reset" />);
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('missing or invalid');
  expect(emailClient.consume).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: /Request a new link/ }),
  ).toHaveAttribute('href', '/forgot-password');
});
it('expired and used tokens retain clear recovery navigation', async () => {
  history.replaceState(null, '', '/reset-password#token=' + 'a'.repeat(43));
  vi.mocked(emailClient.consume).mockRejectedValue(new AuthError('validation'));
  render(<EmailExperience mode="reset" />);
  await screen.findByLabelText('New password');
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Save new password/ }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'invalid, expired or already used',
  );
});
it('resend failure does not claim that email was delivered', async () => {
  vi.mocked(emailClient.send).mockRejectedValue(new AuthError('unavailable'));
  render(<EmailExperience mode="check" />);
  await screen.findByLabelText('Email address');
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'reader@example.test',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Resend verification/ }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'couldn’t confirm',
  );
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /Resend verification/ }),
  ).toBeEnabled();
});

it('shows the accepted registration success and Start exploring only after explicit authenticated completion', async () => {
  history.replaceState(null, '', '/verify-email#token=' + 'a'.repeat(43));
  vi.mocked(emailClient.consume).mockResolvedValue({
    status: 'registered',
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'test@example.com',
      displayName: 'Test',
      avatarUrl: null,
      authentication: { providers: ['password'], canChangePassword: true },
    },
  });
  render(<EmailExperience mode="verify" />);
  await userEvent.click(
    await screen.findByRole('button', { name: /Verify email/ }),
  );
  await continueInVerificationTab();
  await screen.findByLabelText('New password');
  expect(emailClient.consume).not.toHaveBeenCalled();
  expect(screen.queryByText('ACCOUNT CREATED')).not.toBeInTheDocument();
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(screen.getByRole('button', { name: /Set password/ }));
  await screen.findByRole('heading', { name: 'Welcome to FRAME.' });
  expect(
    screen.getByRole('link', { name: /Start exploring/ }),
  ).not.toHaveAttribute('data-client-navigation');
  expect(screen.getByText('ACCOUNT CREATED')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Your email is verified and your account is ready. Your next favourite film awaits.',
  );
  expect(screen.getByRole('link', { name: /Start exploring/ })).toHaveAttribute(
    'href',
    '/for-you',
  );
  expect(screen.getByRole('link', { name: /Start exploring/ })).toHaveAttribute(
    'data-slot',
    'button',
  );
  expect(
    screen.queryByRole('link', { name: /Back to sign in/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /Continue to sign in/ }),
  ).not.toBeInTheDocument();
});
it('does not display registration success or Start exploring after session issuance fails', async () => {
  history.replaceState(null, '', '/verify-email#token=' + 'a'.repeat(43));
  vi.mocked(emailClient.completeRegistration).mockRejectedValue(
    new AuthError('unavailable'),
  );
  render(<EmailExperience mode="verify" />);
  await userEvent.click(
    await screen.findByRole('button', { name: /Verify email/ }),
  );
  await continueInVerificationTab();
  await screen.findByLabelText('New password');
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(screen.getByRole('button', { name: /Set password/ }));
  await screen.findByRole('alert');
  expect(screen.queryByText('ACCOUNT CREATED')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /Start exploring/ }),
  ).not.toBeInTheDocument();
});

function render(ui: React.ReactNode) {
  return renderBase(ui, { wrapper: StateProvider });
}
async function continueInVerificationTab() {
  await screen.findByRole('heading', { name: 'Email verified.' });
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: /Continue here instead/ }),
  );
  expect(await screen.findByLabelText('New password')).toHaveFocus();
}
it('keeps fresh-link recovery from the original password step on registration resend', async () => {
  history.replaceState(null, '', `/check-email?transaction=${transaction}`);
  render(<EmailExperience mode="check" />);
  await screen.findByLabelText('New password');
  expect(screen.queryByText('Need a fresh link?')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Already have an account?'),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /sign in/i }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /reset your password/i }),
  ).not.toBeInTheDocument();
  vi.mocked(emailClient.completeRegistration).mockRejectedValueOnce(
    new AuthError('validation'),
  );
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(screen.getByRole('button', { name: /Set password/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'invalid, expired or already used',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Need a fresh link/ }),
  );
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  await userEvent.type(
    await screen.findByLabelText('Email address'),
    'pending@example.test',
  );
  vi.mocked(emailClient.send).mockResolvedValueOnce({
    status: 'accepted',
    transaction: '33333333-3333-4333-8333-333333333333',
  });
  vi.mocked(emailClient.registrationStatus).mockResolvedValue({
    status: 'pending',
    transaction: '33333333-3333-4333-8333-333333333333',
    next: '/for-you',
  });
  await userEvent.click(
    screen.getByRole('button', { name: /Resend verification link/ }),
  );
  expect(emailClient.send).toHaveBeenLastCalledWith(
    'resend',
    'pending@example.test',
    expect.any(AbortSignal),
    '/for-you',
  );
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  expect(emailClient.consume).not.toHaveBeenCalled();
});

it('Request another link resubmits recovery for the same email and prevents duplicate sends', async () => {
  render(<EmailExperience mode="forgot" />);
  await userEvent.type(
    await screen.findByLabelText('Email address'),
    'reader@example.test',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Send recovery link/ }),
  );
  const again = await screen.findByRole('button', {
    name: /Request another link/,
  });
  let resolve!: () => void;
  vi.mocked(emailClient.send).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = () => done({ status: 'accepted' });
      }),
  );
  await userEvent.dblClick(again);
  expect(emailClient.send).toHaveBeenCalledTimes(2);
  expect(emailClient.send).toHaveBeenLastCalledWith(
    'forgot',
    'reader@example.test',
    expect.any(AbortSignal),
    undefined,
  );
  expect(again).toBeDisabled();
  expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
  await act(async () => resolve());
  expect(again).toBeEnabled();
  vi.mocked(emailClient.send).mockRejectedValueOnce(
    new AuthError('rate-limited'),
  );
  await userEvent.click(again);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Too many requests',
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'eligible password account',
  );
  await userEvent.click(
    screen.getByRole('button', { name: /Use another email address/ }),
  );
  expect(await screen.findByLabelText('Email address')).toHaveValue(
    'reader@example.test',
  );
});

it.each(['verify', 'reset'] as const)(
  'keeps %s link recovery on its independent route',
  async (mode) => {
    render(<EmailExperience mode={mode} />);
    expect(
      await screen.findByRole('link', { name: /Request a new link/ }),
    ).toHaveAttribute(
      'href',
      mode === 'verify' ? '/check-email' : '/forgot-password',
    );
    expect(emailClient.send).not.toHaveBeenCalled();
  },
);

it('restores verified confirmation on refresh without automatically showing the fallback password form', async () => {
  history.replaceState(null, '', `/verify-email?transaction=${transaction}`);
  render(<EmailExperience mode="verify" />);
  await screen.findByRole('heading', { name: 'Email verified.' });
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'original registration tab',
  );
  expect(emailClient.verifyRegistration).not.toHaveBeenCalled();
  await continueInVerificationTab();
});

it.each([false, true])(
  'reconciles other-tab completion against the actual session before offering continuation (matches=%s)',
  async (matches) => {
    history.replaceState(null, '', `/verify-email?transaction=${transaction}`);
    vi.mocked(emailClient.registrationStatus).mockResolvedValue({
      transaction,
      status: 'completed',
      next: '/for-you',
      userId: transaction,
    });
    let finish!: () => void;
    auth.revalidate.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(<EmailExperience mode="verify" />);
    await screen.findByRole('heading', { name: 'Registration complete.' });
    await screen.findByText('Checking your sign-in...');
    expect(
      screen.queryByRole('link', {
        name: /Continue to FRAME|Continue to sign in/,
      }),
    ).not.toBeInTheDocument();
    auth.state = {
      status: 'authenticated',
      user: {
        id: matches ? transaction : '11111111-1111-4111-8111-111111111111',
        email: 'reader@example.test',
        displayName: 'Reader',
        avatarUrl: null,
        authentication: { providers: ['password'], canChangePassword: true },
      },
    };
    await act(async () => finish());
    const link = await screen.findByRole('link', {
      name: matches ? /Continue to FRAME/ : /Continue to sign in/,
    });
    expect(link).toHaveAttribute(
      'href',
      matches ? '/for-you' : '/login?next=%2Ffor-you',
    );
    expect(emailClient.completeRegistration).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  },
);

it('reuses Welcome without waiting-screen sign-in/recovery links after original-tab completion', async () => {
  history.replaceState(null, '', `/check-email?transaction=${transaction}`);
  render(<EmailExperience mode="check" />);
  await screen.findByLabelText('New password');
  await userEvent.type(
    screen.getByLabelText('New password'),
    'synthetic owner password',
  );
  await userEvent.type(
    screen.getByLabelText('Confirm password'),
    'synthetic owner password',
  );
  await userEvent.click(screen.getByRole('button', { name: /Set password/ }));
  await screen.findByRole('heading', { name: 'Welcome to FRAME.' });
  expect(screen.queryByText(/Already have an account/)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /^Sign in$/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: /reset your password/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Start exploring/ })).toHaveAttribute(
    'href',
    '/for-you',
  );
});

it('uses conditional registration copy, offers recovery, and consumes an in-memory email handoff', async () => {
  const client = makeQueryClient();
  const store = makeAppStore(client);
  store.dispatch(registrationEmailRemembered('reader@example.test'));
  renderBase(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <EmailExperience mode="check" />
      </QueryClientProvider>
    </Provider>,
  );
  await screen.findByLabelText('Email address');
  expect(screen.getByLabelText('Email address')).toHaveValue(
    'reader@example.test',
  );
  expect(store.getState().feedback.registrationEmail).toBe('');
  expect(
    screen.getByRole('heading', { name: 'Check your inbox.' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /If your email is eligible for registration, you'll receive a verification link shortly./,
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /^Sign in$/ })).toHaveAttribute(
    'href',
    '/login',
  );
  expect(
    screen.getByRole('link', { name: /reset your password/ }),
  ).toHaveAttribute('href', '/forgot-password');
  expect(location.href).not.toContain('reader');
  await userEvent.click(
    screen.getByRole('button', { name: /Resend verification link/ }),
  );
  expect(emailClient.send).toHaveBeenCalledWith(
    'resend',
    'reader@example.test',
    expect.any(AbortSignal),
    undefined,
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    'If this address is eligible and delivery succeeds',
  );
  expect(
    screen.getByRole('button', { name: /Resend verification link/ }),
  ).toBeEnabled();
  expect(
    screen.getByRole('link', { name: /reset your password/ }),
  ).toBeInTheDocument();
  expect(
    makeAppStore(makeQueryClient()).getState().feedback.registrationEmail,
  ).toBe('');
  client.clear();
});
