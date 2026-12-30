import {
  cleanup,
  render as renderBase,
  screen,
  waitFor,
  fireEvent,
  act,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthShell } from './auth-shell';
import { authClient } from './client';
import { StateProvider } from '@/state/provider';
import type { ReactNode } from 'react';

function render(ui: ReactNode) {
  return renderBase(ui, { wrapper: StateProvider });
}
vi.mock('./auth-ambient', () => ({ AuthAmbient: () => null }));
const state = vi.hoisted(() => ({ path: '/login' }));
vi.mock('next/navigation', () => ({
  usePathname: () => state.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('./provider', () => ({
  useAuth: () => ({
    state: { status: 'unauthenticated' },
    login: vi.fn(),
    register: vi.fn(),
    revalidate: vi.fn(),
  }),
}));
beforeEach(() => {
  state.path = '/login';
  history.replaceState({}, '', '/login');
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('Google authentication', () => {
  it('carries only the validated return destination to OAuth initialization', async () => {
    history.replaceState(
      {},
      '',
      '/login?next=%2Flibrary%3Fview%3Dratings%26page%3D2',
    );
    vi.spyOn(authClient, 'googleAvailability').mockResolvedValue(true);
    render(<AuthShell />);
    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute(
      'href',
      '/api/v1/auth/google?source=login&next=%2Flibrary%3Fview%3Dratings%26page%3D2',
    );
  });
  it.each([
    ['/login', 'login'],
    ['/register', 'register'],
  ])(
    'uses native %s navigation without initiating OAuth on mount',
    async (path, source) => {
      state.path = path;
      const fetcher = vi
        .spyOn(authClient, 'googleAvailability')
        .mockResolvedValue(true);
      render(<AuthShell />);
      const link = await screen.findByRole('link', {
        name: 'Continue with Google',
      });
      expect(link).toHaveAttribute(
        'href',
        `/api/v1/auth/google?source=${source}`,
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it('blocks a duplicate activation and permits activation after pageshow', async () => {
    vi.spyOn(authClient, 'googleAvailability').mockResolvedValue(true);
    render(<AuthShell />);
    const link = await screen.findByRole('link', {
      name: 'Continue with Google',
    });
    const decisions: boolean[] = [];
    const preventNavigation = (event: Event) => {
      decisions.push(event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener('click', preventNavigation);
    const click = () =>
      link.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      );
    click();
    click();
    window.dispatchEvent(new Event('pageshow'));
    click();
    window.removeEventListener('click', preventNavigation);
    expect(decisions).toEqual([false, true, false]);
  });
  it('permits retry after an interrupted navigation', async () => {
    vi.spyOn(authClient, 'googleAvailability').mockResolvedValue(true);
    render(<AuthShell />);
    const link = await screen.findByRole('link', {
      name: 'Continue with Google',
    });
    const decisions: boolean[] = [];
    const prevent = (event: Event) => {
      decisions.push(event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener('click', prevent);
    vi.useFakeTimers();
    fireEvent.click(link);
    fireEvent.click(link);
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.click(link);
    vi.useRealTimers();
    window.removeEventListener('click', prevent);
    expect(decisions).toEqual([false, true, false]);
  });
  it('handles same-path query changes and clears feedback on browser history navigation', async () => {
    vi.spyOn(authClient, 'googleAvailability').mockResolvedValue(true);
    const view = render(<AuthShell />);
    history.pushState({}, '', '/login?keep=1&error=oauth_conflict#section');
    view.rerender(<AuthShell />);
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
    expect(location.search).toBe('?keep=1');
    expect(location.hash).toBe('#section');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.queryByText(/already exists/i)).not.toBeInTheDocument();
  });
  it.each(['unavailable', 'failure', 'loading'] as const)(
    'leaves password form usable during %s',
    async (kind) => {
      vi.spyOn(authClient, 'googleAvailability').mockImplementation(() =>
        kind === 'failure'
          ? Promise.reject(new Error('private'))
          : kind === 'loading'
            ? new Promise(() => {})
            : Promise.resolve(false),
      );
      render(<AuthShell />);
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
      await waitFor(() =>
        expect(
          screen.queryByRole('link', { name: 'Continue with Google' }),
        ).not.toBeInTheDocument(),
      );
    },
  );
  it.each([
    ['oauth_cancelled', 'cancelled'],
    ['oauth_expired', 'no longer valid'],
    ['oauth_conflict', 'already exists'],
    ['oauth_failed', "couldn't sign you in"],
    ['oauth_unavailable', 'temporarily unavailable'],
  ])(
    'shows approved feedback for %s and removes it from the URL',
    async (code, text) => {
      history.replaceState({}, '', `/login?keep=1&error=${code}#section`);
      vi.spyOn(authClient, 'googleAvailability').mockResolvedValue(true);
      render(<AuthShell />);
      expect(
        await screen.findByText(new RegExp(text, 'i')),
      ).toBeInTheDocument();
      expect(location.search).toBe('?keep=1');
      expect(location.hash).toBe('#section');
      fireEvent.change(
        document.querySelector(
          '[data-scene=login]:not([inert]) input[name=email]',
        )!,
        { target: { value: 'x' } },
      );
      expect(screen.getByText(new RegExp(text, 'i'))).toBeInTheDocument();
    },
  );
  it.each([
    '?error=private-provider-detail',
    '?error=oauth_failed&error=oauth_conflict',
    '?error=',
  ])('does not render untrusted %s', (query) => {
    history.replaceState({}, '', '/login' + query);
    vi.spyOn(authClient, 'googleAvailability').mockResolvedValue(false);
    render(<AuthShell />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('private-provider-detail');
  });
  it('rejects invalid availability responses and network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ available: 'yes' }), { status: 200 }),
        )
        .mockRejectedValueOnce(new Error('private')),
    );
    await expect(authClient.googleAvailability()).rejects.toMatchObject({
      kind: 'unavailable',
    });
    await expect(authClient.googleAvailability()).rejects.toMatchObject({
      kind: 'unavailable',
    });
  });
});
