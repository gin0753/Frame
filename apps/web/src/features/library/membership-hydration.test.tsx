import { act, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { MembershipActions } from './membership-actions';

const auth = vi.hoisted(() => ({
  status: 'loading' as 'loading' | 'unauthenticated',
}));
vi.mock('../auth/provider', () => ({
  useAuth: () => ({
    state: { status: auth.status },
    scope: { userId: null, generation: 0 },
    revalidate: vi.fn(),
  }),
}));
vi.mock('./hooks', () => ({
  useLibraryMembership: () => ({
    status: 'unknown',
    available: false,
    locked: false,
  }),
}));
vi.mock('./gallery-memberships', () => ({
  useGalleryMembershipBoundary: () => false,
}));

it('hydrates a streamed card safely when anonymous identity resolves before hydration', async () => {
  auth.status = 'loading';
  const ui = (
    <MembershipActions movieId={7} title="Film" presentation="compact" />
  );
  const html = renderToString(ui);
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.append(container);
  const button = container.querySelector('button')!;
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-label', 'Checking Watchlist: Film');
  auth.status = 'unauthenticated';
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const root = hydrateRoot(container, ui);
  try {
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Add to Watchlist: Film' }),
      ).toBeEnabled(),
    );
    expect(errors).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    errors.mockRestore();
    container.remove();
  }
});
