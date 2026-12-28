import {
  act,
  fireEvent,
  render as renderBase,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { AuthError } from '@/features/auth/client';
import type { AuthState } from '@/features/auth/provider';
import { DisplayNameEditor } from './display-name-editor';
import { PasswordDialog } from './password-dialog';
import { AccountPage } from './account-page';
import { StateProvider } from '@/state/provider';

const render = (ui: React.ReactNode) =>
  renderBase(ui, { wrapper: StateProvider });

const context = vi.hoisted(() => ({
  state: { status: 'loading' } as AuthState,
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  deleteAccount: vi.fn(),
  revalidate: vi.fn(),
  replace: vi.fn(),
}));
vi.mock('@/features/auth/provider', () => ({ useAuth: () => context }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: context.replace }),
}));
vi.mock('@/components/layout/header', () => ({
  Header: () => <header>FRAME</header>,
}));
vi.mock('@/components/layout/footer', () => ({
  Footer: () => <footer>FRAME</footer>,
}));
vi.mock('./account-atmosphere', () => ({
  AccountAtmosphere: () => <div data-testid="static-atmosphere" />,
}));
vi.mock('./community-profile', () => ({
  CommunityProfile: () => <section aria-label="Community profile" />,
}));
beforeEach(() => {
  vi.resetAllMocks();
  context.state = { status: 'loading' };
});

it('protects identity while loading, signed out or unavailable and offers recovery', async () => {
  const { rerender } = render(<AccountPage view="profile" />);
  expect(screen.getByRole('status')).toHaveTextContent('Checking');
  context.state = { status: 'unavailable' };
  rerender(<AccountPage view="profile" />);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(context.revalidate).toHaveBeenCalledOnce();
  expect(context.replace).not.toHaveBeenCalled();
  context.state = { status: 'unauthenticated' };
  rerender(<AccountPage view="profile" />);
  expect(context.replace).toHaveBeenCalledWith('/login');
  expect(
    screen.queryByLabelText('Private display name'),
  ).not.toBeInTheDocument();
});
it('renders canonical Google-only identity without a password setup control', () => {
  context.state = {
    status: 'authenticated',
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'a@example.com',
      displayName: 'A Person',
      avatarUrl: null,
      authentication: { providers: ['google'], canChangePassword: false },
    },
  };
  const view = render(<AccountPage view="account" />);
  expect(screen.queryByRole('region', { name: 'Private identity' })).toBeNull();
  expect(
    screen.queryByRole('region', { name: 'Community profile' }),
  ).toBeNull();
  expect(screen.getByText('A Person', { selector: 'h2' })).toBeInTheDocument();
  expect(screen.getByText('a@example.com')).toBeInTheDocument();
  expect(screen.getByText(/No FRAME password is set/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Change password' }),
  ).not.toBeInTheDocument();
  view.rerender(<AccountPage view="profile" />);
  expect(
    screen.getByRole('region', { name: 'Private identity' }),
  ).toBeVisible();
  expect(
    screen.getByRole('region', { name: 'Community profile' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('region', { name: 'Account information' }),
  ).toBeNull();
  expect(
    screen.queryByRole('region', { name: 'Sign-in & security' }),
  ).toBeNull();
});
it('opens only the deletion dialog and submits the current password', async () => {
  context.state = {
    status: 'authenticated',
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'a@example.com',
      displayName: 'A Person',
      avatarUrl: null,
      authentication: { providers: ['password'], canChangePassword: true },
    },
  };
  context.deleteAccount.mockResolvedValue(undefined);
  render(<AccountPage view="account" />);
  await userEvent.click(
    screen.getByRole('button', { name: /^Delete account$/ }),
  );
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByRole('dialog')).toHaveTextContent('Delete your account?');
  expect(
    screen.queryByText('Change password', { selector: 'h2' }),
  ).not.toBeInTheDocument();
  await userEvent.type(
    screen.getByLabelText('Current password'),
    'a secure password',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Delete my account' }),
  );
  expect(context.deleteAccount).toHaveBeenCalledWith({
    method: 'password',
    password: 'a secure password',
  });
  expect(context.replace).toHaveBeenCalledWith('/');
});
it('requests a verified-email code and requires explicit final deletion', async () => {
  context.state = {
    status: 'authenticated',
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'a@example.com',
      displayName: 'A Person',
      avatarUrl: null,
      authentication: { providers: ['google'], canChangePassword: false },
    },
  };
  context.deleteAccount.mockResolvedValue(undefined);
  const fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 204 }));
  try {
    render(<AccountPage view="account" />);
    await userEvent.click(
      screen.getByRole('button', { name: /^Delete account$/ }),
    );
    expect(
      screen.getByRole('button', { name: 'Delete my account' }),
    ).toBeDisabled();
    await userEvent.click(
      screen.getByRole('button', { name: 'Send verification code' }),
    );
    await userEvent.type(
      await screen.findByLabelText('Email verification code'),
      'abcdefghijkl',
    );
    expect(context.deleteAccount).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: 'Delete my account' }),
    );
    expect(context.deleteAccount).toHaveBeenCalledWith({
      method: 'email',
      code: 'abcdefghijkl',
    });
  } finally {
    fetchMock.mockRestore();
  }
});
it('edits Unicode names using code points, preserves the draft on failure and restores focus on cancel', async () => {
  context.updateProfile.mockRejectedValue(new AuthError('unavailable'));
  render(<DisplayNameEditor name="Confirmed" />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const field = screen.getByRole('textbox', { name: 'Private display name' });
  expect(field).toHaveFocus();
  expect(field).not.toHaveAttribute('maxlength');
  fireEvent.change(field, { target: { value: '😀'.repeat(100) } });
  expect(screen.getByText('100 / 100')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(context.updateProfile).toHaveBeenCalledWith({
    displayName: '😀'.repeat(100),
  });
  await screen.findByRole('alert');
  expect(field).toHaveValue('😀'.repeat(100));
  fireEvent.change(field, { target: { value: '😀'.repeat(101) } });
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByRole('alert')).toHaveTextContent('between 1 and 100');
  expect(context.updateProfile).toHaveBeenCalledOnce();
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus();
  expect(screen.getByText('Confirmed')).toBeInTheDocument();
});
it('keeps the accepted continuous field and prompts before discarding a dirty draft', async () => {
  render(
    <>
      <DisplayNameEditor name="Confirmed" />
      <a href="/settings/account">Go to settings</a>
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Private display name' }),
    ' draft',
  );
  await userEvent.click(screen.getByRole('link', { name: 'Go to settings' }));
  expect(screen.getByRole('dialog')).toHaveAccessibleName(
    'Leave without saving?',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await waitFor(() =>
    expect(
      screen.getByRole('textbox', { name: 'Private display name' }),
    ).toHaveFocus(),
  );
});
it('prevents duplicate saves and leaves confirmed rendering to provider responses', async () => {
  let resolve!: () => void;
  context.updateProfile.mockImplementation(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  const { rerender } = render(<DisplayNameEditor name="Confirmed" />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Private display name' }),
    {
      target: { value: '  Draft  ' },
    },
  );
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  fireEvent.submit(
    screen
      .getByRole('textbox', { name: 'Private display name' })
      .closest('form')!,
  );
  expect(context.updateProfile).toHaveBeenCalledOnce();
  rerender(<DisplayNameEditor name="Server confirmed" />);
  await act(async () => resolve());
  expect(screen.getByText('Server confirmed')).toBeInTheDocument();
  expect(screen.queryByText('Draft')).not.toBeInTheDocument();
});

function PasswordHarness() {
  const [open, setOpen] = useState(false);
  return <PasswordDialog open={open} onOpenChange={setOpen} />;
}
async function fillPassword() {
  await userEvent.click(
    screen.getByRole('button', { name: 'Change password' }),
  );
  fireEvent.change(screen.getByLabelText('Current password', { exact: true }), {
    target: { value: ' old password ' },
  });
  fireEvent.change(screen.getByLabelText('New password', { exact: true }), {
    target: { value: ' new password value ' },
  });
  fireEvent.change(
    screen.getByLabelText('Confirm new password', { exact: true }),
    { target: { value: ' new password value ' } },
  );
}
it('uses a focus-managed dialog, recoverable password feedback and byte-preserving requests', async () => {
  context.changePassword.mockRejectedValue(
    new AuthError('validation', undefined, 'INVALID_CURRENT_PASSWORD'),
  );
  render(<PasswordHarness />);
  await fillPassword();
  await userEvent.click(
    screen.getByRole('button', { name: 'Show current password' }),
  );
  expect(
    screen.getByLabelText('Current password', { exact: true }),
  ).toHaveAttribute('type', 'text');
  await userEvent.click(
    screen.getByRole('button', { name: 'Update password & sign out' }),
  );
  expect(context.changePassword).toHaveBeenCalledWith({
    currentPassword: ' old password ',
    newPassword: ' new password value ',
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'current password is incorrect',
  );
  expect(context.replace).not.toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Change password' }),
    ).toHaveFocus(),
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Change password' }),
  );
  expect(
    screen.getByLabelText('Current password', { exact: true }),
  ).toHaveValue('');
});
it('validates confirmation locally and navigates to re-login only after confirmed password success', async () => {
  context.changePassword.mockResolvedValue(undefined);
  render(<PasswordHarness />);
  await fillPassword();
  fireEvent.change(
    screen.getByLabelText('Confirm new password', { exact: true }),
    { target: { value: 'mismatch' } },
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Update password & sign out' }),
  );
  expect(context.changePassword).not.toHaveBeenCalled();
  expect(await screen.findByRole('alert')).toHaveTextContent('do not match');
  fireEvent.change(
    screen.getByLabelText('Confirm new password', { exact: true }),
    { target: { value: ' new password value ' } },
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Update password & sign out' }),
  );
  expect(context.replace).toHaveBeenCalledWith('/login');
});

it.each(['rate-limited', 'unavailable'] as const)(
  'presents %s as a form-level password error without invalidating valid fields',
  async (kind) => {
    context.changePassword.mockRejectedValue(new AuthError(kind));
    render(<PasswordHarness />);
    await fillPassword();
    await userEvent.click(
      screen.getByRole('button', { name: 'Update password & sign out' }),
    );
    await screen.findByRole('alert');
    expect(
      screen.getByLabelText('Current password', { exact: true }),
    ).toHaveValue(' old password ');
    expect(
      screen.getByLabelText('Current password', { exact: true }),
    ).toHaveAttribute('aria-invalid', 'false');
    expect(context.replace).not.toHaveBeenCalled();
  },
);

it('persists the appearance preference and keeps it out of the profile navigation', async () => {
  localStorage.clear();
  context.state = {
    status: 'authenticated',
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'a@example.com',
      displayName: '???? ?? A Person',
      avatarUrl: null,
      authentication: { providers: ['google'], canChangePassword: false },
    },
  };
  const { unmount } = render(<AccountPage view="account" />);
  const toggle = screen.getByRole('switch', { name: 'Background motion' });
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  toggle.focus();
  await userEvent.keyboard(' ');
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(localStorage.getItem('frame.background-motion')).toBe('off');
  unmount();
  const profile = render(<AccountPage view="profile" />);
  expect(
    screen.queryByRole('switch', { name: 'Background motion' }),
  ).not.toBeInTheDocument();
  profile.unmount();
  render(<AccountPage view="account" />);
  expect(
    screen.getByRole('switch', { name: 'Background motion' }),
  ).toHaveAttribute('aria-checked', 'false');
  localStorage.clear();
});
