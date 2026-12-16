import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CatalogRetry } from './catalog-retry';
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
it('refreshes the current server data while retaining a native GET fallback', () => {
  render(<CatalogRetry action="/search" values={{ q: 'Alien', page: '2' }} />);
  const button = screen.getByRole('button', { name: 'Try again' });
  const form = button.closest('form')!;
  expect(form).toHaveAttribute('action', '/search');
  expect(form).toHaveAttribute('method', 'get');
  expect(Object.fromEntries(new FormData(form))).toEqual({
    q: 'Alien',
    page: '2',
  });
  fireEvent.submit(form);
  expect(refresh).toHaveBeenCalledTimes(1);
});
