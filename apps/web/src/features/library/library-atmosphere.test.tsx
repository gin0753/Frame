import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryAtmosphere } from './library-atmosphere';
import {
  approvedPersonalLibrarySideRay,
  personalLibrarySideRayRendererProps,
} from '@/components/visual/personal-library-side-ray-config';

const renderer = vi.hoisted(() => vi.fn());
vi.mock('next/dynamic', () => ({
  default: () => (props: object) => {
    renderer(props);
    return <div data-testid="side-ray" />;
  },
}));
vi.mock('@/state/motion-preference', () => ({
  useMotionPreference: () => ({ disabled: false }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('uses the approved shader only for an active empty atmosphere and releases it for reduced motion', () => {
  let reduced = false;
  const listeners = new Set<() => void>();
  let intersect!: (entries: { isIntersecting: boolean }[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof intersect) {
        intersect = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const view = render(<LibraryAtmosphere empty={false} />);
  act(() => intersect([{ isIntersecting: true }]));
  expect(screen.queryByTestId('side-ray')).not.toBeInTheDocument();
  view.rerender(<LibraryAtmosphere empty />);
  expect(screen.getByTestId('side-ray')).toBeInTheDocument();
  expect(renderer).toHaveBeenLastCalledWith(
    expect.objectContaining(
      personalLibrarySideRayRendererProps(approvedPersonalLibrarySideRay),
    ),
  );
  act(() => {
    reduced = true;
    listeners.forEach((listener) => listener());
  });
  expect(screen.queryByTestId('side-ray')).not.toBeInTheDocument();
  expect(view.container.firstChild).toHaveAttribute(
    'data-library-atmosphere',
    'empty',
  );
  view.unmount();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
});
