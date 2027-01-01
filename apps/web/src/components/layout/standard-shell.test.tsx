import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StandardShell } from './standard-shell';

vi.mock('./header', () => ({
  Header: () => <header>FRAME navigation</header>,
}));

it('owns one canonical Footer and places mandatory attribution within it', () => {
  const view = render(
    <StandardShell
      context="discover"
      additionalAttribution={<p>Mandatory source credit</p>}
    >
      <main>Page content</main>
    </StandardShell>,
  );
  const footer = screen.getByRole('contentinfo');
  expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
  expect(
    within(footer).getByRole('group', { name: 'TMDB credits' }),
  ).toBeVisible();
  expect(within(footer).getByText('Mandatory source credit')).toBeVisible();
  expect(screen.queryByText(/Imagery © Blender Foundation/)).toBeNull();
  expect(
    within(footer).getByRole('link', { name: 'FRAME home' }),
  ).toHaveAttribute('href', '/#top');
  expect(footer.parentElement).toHaveAttribute('data-standard-shell');
  expect(
    view.container.querySelector('[data-header-boundary]'),
  ).toHaveAttribute('aria-hidden', 'true');
});
