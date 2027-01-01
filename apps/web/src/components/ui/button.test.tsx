import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Button } from './button';
it('preserves anchor semantics when composed with a link', () => {
  render(
    <Button asChild>
      <a href="#studies">Explore</a>
    </Button>,
  );
  expect(screen.getByRole('link', { name: 'Explore' })).toHaveAttribute(
    'href',
    '#studies',
  );
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it('exposes a native disabled state', () => {
  render(<Button disabled>Later</Button>);
  expect(screen.getByRole('button')).toBeDisabled();
});
it('keeps a busy action disabled until its operation settles', () => {
  const view = render(<Button aria-busy>Save review</Button>);
  expect(screen.getByRole('button')).toBeDisabled();
  expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
  const spinner = screen.getByRole('button').querySelector('[data-spinner]');
  expect(spinner).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('button')).toHaveAccessibleName('Save review');
  view.rerender(<Button aria-busy={false}>Save review</Button>);
  expect(screen.getByRole('button')).toBeEnabled();
  expect(screen.getByRole('button').querySelector('[data-spinner]')).toBe(
    spinner,
  );
});
it('reserves both labels and exposes only the current action name', () => {
  const view = render(
    <Button variant="secondary" aria-busy={false} loadingLabel="Saving…">
      Save public review
    </Button>,
  );
  expect(
    screen.getByRole('button', { name: 'Save public review' }),
  ).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Saving…' })).toBeNull();
  view.rerender(
    <Button variant="secondary" aria-busy loadingLabel="Saving…">
      Save public review
    </Button>,
  );
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByRole('button')).toHaveAttribute(
    'data-variant',
    'secondary',
  );
  expect(screen.getByText('Save public review')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});
it('preserves icon-only and composed controls without an extra indicator', () => {
  const view = render(<Button size="icon" aria-busy aria-label="Saving" />);
  expect(screen.getByRole('button').querySelector('[data-spinner]')).toBeNull();
  view.rerender(
    <Button asChild aria-busy>
      <a href="#next">Continue</a>
    </Button>,
  );
  expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
    'href',
    '#next',
  );
  expect(screen.getByRole('link').querySelector('[data-spinner]')).toBeNull();
});
it.each([
  'primary',
  'secondary',
  'ghost',
  'link',
  'selected',
  'destructive',
  'destructive-ghost',
] as const)(
  'exposes the %s semantic treatment without changing native roles',
  (variant) => {
    render(<Button variant={variant}>Action</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('data-variant', variant);
    expect(screen.getByRole('button')).toHaveAttribute('data-semantic', 'true');
  },
);
it('preserves pressed selection semantics and the cinematic/Header exceptions', () => {
  const view = render(
    <Button variant="secondary" aria-pressed>
      Genre
    </Button>,
  );
  expect(screen.getByRole('button', { pressed: true })).toHaveAttribute(
    'data-variant',
    'secondary',
  );
  view.rerender(<Button variant="header">Account</Button>);
  expect(screen.getByRole('button')).not.toHaveAttribute('data-semantic');
  view.rerender(<Button variant="light">Explore</Button>);
  expect(screen.getByRole('button')).not.toHaveAttribute('data-semantic');
  expect(screen.getByRole('button')).toHaveClass('rounded-md');
  expect(screen.getByRole('button')).not.toHaveClass('rounded-full');
});
