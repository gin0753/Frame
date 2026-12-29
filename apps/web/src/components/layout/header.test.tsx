import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuthState } from '@/features/auth/provider';
import { Header } from './header';
const auth = vi.hoisted(() => ({
  state: { status: 'unauthenticated' } as AuthState,
  logout: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock('@/features/auth/provider', () => ({ useAuth: () => auth }));
const accountUser = {
  id: 'account-a',
  displayName: 'Film Fan',
  email: 'fan@example.com',
  avatarUrl: null,
  authentication: { providers: ['password' as const], canChangePassword: true },
};
beforeEach(() => {
  auth.state = { status: 'unauthenticated' };
});
afterEach(() => vi.resetAllMocks());
it('preserves the Library return destination from both anonymous account entry points', async () => {
  const events = userEvent.setup();
  const destination = '/login?next=%2Flibrary%3Fcollection%3Dfavorites';
  render(<Header context="library" signInHref={destination} />);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    destination,
  );
  await events.click(screen.getByRole('button', { name: 'Open navigation' }));
  expect(
    within(screen.getByRole('dialog')).getByRole('link', { name: 'Sign in' }),
  ).toHaveAttribute('href', destination);
});
it('exposes the authenticated Library in desktop and mobile navigation', async () => {
  auth.state = { status: 'authenticated', user: accountUser };
  const user = userEvent.setup();
  render(<Header context="library" />);
  expect(screen.getByRole('link', { name: 'My library' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await user.click(screen.getByRole('button', { name: 'Open navigation' }));
  expect(
    within(screen.getByRole('dialog')).getByRole('link', {
      name: 'My library',
    }),
  ).toHaveAttribute('href', '/library');
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveFocus();
});
it('shows recovery and Library navigation for an unverified last account without exposing its account menu', async () => {
  auth.state = { status: 'unavailable', lastVerifiedUser: accountUser };
  render(<Header />);
  expect(screen.getByRole('link', { name: 'My library' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Open account menu' }),
  ).toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry account connection' }),
  );
  expect(auth.revalidate).toHaveBeenCalledTimes(1);
});
it('opens an accessible mobile navigation and dismisses it with Escape', async () => {
  const user = userEvent.setup();
  render(<Header />);
  const trigger = screen.getByRole('button', { name: 'Open navigation' });
  await user.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'FRAME.' });
  expect(within(dialog).getByRole('link', { name: 'Films' })).toHaveAttribute(
    'href',
    '#films',
  );
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});
it.each(['Films'])(
  'closes the mobile menu and restores focus after choosing %s',
  async (section) => {
    const user = userEvent.setup();
    render(<Header />);
    const trigger = screen.getByRole('button', { name: 'Open navigation' });
    await user.click(trigger);
    await user.click(
      within(screen.getByRole('dialog')).getByRole('link', {
        name: section,
      }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  },
);
it('omits Collections from both navigation menus', async () => {
  render(<Header />);
  expect(
    within(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    ).queryByRole('link', { name: 'Collections' }),
  ).toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: 'Open navigation' }),
  );
  expect(
    within(
      screen.getByRole('navigation', { name: 'Mobile navigation' }),
    ).queryByRole('link', { name: 'Collections' }),
  ).toBeNull();
});
it('enables Search and client-side Sign in without visible SOON labels', () => {
  render(<Header />);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login',
  );
  const search = screen.getByRole('link', { name: 'Search' });
  expect(search).toHaveAttribute('href', '/search');
  expect(screen.queryByText('SOON')).not.toBeInTheDocument();
  search.focus();
  expect(search).toHaveFocus();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('uses homepage destinations and a current Search item on secondary pages', async () => {
  const user = userEvent.setup();
  const { container } = render(<Header context="search" />);
  expect(screen.getByRole('link', { name: 'FRAME home' })).toHaveAttribute(
    'href',
    '/#discover',
  );
  expect(screen.getByRole('link', { name: 'Films' })).toHaveAttribute(
    'href',
    '/#films',
  );
  expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(container.querySelector('.nav-current')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Open navigation' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('link', { name: 'Search' })).toHaveAttribute(
    'href',
    '/search',
  );
  await user.click(within(dialog).getByRole('link', { name: 'Search' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('marks Discover current in desktop and mobile navigation', async () => {
  const user = userEvent.setup();
  render(<Header context="discover" />);
  expect(screen.getByRole('link', { name: 'Discover' })).toHaveAttribute(
    'href',
    '/discover',
  );
  expect(screen.getByRole('link', { name: 'Discover' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByRole('link', { name: 'Search' })).not.toHaveAttribute(
    'aria-current',
  );
  await user.click(screen.getByRole('button', { name: 'Open navigation' }));
  expect(
    within(screen.getByRole('dialog')).getByRole('link', { name: 'Discover' }),
  ).toHaveAttribute('aria-current', 'page');
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveFocus();
});

it('opens the account menu by keyboard and restores focus on Escape', async () => {
  auth.state = { status: 'authenticated', user: accountUser };
  const user = userEvent.setup();
  render(<Header />);
  const trigger = screen.getByRole('button', { name: 'Open account menu' });
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('menu')).toBeInTheDocument();
  expect(screen.getByText(accountUser.email)).toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: 'My profile' })).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('menuitem', { name: 'Account settings' }),
  ).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Log out' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('prevents duplicate logout and renders Sign in after confirmed provider success', async () => {
  auth.state = { status: 'authenticated', user: accountUser };
  let finish!: () => void;
  auth.logout.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const { rerender } = render(<Header context="detail" />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Open account menu' }),
  );
  const item = screen.getByRole('menuitem', { name: 'Log out' });
  fireEvent.click(item);
  fireEvent.click(item);
  expect(auth.logout).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('Logging out');
  expect(
    screen.queryByRole('link', { name: 'Sign in' }),
  ).not.toBeInTheDocument();
  await act(async () => {
    auth.state = { status: 'unauthenticated' };
    finish();
  });
  rerender(<Header context="detail" />);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login',
  );
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('keeps the account and shows a recoverable logout error on failure', async () => {
  auth.state = { status: 'authenticated', user: accountUser };
  auth.logout.mockRejectedValue(new Error('private server detail'));
  render(<Header />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Open account menu' }),
  );
  await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'We could not log you out. Please try again.',
  );
  expect(screen.getByRole('menuitem', { name: 'Log out' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(
    screen.queryByRole('link', { name: 'Sign in' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText('private server detail')).not.toBeInTheDocument();
});

it('distinguishes provider loading and unavailability from signed out', async () => {
  auth.state = { status: 'loading' };
  const { rerender } = render(<Header />);
  expect(
    screen.getByRole('button', { name: 'Checking account' }),
  ).toBeDisabled();
  expect(
    screen.queryByRole('link', { name: 'Sign in' }),
  ).not.toBeInTheDocument();
  auth.state = { status: 'unavailable' };
  rerender(<Header />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry account connection' }),
  );
  expect(auth.revalidate).toHaveBeenCalledTimes(1);
  expect(
    screen.queryByRole('link', { name: 'Sign in' }),
  ).not.toBeInTheDocument();
});

it('updates account identity and removes stale logout errors when the user changes', async () => {
  auth.state = { status: 'authenticated', user: accountUser };
  auth.logout.mockRejectedValue(new Error());
  const { rerender } = render(<Header />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Open account menu' }),
  );
  await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));
  await screen.findByRole('alert');
  auth.state = {
    status: 'authenticated',
    user: {
      ...accountUser,
      id: 'account-b',
      displayName: 'New Fan',
      email: 'new@example.com',
    },
  };
  rerender(<Header />);
  expect(screen.getByText('new@example.com')).toBeInTheDocument();
  expect(screen.queryByText(accountUser.email)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('provides Sign in inside the existing mobile navigation', async () => {
  render(<Header />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Open navigation' }),
  );
  const dialog = screen.getByRole('dialog');
  const link = within(dialog).getByRole('link', { name: 'Sign in' });
  expect(link).toHaveAttribute('href', '/login');
  await userEvent.click(link);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('provides authenticated identity and logout inside the mobile navigation', async () => {
  auth.state = { status: 'authenticated', user: accountUser };
  auth.logout.mockRejectedValue(new Error());
  render(<Header />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Open navigation' }),
  );
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText(accountUser.displayName)).toBeInTheDocument();
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Log out' }),
  );
  expect(auth.logout).toHaveBeenCalledTimes(1);
  expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
});

it('marks For You current and preserves its sign-in return in the shared shell', () => {
  render(<Header context="for-you" signInHref="/login?next=%2Ffor-you" />);
  expect(screen.getByRole('link', { name: 'For You' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login?next=%2Ffor-you',
  );
});
