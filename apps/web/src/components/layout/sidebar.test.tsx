import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sidebar } from './sidebar';

const auth = vi.hoisted(() => ({ authenticated: true }));
vi.mock('./header-account', () => ({ SidebarAccount: () => null }));
vi.mock('@/features/auth/provider', () => ({
  useAuth: () => ({
    state: { status: auth.authenticated ? 'authenticated' : 'unauthenticated' },
  }),
}));
beforeEach(() => {
  vi.useFakeTimers();
  auth.authenticated = true;
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true })),
  );
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([
    { width: 44 },
  ] as unknown as DOMRectList);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    right: 58,
    top: 128,
    height: 44,
  } as DOMRect);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['Home', 'Home', '/#top'],
  ['Search', 'Search', '/search'],
  ['Discover', 'Discover', '/discover'],
  ['For You', 'For You', '/for-you'],
  ['My Library', 'My Library', '/library'],
])(
  'describes %s after 200ms without wrapping or changing its link',
  (name, label, href) => {
    render(<Sidebar className="existing-rail" />);
    const nav = screen.getByRole('navigation', { name: 'Film navigation' });
    const link = within(nav).getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link.parentElement).toBe(nav);
    fireEvent.pointerEnter(link, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(199));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent(label);
    expect(tooltip.parentElement).toBe(document.body);
    expect(tooltip).toHaveStyle({ left: '70px', top: '150px' });
    expect(link).toHaveAttribute('aria-describedby', tooltip.id);
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(link).not.toHaveAttribute('aria-describedby');
    act(() => vi.advanceTimersByTime(140));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  },
);
it('supports focus and dismisses on blur without altering navigation', () => {
  render(<Sidebar className="existing-rail" />);
  const link = screen.getByRole('link', { name: 'Home' });
  // jsdom does not track keyboard-versus-pointer focus modality.
  vi.spyOn(link, 'matches').mockImplementation(
    (selector) => selector === ':focus-visible',
  );
  act(() => link.focus());
  act(() => vi.advanceTimersByTime(0));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Home');
  act(() => link.blur());
  act(() => vi.advanceTimersByTime(140));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
it('keeps guest Library actionable with a sign-in destination and description', () => {
  auth.authenticated = false;
  const view = render(<Sidebar className="existing-rail" />);
  const library = screen.getByRole('link', { name: 'My Library' });
  expect(library).toHaveAttribute('href', '/login?next=%2Flibrary');
  expect(library).toHaveAttribute('data-locked', 'true');
  expect(library).toHaveAttribute(
    'aria-description',
    'Sign in to access your personal library.',
  );
  fireEvent.pointerEnter(library, { pointerType: 'mouse' });
  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByRole('tooltip')).toHaveTextContent(
    'Sign in to access your personal library.',
  );
  auth.authenticated = true;
  view.rerender(<Sidebar className="existing-rail" showLibrary={false} />);
  expect(screen.getAllByRole('link')).toHaveLength(4);
});
it('does not schedule hover content on a device without hover capability', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  );
  render(<Sidebar className="existing-rail" />);
  fireEvent.pointerEnter(screen.getByRole('link', { name: 'Home' }), {
    pointerType: 'touch',
  });
  act(() => vi.advanceTimersByTime(400));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
