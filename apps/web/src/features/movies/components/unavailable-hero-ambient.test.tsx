import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UnavailableHeroAmbient } from './unavailable-hero-ambient';

const activity = vi.hoisted(() => ({ running: true }));
vi.mock('@/components/visual/use-ambient-activity', () => ({
  useAmbientActivity: () => activity,
}));
vi.mock('next/dynamic', () => ({
  default: () =>
    function MockSilk() {
      return <canvas data-testid="silk" />;
    },
}));

afterEach(() => {
  activity.running = true;
});

it('mounts a decorative renderer only while active and releases it when inactive', () => {
  const { container, rerender } = render(<UnavailableHeroAmbient />);
  expect(screen.getByTestId('silk')).toBeInTheDocument();
  expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
  activity.running = false;
  rerender(<UnavailableHeroAmbient />);
  expect(screen.queryByTestId('silk')).not.toBeInTheDocument();
  expect(container.firstChild).toBeInTheDocument();
});

it('removes the renderer after context loss while retaining the fallback', () => {
  const { container } = render(<UnavailableHeroAmbient />);
  fireEvent(
    screen.getByTestId('silk'),
    new Event('webglcontextlost', { bubbles: false, cancelable: true }),
  );
  expect(screen.queryByTestId('silk')).not.toBeInTheDocument();
  expect(container.firstChild).toBeInTheDocument();
});
