import { fireEvent, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Avatar } from './avatar';
it('loads only an approved direct photo without referrer and falls back stably on failure', () => {
  const { container, rerender } = render(
    <Avatar
      name="Alex Morgan"
      avatarUrl="https://lh3.googleusercontent.com/a-/opaque=s96-c"
    />,
  );
  const image = container.querySelector('img')!;
  expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(image).toHaveAttribute('width', '112');
  fireEvent.error(image);
  expect(container).toHaveTextContent('AM');
  rerender(
    <Avatar
      name="Alex Morgan"
      avatarUrl="https://lh4.googleusercontent.com/updated"
    />,
  );
  expect(container.querySelector('img')).toHaveAttribute(
    'src',
    'https://lh4.googleusercontent.com/updated',
  );
  rerender(<Avatar name="Alex Morgan" avatarUrl="https://evil.example/a" />);
  expect(container.querySelector('img')).toBeNull();
  expect(container).toHaveTextContent('AM');
});
it('supports a generic fallback without changing avatar geometry', () => {
  const { container } = render(<Avatar name=" " avatarUrl={null} />);
  expect(container.querySelector('svg')).not.toBeNull();
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});
